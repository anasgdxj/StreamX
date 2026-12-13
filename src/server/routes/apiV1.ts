import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { dbQuery, getDatabaseEngineLabel } from '../../db/database.ts';
import type { EpgProgram, ExoPlayerMediaContract, LanguageCode, Title } from '../../types/streamx.ts';
import { canAuthorizeDevice, filterTitles, getSimilarTitles } from '../../utils/streamxLogic.ts';
import { resolvePrincipalFromHeader } from '../middleware/authRbac.ts';
import { getServerStreamFallback, signPlaybackSession, verifyPlaybackToken } from '../mediaRegistry.ts';
import { buildPlaybackGatewayUrl, isAllowedGatewayUrl, isPlaybackGatewayConfigured, proxyPlaybackResource, signPlaybackResource, verifyPlaybackResource } from '../services/playbackGateway.ts';
import { createAccountRouter } from './accountRoutes.ts';
import { createAdminRouter } from './adminRoutes.ts';
import { createAuthRouter, getActiveSubscriptionSummary } from './authRoutes.ts';
import { createSubscriptionAndPaymentRouters } from './subscriptionRoutes.ts';
import { createSupplyAdminRouter } from './supplyAdminRoutes.ts';

const playbackAuthorizeSchema = z.object({
  targetType: z.enum(['channel', 'movie', 'episode']),
  targetId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  deviceId: z.string().trim().min(2).max(120),
});

interface EpgRow {
  id: string;
  channel_id: string;
  slot_index: number;
  duration_minutes: number;
  title_ar: string;
  title_en: string;
  title_tr: string;
  description_ar: string;
  description_en: string;
  description_tr: string;
  category_label: string;
  is_demo_schedule: boolean;
}

function buildChannelEpgSchedule(rows: EpgRow[], nowMs = Date.now()): EpgProgram[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => a.slot_index - b.slot_index);
  const hourIndex = Math.floor(nowMs / 3_600_000);
  const currentSlotOffset = hourIndex % sorted.length;
  const hourStartMs = hourIndex * 3_600_000;

  return sorted.map((_, idx) => {
    const prog = sorted[(currentSlotOffset + idx) % sorted.length];
    const startsAt = hourStartMs + idx * prog.duration_minutes * 60_000;
    const endsAt = startsAt + prog.duration_minutes * 60_000;
    return {
      id: prog.id,
      channelId: prog.channel_id,
      slotIndex: prog.slot_index,
      durationMinutes: prog.duration_minutes,
      titleAr: prog.title_ar,
      titleEn: prog.title_en,
      titleTr: prog.title_tr,
      descriptionAr: prog.description_ar,
      descriptionEn: prog.description_en,
      descriptionTr: prog.description_tr,
      categoryLabel: prog.category_label,
      isDemoSchedule: Boolean(prog.is_demo_schedule),
      startsAt,
      endsAt,
      isCurrent: idx === 0,
    };
  });
}

const PREVIEW_UI_ORIGIN = 'https://streamx-ui-preview.onrender.com';

function shouldEnforceContentRights(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.STREAMX_ENFORCE_CONTENT_RIGHTS === 'true';
}

function resolvePlaybackTerritory(headers: Record<string, unknown>): string | null {
  if (process.env.STREAMX_TRUST_CF_IP_COUNTRY === 'true') {
    const header = headers['cf-ipcountry'];
    const country = typeof header === 'string' ? header.trim().toUpperCase() : '';
    if (/^[A-Z]{2}$/.test(country) && country !== 'XX') return country;
    return null;
  }
  const configured = process.env.STREAMX_DEFAULT_TERRITORY_CODE?.trim().toUpperCase() || '';
  return /^[A-Z]{2}$/.test(configured) ? configured : null;
}

function toRightsPlatform(platform: string): 'web' | 'android' | 'android_tv' | 'ios' | null {
  if (platform === 'desktop') return 'web';
  if (platform === 'web' || platform === 'android' || platform === 'android_tv' || platform === 'ios') return platform;
  return null;
}


export function isPreviewUnproxiedPlaybackEnabled(): boolean {
  if (process.env.STREAMX_ENABLE_PREVIEW_UNPROXIED_PLAYBACK !== 'true') return false;
  try {
    const appOrigin = new URL(process.env.APP_URL ?? '').origin;
    const corsOrigins = (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    return appOrigin === PREVIEW_UI_ORIGIN && corsOrigins.includes(PREVIEW_UI_ORIGIN);
  } catch {
    return false;
  }
}

export function createApiV1Router(): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    try {
      const dbCheck = await dbQuery<{ ok: number }>('SELECT 1 AS ok');
      if (dbCheck.rows[0]?.ok !== 1) {
        res.status(503).json({ ok: false, service: 'streamx-api', error: 'DATABASE_UNAVAILABLE' });
        return;
      }
      res.json({
        ok: true,
        service: 'streamx-api',
        version: 'v2',
        databaseEngine: getDatabaseEngineLabel(),
        platforms: ['web', 'android', 'android_tv'],
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      });
    } catch (error) {
      console.error('StreamX health check failed:', error);
      res.status(503).json({ ok: false, service: 'streamx-api', error: 'DATABASE_UNAVAILABLE' });
    }
  });

  // Public match centre data only. Never exposes stream URLs or implies broadcast availability.
  router.get('/sports/fixtures', async (req, res) => {
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    const isRealDate = (value: string) => {
      if (!value) return true;
      const parsed = new Date(`${value}T00:00:00Z`);
      return datePattern.test(value) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!isRealDate(from) || !isRealDate(to)) {
      res.status(400).json({ error: 'INVALID_SPORTS_DATE_FILTER' });
      return;
    }
    if (from && to) {
      const rangeDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
      if (!Number.isFinite(rangeDays) || rangeDays < 0 || rangeDays > 31) {
        res.status(400).json({ error: 'SPORTS_DATE_RANGE_MUST_BE_WITHIN_31_DAYS' });
        return;
      }
    }
    try {
      const result = await dbQuery(
        `SELECT f.id,f.starts_at,f.status,f.home_score,f.away_score,f.elapsed_minute,
                c.name AS competition_name,c.country_name AS competition_country,c.logo_url AS competition_logo,
                f.round_label,ht.name AS home_team,ht.logo_url AS home_logo,
                at.name AS away_team,at.logo_url AS away_logo
         FROM sports_fixtures f
         LEFT JOIN sports_competitions c ON c.id=f.competition_id
         JOIN sports_teams ht ON ht.id=f.home_team_id
         JOIN sports_teams at ON at.id=f.away_team_id
         WHERE f.starts_at >= COALESCE($1::date::timestamptz, NOW() - INTERVAL '7 days')
           AND f.starts_at < COALESCE(($2::date + INTERVAL '1 day')::timestamptz, NOW() + INTERVAL '14 days')
         ORDER BY CASE WHEN f.status IN ('live','halftime') THEN 0 WHEN f.status='scheduled' THEN 1 ELSE 2 END,
                  f.starts_at ASC
         LIMIT 150`,
        [from || null,to || null],
      );
      res.setHeader('Cache-Control', 'public, max-age=20, stale-while-revalidate=40');
      res.json({ fixtures: result.rows, videoBroadcastRightsGranted: false, videoStreamsIncluded: false });
    } catch (error) {
      console.error('Public sports fixtures failed:', error);
      res.status(503).json({ error: 'SPORTS_FIXTURES_UNAVAILABLE' });
    }
  });

  router.get('/sports/fixtures/:fixtureId', async (req, res) => {
    const fixtureId = typeof req.params.fixtureId === 'string' ? req.params.fixtureId : '';
    if (!/^[a-zA-Z0-9_-]{2,100}$/.test(fixtureId)) {
      res.status(400).json({ error: 'INVALID_FIXTURE_ID' });
      return;
    }
    try {
      const fixtureResult = await dbQuery<Record<string, unknown>>(
        `SELECT f.id,f.starts_at,f.status,f.home_score,f.away_score,f.elapsed_minute,
                f.venue_name,f.round_label,f.timezone_name,
                c.name AS competition_name,c.logo_url AS competition_logo,
                ht.name AS home_team,ht.logo_url AS home_logo,
                at.name AS away_team,at.logo_url AS away_logo
         FROM sports_fixtures f
         LEFT JOIN sports_competitions c ON c.id=f.competition_id
         JOIN sports_teams ht ON ht.id=f.home_team_id
         JOIN sports_teams at ON at.id=f.away_team_id
         WHERE f.id=$1 LIMIT 1`, [fixtureId],
      );
      const fixture = fixtureResult.rows[0];
      if (!fixture) {
        res.status(404).json({ error: 'FIXTURE_NOT_FOUND' });
        return;
      }
      const eventResult = await dbQuery<Record<string, unknown>>(
        `SELECT e.id,e.event_type,e.elapsed_minute,e.player_name,e.detail,t.name AS team_name
         FROM sports_fixture_events e LEFT JOIN sports_teams t ON t.id=e.team_id
         WHERE e.fixture_id=$1 ORDER BY e.elapsed_minute ASC NULLS LAST,e.created_at ASC LIMIT 100`,
        [fixtureId],
      );
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
      res.json({ fixture: { ...fixture, events: eventResult.rows }, videoBroadcastRightsGranted: false, videoStreamsIncluded: false });
    } catch (error) {
      console.error('Public sports fixture details failed:', error);
      res.status(503).json({ error: 'SPORTS_FIXTURE_DETAILS_UNAVAILABLE' });
    }
  });

  // Public catalog metadata ONLY (never exposes protected media_sources stream URLs)
  router.get('/catalog', async (req, res) => {
    try {
      const enforceRights = shouldEnforceContentRights();
      const territoryCode = enforceRights ? resolvePlaybackTerritory(req.headers as Record<string, unknown>) : null;
      if (enforceRights && !territoryCode) {
        res.status(503).json({ error: 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED' });
        return;
      }
      const rightsParams = enforceRights ? [territoryCode] : [];
      const channelQuery = enforceRights
        ? `SELECT c.id,c.slug,c.name_ar,c.name_en,c.name_tr,c.description_ar,c.description_en,c.description_tr,
                  c.country_id,c.category_id,c.poster_url,c.logo_code,c.stream_status,c.stream_type,c.channel_number,
                  c.is_free_preview,c.is_featured,c.license_holder,c.is_active
           FROM channels c WHERE c.is_active=TRUE AND EXISTS (
             SELECT 1 FROM content_rights cr WHERE cr.target_type='channel' AND cr.target_id=c.id
               AND cr.territory_code=$1 AND cr.rights_status='active'
               AND (cr.valid_from IS NULL OR cr.valid_from<=NOW())
               AND (cr.valid_until IS NULL OR cr.valid_until>NOW())
               AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_live_streaming=TRUE
           ) ORDER BY c.channel_number`
        : 'SELECT id,slug,name_ar,name_en,name_tr,description_ar,description_en,description_tr,country_id,category_id,poster_url,logo_code,stream_status,stream_type,channel_number,is_free_preview,is_featured,license_holder,is_active FROM channels WHERE is_active=TRUE ORDER BY channel_number';
      const movieQuery = enforceRights
        ? `SELECT m.id,m.slug,m.title_ar,m.title_en,m.title_tr,m.synopsis_ar,m.synopsis_en,m.synopsis_tr,m.poster_url,m.backdrop_url,
                  m.release_year,m.duration_minutes,m.age_rating,m.original_lang,m.rating_score,m.country_id,m.cast_json,m.stream_type,
                  m.is_featured,m.is_free_preview,m.license_holder,m.is_active,m.created_at
           FROM movies m WHERE m.is_active=TRUE AND EXISTS (
             SELECT 1 FROM content_rights cr WHERE cr.target_type='movie' AND cr.target_id=m.id
               AND cr.territory_code=$1 AND cr.rights_status='active'
               AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW())
               AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE
           ) ORDER BY m.is_featured DESC,m.release_year DESC`
        : 'SELECT id,slug,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,poster_url,backdrop_url,release_year,duration_minutes,age_rating,original_lang,rating_score,country_id,cast_json,stream_type,is_featured,is_free_preview,license_holder,is_active,created_at FROM movies WHERE is_active=TRUE ORDER BY is_featured DESC,release_year DESC';
      const seriesQuery = enforceRights
        ? `SELECT s.id,s.slug,s.title_ar,s.title_en,s.title_tr,s.synopsis_ar,s.synopsis_en,s.synopsis_tr,s.poster_url,s.backdrop_url,
                  s.release_year,s.episode_duration_minutes,s.age_rating,s.original_lang,s.rating_score,s.country_id,s.cast_json,s.stream_type,
                  s.is_featured,s.is_free_preview,s.season_count,s.license_holder,s.is_active,s.created_at
           FROM series s WHERE s.is_active=TRUE AND (
             EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='series' AND cr.target_id=s.id
               AND cr.territory_code=$1 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW())
               AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0
               AND cr.allows_subscription_streaming=TRUE)
             OR EXISTS (SELECT 1 FROM episodes e JOIN content_rights cr ON cr.target_type='episode' AND cr.target_id=e.id
               WHERE e.series_id=s.id AND e.is_active=TRUE AND cr.territory_code=$1 AND cr.rights_status='active'
                 AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW())
                 AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE)
           ) ORDER BY s.is_featured DESC,s.release_year DESC`
        : 'SELECT id,slug,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,poster_url,backdrop_url,release_year,episode_duration_minutes,age_rating,original_lang,rating_score,country_id,cast_json,stream_type,is_featured,is_free_preview,season_count,license_holder,is_active,created_at FROM series WHERE is_active=TRUE ORDER BY is_featured DESC,release_year DESC';
      const epgQuery = enforceRights
        ? `SELECT ep.id,ep.channel_id,ep.slot_index,ep.duration_minutes,ep.title_ar,ep.title_en,ep.title_tr,
                  ep.description_ar,ep.description_en,ep.description_tr,ep.category_label,ep.is_demo_schedule
           FROM epg_programs ep WHERE EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='channel'
             AND cr.target_id=ep.channel_id AND cr.territory_code=$1 AND cr.rights_status='active'
             AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW())
             AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_live_streaming=TRUE)
           ORDER BY ep.channel_id,ep.slot_index`
        : 'SELECT id,channel_id,slot_index,duration_minutes,title_ar,title_en,title_tr,description_ar,description_en,description_tr,category_label,is_demo_schedule FROM epg_programs ORDER BY channel_id,slot_index';
      const [
        countriesRes,
        categoriesRes,
        plansRes,
        channelsRes,
        moviesRes,
        seriesRes,
        movieGenresRes,
        seriesGenresRes,
        epgRes,
        watchCountsRes,
      ] = await Promise.all([
        dbQuery<{
          id: string;
          code: string;
          name_ar: string;
          name_en: string;
          name_tr: string;
          region: string;
          sort_order: number;
          is_active: boolean;
        }>('SELECT id, code, name_ar, name_en, name_tr, region, sort_order, is_active FROM countries WHERE is_active = TRUE ORDER BY sort_order, name_en'),
        dbQuery<{
          id: string;
          slug: string;
          name_ar: string;
          name_en: string;
          name_tr: string;
          kind: 'live' | 'movie' | 'series' | 'all';
          sort_order: number;
          is_active: boolean;
        }>('SELECT id, slug, name_ar, name_en, name_tr, kind, sort_order, is_active FROM channel_categories WHERE is_active = TRUE ORDER BY sort_order, name_en'),
        dbQuery<{
          id: string;
          slug: string;
          name_ar: string;
          name_en: string;
          name_tr: string;
          description_ar: string;
          description_en: string;
          description_tr: string;
          billing_cycle: 'monthly' | 'quarterly' | 'annual';
          duration_days: number;
          price_usd: string;
          price_try: string;
          price_eur: string;
          max_devices: number;
          max_quality: 'HD' | '4K';
          includes_live_tv: boolean;
          is_active: boolean;
          sort_order: number;
        }>('SELECT id, slug, name_ar, name_en, name_tr, description_ar, description_en, description_tr, billing_cycle, duration_days, price_usd, price_try, price_eur, max_devices, max_quality, includes_live_tv, is_active, sort_order FROM subscription_plans WHERE is_active = TRUE ORDER BY sort_order'),
        dbQuery<{
          id: string;
          slug: string;
          name_ar: string;
          name_en: string;
          name_tr: string;
          description_ar: string;
          description_en: string;
          description_tr: string;
          country_id: string;
          category_id: string;
          poster_url: string;
          logo_code: string;
          stream_status: 'open_reference' | 'licensed_demo' | 'live';
          stream_type: 'hls' | 'dash';
          channel_number: number;
          is_free_preview: boolean;
          is_featured: boolean;
          license_holder: string;
          is_active: boolean;
        }>(channelQuery, rightsParams),
        dbQuery<{
          id: string;
          slug: string;
          title_ar: string;
          title_en: string;
          title_tr: string;
          synopsis_ar: string;
          synopsis_en: string;
          synopsis_tr: string;
          poster_url: string;
          backdrop_url: string;
          release_year: number;
          duration_minutes: number;
          age_rating: string;
          original_lang: LanguageCode;
          rating_score: string;
          country_id: string;
          cast_json: string[];
          stream_type: 'hls' | 'dash';
          is_featured: boolean;
          is_free_preview: boolean;
          license_holder: string;
          is_active: boolean;
          created_at: string;
        }>(movieQuery, rightsParams),
        dbQuery<{
          id: string;
          slug: string;
          title_ar: string;
          title_en: string;
          title_tr: string;
          synopsis_ar: string;
          synopsis_en: string;
          synopsis_tr: string;
          poster_url: string;
          backdrop_url: string;
          release_year: number;
          episode_duration_minutes: number;
          age_rating: string;
          original_lang: LanguageCode;
          rating_score: string;
          country_id: string;
          cast_json: string[];
          stream_type: 'hls' | 'dash';
          is_featured: boolean;
          is_free_preview: boolean;
          season_count: number;
          license_holder: string;
          is_active: boolean;
          created_at: string;
        }>(seriesQuery, rightsParams),
        dbQuery<{ movie_id: string; genre_id: string }>('SELECT movie_id, genre_id FROM movie_genres'),
        dbQuery<{ series_id: string; genre_id: string }>('SELECT series_id, genre_id FROM series_genres'),
        dbQuery<EpgRow>(epgQuery, rightsParams),
        dbQuery<{ item_id: string; watch_count: number }>(
          'SELECT item_id, COUNT(*)::int AS watch_count FROM watch_history GROUP BY item_id',
        ),
      ]);

      const movieGenresMap = new Map<string, string[]>();
      for (const mg of movieGenresRes.rows) {
        const list = movieGenresMap.get(mg.movie_id) ?? [];
        list.push(mg.genre_id);
        movieGenresMap.set(mg.movie_id, list);
      }
      const seriesGenresMap = new Map<string, string[]>();
      for (const sg of seriesGenresRes.rows) {
        const list = seriesGenresMap.get(sg.series_id) ?? [];
        list.push(sg.genre_id);
        seriesGenresMap.set(sg.series_id, list);
      }
      const epgByChannel = new Map<string, EpgRow[]>();
      for (const row of epgRes.rows) {
        const list = epgByChannel.get(row.channel_id) ?? [];
        list.push(row);
        epgByChannel.set(row.channel_id, list);
      }
      const watchCountMap = new Map<string, number>();
      for (const row of watchCountsRes.rows) {
        watchCountMap.set(row.item_id, Number(row.watch_count) || 0);
      }

      const allTitles: Title[] = [
        ...moviesRes.rows.map((m) => ({
          id: m.id,
          slug: m.slug,
          kind: 'movie' as const,
          titleAr: m.title_ar,
          titleEn: m.title_en,
          titleTr: m.title_tr,
          synopsisAr: m.synopsis_ar,
          synopsisEn: m.synopsis_en,
          synopsisTr: m.synopsis_tr,
          posterUrl: m.poster_url,
          backdropUrl: m.backdrop_url,
          releaseYear: m.release_year,
          durationMinutes: m.duration_minutes,
          ageRating: m.age_rating,
          originalLang: m.original_lang || 'ar',
          ratingScore: Number(m.rating_score) || 8.4,
          watchCount: watchCountMap.get(m.id) ?? 0,
          countryId: m.country_id,
          categoryIds: movieGenresMap.get(m.id) ?? ['cinema'],
          cast: Array.isArray(m.cast_json) ? m.cast_json : [],
          streamType: m.stream_type,
          isFeatured: Boolean(m.is_featured),
          isFreePreview: Boolean(m.is_free_preview),
          licenseHolder: m.license_holder,
          isActive: Boolean(m.is_active),
          createdAt: Date.parse(m.created_at) || undefined,
        })),
        ...seriesRes.rows.map((s) => ({
          id: s.id,
          slug: s.slug,
          kind: 'series' as const,
          titleAr: s.title_ar,
          titleEn: s.title_en,
          titleTr: s.title_tr,
          synopsisAr: s.synopsis_ar,
          synopsisEn: s.synopsis_en,
          synopsisTr: s.synopsis_tr,
          posterUrl: s.poster_url,
          backdropUrl: s.backdrop_url,
          releaseYear: s.release_year,
          durationMinutes: s.episode_duration_minutes,
          ageRating: s.age_rating,
          originalLang: s.original_lang || 'tr',
          ratingScore: Number(s.rating_score) || 8.7,
          watchCount: watchCountMap.get(s.id) ?? 0,
          countryId: s.country_id,
          categoryIds: seriesGenresMap.get(s.id) ?? ['drama'],
          cast: Array.isArray(s.cast_json) ? s.cast_json : [],
          streamType: s.stream_type,
          isFeatured: Boolean(s.is_featured),
          isFreePreview: Boolean(s.is_free_preview),
          seasonCount: s.season_count,
          licenseHolder: s.license_holder,
          isActive: Boolean(s.is_active),
          createdAt: Date.parse(s.created_at) || undefined,
        })),
      ];

      const querySearch = typeof req.query.q === 'string' ? req.query.q : undefined;
      const queryKind =
        req.query.kind === 'movie' || req.query.kind === 'series' ? req.query.kind : undefined;
      const queryCountry = typeof req.query.country === 'string' ? req.query.country : undefined;
      const queryCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
      const queryYear =
        typeof req.query.year === 'string' && Number.isFinite(Number(req.query.year))
          ? Number(req.query.year)
          : undefined;
      const queryLang =
        req.query.lang === 'ar' || req.query.lang === 'en' || req.query.lang === 'tr'
          ? req.query.lang
          : undefined;
      const querySort =
        req.query.sort === 'newest' || req.query.sort === 'popular' || req.query.sort === 'featured'
          ? req.query.sort
          : undefined;

      const filteredTitles =
        querySearch || queryKind || queryCountry || queryCategory || queryYear || queryLang || querySort
          ? filterTitles(allTitles, {
              search: querySearch,
              kind: queryKind ?? 'all',
              countryId: queryCountry ?? 'all',
              categoryId: queryCategory ?? 'all',
              year: queryYear ?? 'all',
              originalLang: queryLang ?? 'all',
              sortBy: querySort ?? 'featured',
            })
          : allTitles;

      res.json({
        countries: countriesRes.rows.map((c) => ({
          id: c.id,
          code: c.code,
          nameAr: c.name_ar,
          nameEn: c.name_en,
          nameTr: c.name_tr,
          region: c.region,
          sortOrder: c.sort_order,
          isActive: Boolean(c.is_active),
        })),
        categories: categoriesRes.rows.map((cat) => ({
          id: cat.id,
          slug: cat.slug,
          nameAr: cat.name_ar,
          nameEn: cat.name_en,
          nameTr: cat.name_tr,
          kind: cat.kind,
          sortOrder: cat.sort_order,
          isActive: Boolean(cat.is_active),
        })),
        plans: plansRes.rows.map((p) => ({
          id: p.id,
          slug: p.slug,
          nameAr: p.name_ar,
          nameEn: p.name_en,
          nameTr: p.name_tr,
          descriptionAr: p.description_ar,
          descriptionEn: p.description_en,
          descriptionTr: p.description_tr,
          billingCycle: p.billing_cycle,
          durationDays: p.duration_days,
          priceUsd: Number(p.price_usd),
          priceTry: Number(p.price_try),
          priceEur: Number(p.price_eur),
          maxDevices: p.max_devices,
          maxQuality: p.max_quality,
          includesLiveTv: Boolean(p.includes_live_tv),
          isActive: Boolean(p.is_active),
          sortOrder: p.sort_order,
        })),
        channels: channelsRes.rows.map((ch) => {
          const schedule = buildChannelEpgSchedule(epgByChannel.get(ch.id) ?? []);
          return {
            id: ch.id,
            slug: ch.slug,
            nameAr: ch.name_ar,
            nameEn: ch.name_en,
            nameTr: ch.name_tr,
            descriptionAr: ch.description_ar,
            descriptionEn: ch.description_en,
            descriptionTr: ch.description_tr,
            countryId: ch.country_id,
            categoryId: ch.category_id,
            posterUrl: ch.poster_url,
            logoCode: ch.logo_code || 'SX',
            streamStatus: ch.stream_status || 'open_reference',
            streamType: ch.stream_type,
            channelNumber: ch.channel_number,
            isFreePreview: Boolean(ch.is_free_preview),
            isFeatured: Boolean(ch.is_featured),
            licenseHolder: ch.license_holder,
            isActive: Boolean(ch.is_active),
            epgNow: schedule[0] ?? null,
            epgNext: schedule[1] ?? null,
          };
        }),
        titles: filteredTitles,
      });
    } catch (err) {
      console.error('Catalog read error:', err);
      res.status(500).json({ error: 'CATALOG_LOAD_FAILED' });
    }
  });

  // Live TV EPG program schedule per channel (never exposes streamUrl)
  router.get('/channels/epg', async (req, res) => {
    try {
      const enforceRights = shouldEnforceContentRights();
      const territoryCode = enforceRights ? resolvePlaybackTerritory(req.headers as Record<string, unknown>) : null;
      if (enforceRights && !territoryCode) {
        res.status(503).json({ error: 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED' });
        return;
      }
      const epgRes = await dbQuery<EpgRow>(
        enforceRights
          ? `SELECT ep.id,ep.channel_id,ep.slot_index,ep.duration_minutes,ep.title_ar,ep.title_en,ep.title_tr,
                    ep.description_ar,ep.description_en,ep.description_tr,ep.category_label,ep.is_demo_schedule
             FROM epg_programs ep WHERE EXISTS (SELECT 1 FROM content_rights cr
               WHERE cr.target_type='channel' AND cr.target_id=ep.channel_id AND cr.territory_code=$1
                 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW())
                 AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0
                 AND cr.allows_live_streaming=TRUE) ORDER BY ep.channel_id,ep.slot_index`
          : 'SELECT id,channel_id,slot_index,duration_minutes,title_ar,title_en,title_tr,description_ar,description_en,description_tr,category_label,is_demo_schedule FROM epg_programs ORDER BY channel_id,slot_index',
        enforceRights ? [territoryCode] : [],
      );
      const grouped = new Map<string, EpgRow[]>();
      for (const row of epgRes.rows) {
        const list = grouped.get(row.channel_id) ?? [];
        list.push(row);
        grouped.set(row.channel_id, list);
      }
      const channels: Record<string, EpgProgram[]> = {};
      for (const [channelId, rows] of grouped.entries()) {
        channels[channelId] = buildChannelEpgSchedule(rows);
      }
      res.json({ channels });
    } catch (err) {
      console.error('EPG load error:', err);
      res.status(500).json({ error: 'EPG_LOAD_FAILED' });
    }
  });

  // Full Movie or Series detail page payload (seasons, episodes, similarTitles; zero streamUrl)
  router.get('/titles/:titleId', async (req, res) => {
    const titleId = String(req.params.titleId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!titleId) {
      res.status(400).json({ error: 'INVALID_TITLE_ID' });
      return;
    }
    try {
      const enforceRights = shouldEnforceContentRights();
      const territoryCode = enforceRights ? resolvePlaybackTerritory(req.headers as Record<string, unknown>) : null;
      if (enforceRights && !territoryCode) {
        res.status(503).json({ error: 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED' });
        return;
      }
      const detailRightsParams = enforceRights ? [territoryCode] : [];
      const movieDetailQuery = enforceRights
        ? `SELECT m.id,m.slug,m.title_ar,m.title_en,m.title_tr,m.synopsis_ar,m.synopsis_en,m.synopsis_tr,m.poster_url,m.backdrop_url,m.release_year,m.duration_minutes,m.age_rating,m.original_lang,m.rating_score,m.country_id,m.cast_json,m.stream_type,m.is_featured,m.is_free_preview,m.license_holder,m.is_active FROM movies m WHERE m.is_active=TRUE AND EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='movie' AND cr.target_id=m.id AND cr.territory_code=$1 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE)`
        : 'SELECT id,slug,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,poster_url,backdrop_url,release_year,duration_minutes,age_rating,original_lang,rating_score,country_id,cast_json,stream_type,is_featured,is_free_preview,license_holder,is_active FROM movies WHERE is_active=TRUE';
      const seriesDetailQuery = enforceRights
        ? `SELECT s.id,s.slug,s.title_ar,s.title_en,s.title_tr,s.synopsis_ar,s.synopsis_en,s.synopsis_tr,s.poster_url,s.backdrop_url,s.release_year,s.episode_duration_minutes,s.age_rating,s.original_lang,s.rating_score,s.country_id,s.cast_json,s.stream_type,s.is_featured,s.is_free_preview,s.season_count,s.license_holder,s.is_active FROM series s WHERE s.is_active=TRUE AND (EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='series' AND cr.target_id=s.id AND cr.territory_code=$1 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE) OR EXISTS (SELECT 1 FROM episodes e JOIN content_rights cr ON cr.target_type='episode' AND cr.target_id=e.id WHERE e.series_id=s.id AND e.is_active=TRUE AND cr.territory_code=$1 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE))`
        : 'SELECT id,slug,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,poster_url,backdrop_url,release_year,episode_duration_minutes,age_rating,original_lang,rating_score,country_id,cast_json,stream_type,is_featured,is_free_preview,season_count,license_holder,is_active FROM series WHERE is_active=TRUE';
      const episodeDetailQuery = enforceRights
        ? `SELECT e.id,e.series_id,e.season_number,e.episode_number,e.title_ar,e.title_en,e.title_tr,e.synopsis_ar,e.synopsis_en,e.synopsis_tr,e.duration_minutes,e.thumbnail_url,e.stream_type,e.is_free_preview FROM episodes e WHERE e.series_id=$1 AND e.is_active=TRUE AND (EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='episode' AND cr.target_id=e.id AND cr.territory_code=$2 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE) OR EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='series' AND cr.target_id=e.series_id AND cr.territory_code=$2 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE)) ORDER BY e.season_number,e.episode_number`
        : `SELECT id,series_id,season_number,episode_number,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,duration_minutes,thumbnail_url,stream_type,is_free_preview FROM episodes WHERE series_id=$1 AND is_active=TRUE ORDER BY season_number,episode_number`;
      const [moviesRes, seriesRes, movieGenresRes, seriesGenresRes, seasonsRes, episodesRes, watchCountsRes] =
        await Promise.all([
          dbQuery<{
            id: string;
            slug: string;
            title_ar: string;
            title_en: string;
            title_tr: string;
            synopsis_ar: string;
            synopsis_en: string;
            synopsis_tr: string;
            poster_url: string;
            backdrop_url: string;
            release_year: number;
            duration_minutes: number;
            age_rating: string;
            original_lang: LanguageCode;
            rating_score: string;
            country_id: string;
            cast_json: string[];
            stream_type: 'hls' | 'dash';
            is_featured: boolean;
            is_free_preview: boolean;
            license_holder: string;
            is_active: boolean;
          }>(movieDetailQuery, detailRightsParams),
          dbQuery<{
            id: string;
            slug: string;
            title_ar: string;
            title_en: string;
            title_tr: string;
            synopsis_ar: string;
            synopsis_en: string;
            synopsis_tr: string;
            poster_url: string;
            backdrop_url: string;
            release_year: number;
            episode_duration_minutes: number;
            age_rating: string;
            original_lang: LanguageCode;
            rating_score: string;
            country_id: string;
            cast_json: string[];
            stream_type: 'hls' | 'dash';
            is_featured: boolean;
            is_free_preview: boolean;
            season_count: number;
            license_holder: string;
            is_active: boolean;
          }>(seriesDetailQuery, detailRightsParams),
          dbQuery<{ movie_id: string; genre_id: string }>('SELECT movie_id, genre_id FROM movie_genres'),
          dbQuery<{ series_id: string; genre_id: string }>('SELECT series_id, genre_id FROM series_genres'),
          dbQuery<{
            id: string;
            series_id: string;
            season_number: number;
            title_ar: string;
            title_en: string;
            title_tr: string;
            release_year: number | null;
          }>('SELECT id, series_id, season_number, title_ar, title_en, title_tr, release_year FROM seasons WHERE series_id = $1 ORDER BY season_number ASC', [titleId]),
          dbQuery<{
            id: string;
            series_id: string;
            season_number: number;
            episode_number: number;
            title_ar: string;
            title_en: string;
            title_tr: string;
            synopsis_ar: string;
            synopsis_en: string;
            synopsis_tr: string;
            duration_minutes: number;
            thumbnail_url: string;
            stream_type: 'hls' | 'dash';
            is_free_preview: boolean;
          }>(episodeDetailQuery, enforceRights ? [titleId,territoryCode] : [titleId]),
          dbQuery<{ item_id: string; watch_count: number }>(
            'SELECT item_id, COUNT(*)::int AS watch_count FROM watch_history GROUP BY item_id',
          ),
        ]);

      const movieGenresMap = new Map<string, string[]>();
      for (const mg of movieGenresRes.rows) {
        const list = movieGenresMap.get(mg.movie_id) ?? [];
        list.push(mg.genre_id);
        movieGenresMap.set(mg.movie_id, list);
      }
      const seriesGenresMap = new Map<string, string[]>();
      for (const sg of seriesGenresRes.rows) {
        const list = seriesGenresMap.get(sg.series_id) ?? [];
        list.push(sg.genre_id);
        seriesGenresMap.set(sg.series_id, list);
      }
      const watchCountMap = new Map<string, number>();
      for (const row of watchCountsRes.rows) {
        watchCountMap.set(row.item_id, Number(row.watch_count) || 0);
      }

      const catalogTitles: Title[] = [
        ...moviesRes.rows.map((m) => ({
          id: m.id,
          slug: m.slug,
          kind: 'movie' as const,
          titleAr: m.title_ar,
          titleEn: m.title_en,
          titleTr: m.title_tr,
          synopsisAr: m.synopsis_ar,
          synopsisEn: m.synopsis_en,
          synopsisTr: m.synopsis_tr,
          posterUrl: m.poster_url,
          backdropUrl: m.backdrop_url,
          releaseYear: m.release_year,
          durationMinutes: m.duration_minutes,
          ageRating: m.age_rating,
          originalLang: m.original_lang || 'ar',
          ratingScore: Number(m.rating_score) || 8.4,
          watchCount: watchCountMap.get(m.id) ?? 0,
          countryId: m.country_id,
          categoryIds: movieGenresMap.get(m.id) ?? ['cinema'],
          cast: Array.isArray(m.cast_json) ? m.cast_json : [],
          streamType: m.stream_type,
          isFeatured: Boolean(m.is_featured),
          isFreePreview: Boolean(m.is_free_preview),
          licenseHolder: m.license_holder,
          isActive: Boolean(m.is_active),
        })),
        ...seriesRes.rows.map((s) => ({
          id: s.id,
          slug: s.slug,
          kind: 'series' as const,
          titleAr: s.title_ar,
          titleEn: s.title_en,
          titleTr: s.title_tr,
          synopsisAr: s.synopsis_ar,
          synopsisEn: s.synopsis_en,
          synopsisTr: s.synopsis_tr,
          posterUrl: s.poster_url,
          backdropUrl: s.backdrop_url,
          releaseYear: s.release_year,
          durationMinutes: s.episode_duration_minutes,
          ageRating: s.age_rating,
          originalLang: s.original_lang || 'tr',
          ratingScore: Number(s.rating_score) || 8.7,
          watchCount: watchCountMap.get(s.id) ?? 0,
          countryId: s.country_id,
          categoryIds: seriesGenresMap.get(s.id) ?? ['drama'],
          cast: Array.isArray(s.cast_json) ? s.cast_json : [],
          streamType: s.stream_type,
          isFeatured: Boolean(s.is_featured),
          isFreePreview: Boolean(s.is_free_preview),
          seasonCount: s.season_count,
          licenseHolder: s.license_holder,
          isActive: Boolean(s.is_active),
        })),
      ];

      const target = catalogTitles.find((t) => t.id === titleId);
      if (!target) {
        res.status(404).json({ error: 'TITLE_NOT_FOUND' });
        return;
      }

      const similarTitles = getSimilarTitles(target, catalogTitles, 4);

      res.json({
        title: target,
        seasons: seasonsRes.rows.map((s) => ({
          id: s.id,
          seriesId: s.series_id,
          seasonNumber: s.season_number,
          titleAr: s.title_ar,
          titleEn: s.title_en,
          titleTr: s.title_tr,
          releaseYear: s.release_year,
        })),
        episodes: episodesRes.rows.map((e) => ({
          id: e.id,
          titleId: e.series_id,
          seasonNumber: e.season_number,
          episodeNumber: e.episode_number,
          titleAr: e.title_ar,
          titleEn: e.title_en,
          titleTr: e.title_tr,
          synopsisAr: e.synopsis_ar,
          synopsisEn: e.synopsis_en,
          synopsisTr: e.synopsis_tr,
          durationMinutes: e.duration_minutes,
          thumbnailUrl: e.thumbnail_url,
          streamType: e.stream_type,
          isFreePreview: Boolean(e.is_free_preview),
        })),
        similarTitles,
      });
    } catch (err) {
      console.error('Title detail load error:', err);
      res.status(500).json({ error: 'TITLE_DETAIL_LOAD_FAILED' });
    }
  });

  // Series episodes metadata ONLY (never exposes protected streamUrl)
  router.get('/titles/:titleId/episodes', async (req, res) => {
    const titleId = String(req.params.titleId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!titleId) {
      res.status(400).json({ error: 'INVALID_TITLE_ID' });
      return;
    }
    try {
      const enforceRights = shouldEnforceContentRights();
      const territoryCode = enforceRights ? resolvePlaybackTerritory(req.headers as Record<string, unknown>) : null;
      if (enforceRights && !territoryCode) {
        res.status(503).json({ error: 'CONTENT_CATALOG_TERRITORY_NOT_CONFIGURED' });
        return;
      }
      const episodesQuery = enforceRights
        ? `SELECT e.id,e.series_id,e.season_number,e.episode_number,e.title_ar,e.title_en,e.title_tr,e.synopsis_ar,e.synopsis_en,e.synopsis_tr,e.duration_minutes,e.thumbnail_url,e.stream_type,e.is_free_preview FROM episodes e WHERE e.series_id=$1 AND e.is_active=TRUE AND (EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='episode' AND cr.target_id=e.id AND cr.territory_code=$2 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE) OR EXISTS (SELECT 1 FROM content_rights cr WHERE cr.target_type='series' AND cr.target_id=e.series_id AND cr.territory_code=$2 AND cr.rights_status='active' AND (cr.valid_from IS NULL OR cr.valid_from<=NOW()) AND (cr.valid_until IS NULL OR cr.valid_until>NOW()) AND CARDINALITY(cr.allowed_platforms)>0 AND cr.allows_subscription_streaming=TRUE)) ORDER BY e.season_number,e.episode_number`
        : `SELECT id,series_id,season_number,episode_number,title_ar,title_en,title_tr,synopsis_ar,synopsis_en,synopsis_tr,duration_minutes,thumbnail_url,stream_type,is_free_preview FROM episodes WHERE series_id=$1 AND is_active=TRUE ORDER BY season_number,episode_number`;
      const epRes = await dbQuery<{
        id: string;
        series_id: string;
        season_number: number;
        episode_number: number;
        title_ar: string;
        title_en: string;
        title_tr: string;
        synopsis_ar: string;
        synopsis_en: string;
        synopsis_tr: string;
        duration_minutes: number;
        thumbnail_url: string;
        stream_type: 'hls' | 'dash';
        is_free_preview: boolean;
      }>(episodesQuery, enforceRights ? [titleId,territoryCode] : [titleId]);

      res.json({
        episodes: epRes.rows.map((e) => ({
          id: e.id,
          titleId: e.series_id,
          seasonNumber: e.season_number,
          episodeNumber: e.episode_number,
          titleAr: e.title_ar,
          titleEn: e.title_en,
          titleTr: e.title_tr,
          synopsisAr: e.synopsis_ar,
          synopsisEn: e.synopsis_en,
          synopsisTr: e.synopsis_tr,
          durationMinutes: e.duration_minutes,
          thumbnailUrl: e.thumbnail_url,
          streamType: e.stream_type,
          isFreePreview: Boolean(e.is_free_preview),
        })),
      });
    } catch (err) {
      console.error('Episodes load error:', err);
      res.status(500).json({ error: 'EPISODES_LOAD_FAILED' });
    }
  });

  // Server-enforced playback authorization (checks token, active subscription, device slot, and PostgreSQL media_sources)
  router.post('/playback/authorize', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');

    const parsed = playbackAuthorizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PLAYBACK_REQUEST' });
      return;
    }

    const { targetType, targetId, deviceId } = parsed.data;

    const gatewayConfigured = isPlaybackGatewayConfigured();
    const previewUnproxied = isPreviewUnproxiedPlaybackEnabled() && req.headers.origin === PREVIEW_UI_ORIGIN;
    if (process.env.NODE_ENV === 'production' && !gatewayConfigured && !previewUnproxied) {
      res.status(503).json({ error: 'SECURE_PLAYBACK_GATEWAY_NOT_CONFIGURED' });
      return;
    }

    try {
      const principal = await resolvePrincipalFromHeader(req.headers.authorization);
      let playbackPlatform: 'web' | 'android' | 'android_tv' | 'ios' | null = null;
      if (shouldEnforceContentRights()) {
        if (!principal) {
          res.status(401).json({ error: 'AUTH_REQUIRED_FOR_CONTENT_RIGHTS_CHECK' });
          return;
        }
        const territoryCode = resolvePlaybackTerritory(req.headers as Record<string, unknown>);
        if (!territoryCode) {
          res.status(503).json({ error: 'PLAYBACK_TERRITORY_NOT_CONFIGURED' });
          return;
        }
        const deviceResult = await dbQuery<{ platform: string }>(
          'SELECT platform FROM user_devices WHERE user_id=$1 AND device_id=$2 LIMIT 1',
          [principal.userId,deviceId],
        );
        playbackPlatform = deviceResult.rows[0] ? toRightsPlatform(deviceResult.rows[0].platform) : null;
        if (!playbackPlatform) {
          res.status(403).json({ error: 'DEVICE_NOT_REGISTERED_FOR_CONTENT_RIGHTS' });
          return;
        }
        const requiredRight = targetType === 'channel' ? 'allows_live_streaming' : 'allows_subscription_streaming';
        const rightsResult = await dbQuery<{ allowed: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM content_rights
             WHERE ((target_type=$1 AND target_id=$2) OR ($1='episode' AND target_type='series'
               AND target_id=(SELECT series_id FROM episodes WHERE id=$2 LIMIT 1)))
               AND territory_code=$3 AND rights_status='active'
               AND (valid_from IS NULL OR valid_from <= NOW())
               AND (valid_until IS NULL OR valid_until > NOW())
               AND $4 = ANY(allowed_platforms)
               AND CASE WHEN $5='allows_live_streaming' THEN allows_live_streaming ELSE allows_subscription_streaming END = TRUE
           ) AS allowed`,
          [targetType,targetId,territoryCode,playbackPlatform,requiredRight],
        );
        if (!rightsResult.rows[0]?.allowed) {
          res.status(403).json({ error: 'CONTENT_RIGHTS_NOT_ACTIVE_FOR_TERRITORY_OR_PLATFORM' });
          return;
        }
      }

      const sourceRes = await dbQuery<{
        stream_type: 'hls' | 'dash';
        stream_url: string;
        license_note: string;
        is_free_preview: boolean;
      }>(
        'SELECT stream_type, stream_url, license_note, is_free_preview FROM media_sources WHERE target_type = $1 AND target_id = $2 LIMIT 1',
        [targetType, targetId],
      );

      const dbSource = sourceRes.rows[0];
      const fallback = getServerStreamFallback(targetType, targetId);
      const resolvedUrl = dbSource?.stream_url ?? fallback?.streamUrl ?? null;
      const resolvedType = dbSource?.stream_type ?? fallback?.streamType ?? 'hls';
      const isFreePreview =
        dbSource !== undefined ? Boolean(dbSource.is_free_preview) : Boolean(fallback?.isFreePreview);
      const licenseHolder = dbSource?.license_note ?? fallback?.licenseHolder ?? 'Licensed Stream';

      if (!resolvedUrl) {
        res.status(404).json({ error: 'MEDIA_SOURCE_NOT_FOUND' });
        return;
      }

      if (!isFreePreview) {
        if (!principal) {
          res.status(401).json({ error: 'AUTH_REQUIRED' });
          return;
        }

        const isAdminRole = principal.permissions.has('admin:access');
        const subSummary = await getActiveSubscriptionSummary(principal.userId);
        const hasActivePlan = subSummary.subscriptionStatus === 'active';

        if (!isAdminRole && !hasActivePlan) {
          res.status(403).json({
            error: 'SUBSCRIPTION_REQUIRED',
            subscriptionStatus: subSummary.subscriptionStatus,
          });
          return;
        }

        if (!isAdminRole) {
          const devRes = await dbQuery<{ device_id: string }>(
            'SELECT device_id FROM user_devices WHERE user_id = $1 ORDER BY last_active_at DESC, created_at DESC',
            [principal.userId],
          );
          const registeredDeviceIds = devRes.rows.map((d) => d.device_id);
          if (!registeredDeviceIds.includes(deviceId)) {
            res.status(403).json({ error: 'DEVICE_NOT_REGISTERED' });
            return;
          }
          if (!canAuthorizeDevice(registeredDeviceIds.slice(0, subSummary.maxDevices), deviceId, subSummary.maxDevices)) {
            res.status(403).json({
              error: 'DEVICE_LIMIT_REACHED',
              maxDevices: subSummary.maxDevices,
            });
            return;
          }
          await dbQuery(
            'UPDATE user_devices SET last_active_at = NOW(), last_ip = $1 WHERE user_id = $2 AND device_id = $3',
            [(req.ip || '').slice(0, 64), principal.userId, deviceId],
          );
        }
      }

      let resumePositionSeconds = 0;
      if (principal && targetType !== 'channel') {
        const whRes = await dbQuery<{ progress_seconds: number; completed: boolean }>(
          targetType === 'episode'
            ? 'SELECT progress_seconds, completed FROM watch_history WHERE user_id = $1 AND episode_id = $2 ORDER BY updated_at DESC LIMIT 1'
            : 'SELECT progress_seconds, completed FROM watch_history WHERE user_id = $1 AND item_id = $2 LIMIT 1',
          [principal.userId, targetId],
        );
        const wh = whRes.rows[0];
        if (wh && !wh.completed && Number(wh.progress_seconds) > 0) {
          resumePositionSeconds = Number(wh.progress_seconds);
        }
      }

      if (gatewayConfigured && !isAllowedGatewayUrl(resolvedUrl)) {
        res.status(503).json({ error: 'MEDIA_SOURCE_HOST_NOT_ALLOWED' });
        return;
      }

      const expiresAt = Date.now() + 2 * 60 * 60 * 1000;
      const sessionId = crypto.randomUUID();
      const sessionUid = principal?.userId ?? 'preview_guest';
      const isAdmin = Boolean(principal?.permissions.has('admin:access'));
      const playbackToken = signPlaybackSession({
        uid: sessionUid,
        targetType,
        targetId,
        deviceId,
        expiresAt,
        sessionId,
      });

      const playbackStreamUrl = gatewayConfigured
        ? buildPlaybackGatewayUrl('/api/v1/playback/resource/' + signPlaybackResource({
            mode: 'resource',
            sessionId,
            upstreamUrl: resolvedUrl,
            expiresAt,
          }))
        : resolvedUrl;

      await dbQuery(
        'INSERT INTO playback_sessions (session_id, user_id, auth_session_id, device_id, target_type, target_id, is_free_preview, is_admin, expires_at) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TO_TIMESTAMP($9 / 1000.0))',
        [sessionId, principal?.userId ?? null, principal?.sessionId ?? null, deviceId, targetType, targetId, isFreePreview, isAdmin, expiresAt],
      );

      const exoPlayerMedia: ExoPlayerMediaContract = {
        mediaId: targetId,
        mimeType: resolvedType === 'hls' ? 'application/x-mpegURL' : 'application/dash+xml',
        uri: playbackStreamUrl,
        authHeader: `Bearer ${playbackToken}`,
        startPositionMs: Math.max(0, Math.round(resumePositionSeconds * 1000)),
        isLive: targetType === 'channel',
      };

      res.json({
        authorized: true,
        streamType: resolvedType,
        streamUrl: playbackStreamUrl,
        playbackToken,
        sessionId,
        expiresAt,
        licenseHolder,
        resumePositionSeconds,
        exoPlayerMedia,
      });
    } catch (err) {
      console.error('Playback authorize error:', err);
      res.status(500).json({ error: 'PLAYBACK_AUTHORIZATION_FAILED' });
    }
  });

  const verifyGatewaySession = async (
    req: import('express').Request,
    res: import('express').Response,
    claims: NonNullable<ReturnType<typeof verifyPlaybackResource>>,
  ): Promise<boolean> => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const playbackClaims = verifyPlaybackToken(bearer);
    if (!playbackClaims || playbackClaims.sessionId !== claims.sessionId || claims.expiresAt > playbackClaims.expiresAt) {
      res.status(401).end('INVALID_PLAYBACK_CREDENTIAL');
      return false;
    }

    try {
      const sessionResult = await dbQuery<{
        user_id: string | null;
        auth_session_id: string | null;
        account_status: string | null;
        email_verified: boolean | null;
        auth_session_expires_at: string | null;
        auth_session_revoked_at: string | null;
        device_id: string;
        target_type: 'channel' | 'movie' | 'episode';
        target_id: string;
        is_free_preview: boolean;
        is_admin: boolean;
        expires_at: string;
        revoked_at: string | null;
      }>(
        'SELECT ps.user_id, ps.auth_session_id, u.status AS account_status, u.email_verified, ' +
        'us.expires_at AS auth_session_expires_at, us.revoked_at AS auth_session_revoked_at, ' +
        'ps.device_id, ps.target_type, ps.target_id, ps.is_free_preview, ps.is_admin, ps.expires_at, ps.revoked_at ' +
        'FROM playback_sessions ps LEFT JOIN users u ON u.id=ps.user_id ' +
        'LEFT JOIN user_sessions us ON us.id=ps.auth_session_id AND us.user_id=ps.user_id ' +
        'WHERE ps.session_id=$1 LIMIT 1',
        [claims.sessionId],
      );
      const session = sessionResult.rows[0];
      if (
        !session ||
        session.revoked_at ||
        Date.parse(session.expires_at) <= Date.now() ||
        session.device_id !== playbackClaims.deviceId ||
        session.target_type !== playbackClaims.targetType ||
        session.target_id !== playbackClaims.targetId ||
        (session.user_id ?? 'preview_guest') !== playbackClaims.uid ||
        (!session.user_id && !session.is_free_preview)
      ) {
        res.status(401).end('PLAYBACK_SESSION_REVOKED_OR_EXPIRED');
        return false;
      }

      if (session.user_id && (session.account_status !== 'active' || session.email_verified !== true)) {
        await dbQuery(
          'UPDATE playback_sessions SET revoked_at=NOW() WHERE session_id=$1 AND revoked_at IS NULL',
          [claims.sessionId],
        );
        res.status(403).end('ACCOUNT_NOT_ACTIVE');
        return false;
      }
      if (
        session.auth_session_id &&
        (!session.auth_session_expires_at ||
          session.auth_session_revoked_at ||
          Date.parse(session.auth_session_expires_at) <= Date.now())
      ) {
        await dbQuery(
          'UPDATE playback_sessions SET revoked_at=NOW() WHERE session_id=$1 AND revoked_at IS NULL',
          [claims.sessionId],
        );
        res.status(401).end('AUTH_SESSION_REVOKED_OR_EXPIRED');
        return false;
      }

      if (session.user_id && !session.is_free_preview && !session.is_admin) {
        const summary = await getActiveSubscriptionSummary(session.user_id);
        if (summary.subscriptionStatus !== 'active') {
          await dbQuery(
            'UPDATE playback_sessions SET revoked_at=NOW() WHERE session_id=$1 AND revoked_at IS NULL',
            [claims.sessionId],
          );
          res.status(403).end('SUBSCRIPTION_REQUIRED');
          return false;
        }
      }

      if (session.user_id) {
        const deviceResult = await dbQuery<{ platform: string }>(
          'SELECT platform FROM user_devices WHERE user_id=$1 AND device_id=$2 LIMIT 1',
          [session.user_id, session.device_id],
        );
        if (shouldEnforceContentRights() && !deviceResult.rows[0]) {
          res.status(403).end('DEVICE_NOT_REGISTERED_FOR_CONTENT_RIGHTS');
          return false;
        }
        if (shouldEnforceContentRights()) {
          const territoryCode = resolvePlaybackTerritory(req.headers as Record<string, unknown>);
          const platform = deviceResult.rows[0] ? toRightsPlatform(deviceResult.rows[0].platform) : null;
          if (!territoryCode || !platform) {
            res.status(503).end('PLAYBACK_TERRITORY_OR_PLATFORM_NOT_CONFIGURED');
            return false;
          }
          const requiredRight = session.target_type === 'channel' ? 'allows_live_streaming' : 'allows_subscription_streaming';
          const rightsResult = await dbQuery<{ allowed: boolean }>(
            'SELECT EXISTS (SELECT 1 FROM content_rights ' +
            "WHERE ((target_type=$1 AND target_id=$2) OR ($1='episode' AND target_type='series' " +
            'AND target_id=(SELECT series_id FROM episodes WHERE id=$2 LIMIT 1))) ' +
            "AND territory_code=$3 AND rights_status='active' " +
            'AND (valid_from IS NULL OR valid_from <= NOW()) ' +
            'AND (valid_until IS NULL OR valid_until > NOW()) ' +
            'AND $4 = ANY(allowed_platforms) ' +
            "AND CASE WHEN $5='allows_live_streaming' THEN allows_live_streaming ELSE allows_subscription_streaming END = TRUE) AS allowed",
            [session.target_type, session.target_id, territoryCode, platform, requiredRight],
          );
          if (!rightsResult.rows[0]?.allowed) {
            res.status(403).end('CONTENT_RIGHTS_NOT_ACTIVE_FOR_TERRITORY_OR_PLATFORM');
            return false;
          }
        }
      } else if (shouldEnforceContentRights()) {
        res.status(401).end('AUTH_REQUIRED_FOR_CONTENT_RIGHTS_CHECK');
        return false;
      }

      await dbQuery(
        'UPDATE playback_sessions SET last_verified_at=NOW() WHERE session_id=$1 AND revoked_at IS NULL',
        [claims.sessionId],
      );
      return true;
    } catch {
      res.status(503).end('PLAYBACK_SESSION_CHECK_UNAVAILABLE');
      return false;
    }
  };

  const handlePlaybackResource = async (
    req: import('express').Request,
    res: import('express').Response,
    expectedMode: 'resource' | 'base',
    suffix?: string,
  ) => {
    const token = typeof req.params.resourceToken === 'string' ? req.params.resourceToken : '';
    const claims = verifyPlaybackResource(token);
    if (!claims || claims.mode !== expectedMode) {
      res.status(401).end('INVALID_OR_EXPIRED_MEDIA_RESOURCE');
      return;
    }
    if (!await verifyGatewaySession(req, res, claims)) return;

    let rawQuery = '';
    const queryIndex = req.originalUrl.indexOf('?');
    if (queryIndex >= 0) rawQuery = req.originalUrl.slice(queryIndex);
    if (rawQuery.length > 2048) {
      res.status(400).end('INVALID_MEDIA_RESOURCE_QUERY');
      return;
    }

    const apiOrigin = process.env.STREAMX_PUBLIC_API_URL?.trim()
      ? new URL(process.env.STREAMX_PUBLIC_API_URL.trim()).origin
      : req.protocol + '://' + req.get('host');
    await proxyPlaybackResource({
      upstreamUrl: claims.upstreamUrl,
      sessionId: claims.sessionId,
      expiresAt: claims.expiresAt,
      apiOrigin,
      requestMethod: req.method === 'HEAD' ? 'HEAD' : 'GET',
      range: typeof req.headers.range === 'string' ? req.headers.range : undefined,
      response: res,
      baseSuffix: expectedMode === 'base' ? (suffix || '') : undefined,
      rawQuery,
    });
  };

  const runPlaybackResourceRoute = (
    req: import('express').Request,
    res: import('express').Response,
    mode: 'resource' | 'base',
    suffix?: string,
  ) => {
    void handlePlaybackResource(req, res, mode, suffix).catch(() => {
      if (res.headersSent) res.destroy();
      else res.status(502).end('PLAYBACK_GATEWAY_FAILED');
    });
  };

  router.get('/playback/resource/:resourceToken', (req, res) => {
    runPlaybackResourceRoute(req, res, 'resource');
  });
  router.get('/playback/base/:resourceToken', (req, res) => {
    runPlaybackResourceRoute(req, res, 'base');
  });
  router.get('/playback/base/:resourceToken/*', (req, res) => {
    runPlaybackResourceRoute(req, res, 'base', (req.params as Record<string, string>)['0'] || '');
  });

  // Verifies HMAC-signed playbackToken for Web/Android/Edge clients
  router.get('/playback/verify-token', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');

    // Never accept bearer credentials in a URL: query strings can be retained
    // by access logs, browser history, analytics, and intermediary systems.
    if (typeof req.query.token === 'string') {
      res.status(400).json({ valid: false, error: 'PLAYBACK_TOKEN_MUST_USE_AUTHORIZATION_HEADER' });
      return;
    }

    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ valid: false, error: 'MISSING_PLAYBACK_TOKEN' });
      return;
    }
    const verified = verifyPlaybackToken(token);
    if (!verified) {
      res.status(401).json({ valid: false, error: 'INVALID_OR_EXPIRED_PLAYBACK_TOKEN' });
      return;
    }

    try {
      const sessionRes = await dbQuery<{
        user_id: string | null;
        device_id: string;
        target_type: 'channel' | 'movie' | 'episode';
        target_id: string;
        is_free_preview: boolean;
        is_admin: boolean;
        expires_at: string;
        revoked_at: string | null;
      }>(
        `SELECT user_id, device_id, target_type, target_id, is_free_preview, is_admin, expires_at, revoked_at
         FROM playback_sessions
         WHERE session_id = $1
         LIMIT 1`,
        [verified.sessionId],
      );
      const session = sessionRes.rows[0];
      if (
        !session ||
        session.revoked_at ||
        Date.parse(session.expires_at) <= Date.now() ||
        session.device_id !== verified.deviceId ||
        session.target_type !== verified.targetType ||
        session.target_id !== verified.targetId ||
        (session.user_id ?? 'preview_guest') !== verified.uid
      ) {
        res.status(401).json({ valid: false, error: 'PLAYBACK_SESSION_REVOKED_OR_EXPIRED' });
        return;
      }

      if (session.user_id && !session.is_free_preview && !session.is_admin) {
        const summary = await getActiveSubscriptionSummary(session.user_id);
        if (summary.subscriptionStatus !== 'active') {
          await dbQuery(
            'UPDATE playback_sessions SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL',
            [verified.sessionId],
          );
          res.status(403).json({ valid: false, error: 'SUBSCRIPTION_REQUIRED' });
          return;
        }
        const deviceRes = await dbQuery<{ exists: boolean }>(
          'SELECT EXISTS(SELECT 1 FROM user_devices WHERE user_id = $1 AND device_id = $2) AS exists',
          [session.user_id, session.device_id],
        );
        if (!deviceRes.rows[0]?.exists) {
          await dbQuery(
            'UPDATE playback_sessions SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL',
            [verified.sessionId],
          );
          res.status(403).json({ valid: false, error: 'DEVICE_NOT_REGISTERED' });
          return;
        }
      }

      await dbQuery(
        'UPDATE playback_sessions SET last_verified_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL',
        [verified.sessionId],
      );
      res.json({
        valid: true,
        ...verified,
      });
    } catch (err) {
      console.error('Playback token verification failed:', err);
      res.status(503).json({ valid: false, error: 'PLAYBACK_SESSION_CHECK_UNAVAILABLE' });
    }
  });

  router.post('/playback/revoke', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = verifyPlaybackToken(token);
    if (!verified) {
      res.status(401).json({ revoked: false, error: 'INVALID_OR_EXPIRED_PLAYBACK_TOKEN' });
      return;
    }
    try {
      const result = await dbQuery(
        'UPDATE playback_sessions SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL',
        [verified.sessionId],
      );
      res.json({ revoked: result.rowCount > 0 });
    } catch (err) {
      console.error('Playback session revocation failed:', err);
      res.status(503).json({ revoked: false, error: 'PLAYBACK_SESSION_REVOCATION_UNAVAILABLE' });
    }
  });

  const { subRouter, paymentRouter } = createSubscriptionAndPaymentRouters();
  router.use('/auth', createAuthRouter());
  router.use('/account', createAccountRouter());
  router.use('/subscriptions', subRouter);
  router.use('/payments', paymentRouter);
  router.use('/admin', createAdminRouter());
  router.use('/admin/supply', createSupplyAdminRouter());

  return router;
}
