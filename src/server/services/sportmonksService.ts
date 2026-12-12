import crypto from 'node:crypto';
import { dbQuery, withDbTransaction } from '../../db/database.ts';

type JsonRecord = Record<string, unknown>;
type SportmonksOptions = {
  providerId: string;
  token: string;
  startDate: string;
  endDate: string;
  fetchImpl?: typeof fetch;
};

export type SportmonksSyncResult = {
  pages: number;
  recordsSeen: number;
  recordsCreated: number;
  recordsUpdated: number;
  recordsSkipped: number;
};

function stableProviderId(prefix: string, providerId: string, externalId: string): string {
  const digest = crypto.createHash('sha256').update(`${providerId}:${externalId}`).digest('hex').slice(0, 32);
  return `${prefix}_${digest}`;
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}
function asArray(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}
function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}
function asNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : null;
}
function safeDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function statusFromState(stateValue: unknown): 'scheduled' | 'live' | 'halftime' | 'finished' | 'postponed' | 'cancelled' | 'suspended' {
  const state = asRecord(stateValue);
  const code = asText(state.state || state.short_name || state.name).toUpperCase();
  if (['LIVE', 'INPLAY_1ST_HALF', 'INPLAY_2ND_HALF', 'INPLAY_ET', 'PEN_LIVE', '1H', '2H'].includes(code)) return 'live';
  if (['HT', 'HALF_TIME', 'HALFTIME'].includes(code)) return 'halftime';
  if (['FT', 'AET', 'FT_PEN', 'FULLTIME', 'FINISHED'].includes(code)) return 'finished';
  if (['POSTP', 'POSTPONED', 'DELAYED'].includes(code)) return 'postponed';
  if (['CANCL', 'CANCELLED', 'CANCELED'].includes(code)) return 'cancelled';
  if (['SUSP', 'SUSPENDED', 'INT', 'INTERRUPTED', 'ABAN', 'ABANDONED'].includes(code)) return 'suspended';
  return 'scheduled';
}
function participantByLocation(participants: JsonRecord[], location: 'home' | 'away'): JsonRecord | undefined {
  return participants.find((participant) => asText(asRecord(participant.meta).location).toLowerCase() === location);
}
function scoreFor(scores: JsonRecord[], location: 'home' | 'away'): number | null {
  const ranked = [...scores].sort((a, b) => {
    const rank = (description: unknown) => {
      const d = asText(description).toUpperCase();
      if (d === 'CURRENT') return 0;
      if (d.includes('2ND_HALF') || d.includes('2ND HALF')) return 1;
      if (d.includes('FULLTIME') || d === 'FT') return 2;
      return 3;
    };
    return rank(a.description) - rank(b.description);
  });
  for (const item of ranked) {
    const score = asRecord(item.score);
    const participant = asText(score.participant || item.participant).toLowerCase();
    if (participant === location) {
      const value = asNumber(score.goals ?? score.score ?? item.goals);
      if (value !== null) return value;
    }
  }
  return null;
}
function mapEventType(event: JsonRecord): string {
  const type = asRecord(event.type);
  return asText(type.name || event.type_name || event.type_id || 'match_event').slice(0, 100);
}
function validateDateRange(startDate: string, endDate: string): void {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(startDate) || !datePattern.test(endDate)) throw new Error('INVALID_SYNC_DATE_RANGE');
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (start.toISOString().slice(0, 10) !== startDate || end.toISOString().slice(0, 10) !== endDate) throw new Error('INVALID_SYNC_DATE_RANGE');
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  if (!Number.isFinite(days) || days < 0 || days > 31) throw new Error('SYNC_RANGE_MUST_BE_WITHIN_31_DAYS');
}

async function requestPage(url: URL, token: string, fetchImpl: typeof fetch): Promise<JsonRecord> {
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: token, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const code = response.status === 401 || response.status === 403 ? 'SPORTMONKS_AUTH_FAILED'
      : response.status === 429 ? 'SPORTMONKS_RATE_LIMITED'
      : response.status >= 500 ? 'SPORTMONKS_UPSTREAM_UNAVAILABLE' : 'SPORTMONKS_REQUEST_REJECTED';
    throw new Error(code);
  }
  const body = asRecord(await response.json());
  if (!Array.isArray(body.data)) throw new Error('SPORTMONKS_INVALID_RESPONSE');
  return body;
}

async function upsertFixture(providerId: string, fixture: JsonRecord): Promise<'created' | 'updated' | 'skipped'> {
  const externalId = asText(fixture.id);
  const startsAt = safeDate(fixture.starting_at);
  const participants = asArray(fixture.participants);
  const home = participantByLocation(participants, 'home');
  const away = participantByLocation(participants, 'away');
  if (!externalId || !startsAt || !home || !away || !asText(home.id) || !asText(away.id)) return 'skipped';

  const league = asRecord(fixture.league);
  const competitionExternalId = asText(league.id);
  const state = fixture.state;
  const status = statusFromState(state);
  const scores = asArray(fixture.scores);
  const homeScore = scoreFor(scores, 'home');
  const awayScore = scoreFor(scores, 'away');
  const venue = asRecord(fixture.venue);
  const round = asRecord(fixture.round);
  const elapsed = asNumber(asRecord(fixture.periods).latest_minute ?? fixture.minute);
  const homeExternalId = asText(home.id);
  const awayExternalId = asText(away.id);

  return withDbTransaction(async (tx) => {
    const upsertTeam = async (team: JsonRecord) => {
      const id = stableProviderId('team_sm', providerId, asText(team.id));
      await tx.query(
        `INSERT INTO sports_teams (id,provider_id,external_id,name,short_name,country_name,logo_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (provider_id,external_id) DO UPDATE SET name=EXCLUDED.name,
          short_name=EXCLUDED.short_name,country_name=EXCLUDED.country_name,logo_url=EXCLUDED.logo_url,updated_at=NOW()`,
        [id,providerId,asText(team.id),asText(team.name,'Unknown team'),asText(team.short_code),
          asText(asRecord(team.country).name),asText(team.image_path)],
      );
      const result = await tx.query<{ id: string }>(
        'SELECT id FROM sports_teams WHERE provider_id=$1 AND external_id=$2',
        [providerId,asText(team.id)],
      );
      return result.rows[0].id;
    };
    const homeTeamId = await upsertTeam(home);
    const awayTeamId = await upsertTeam(away);
    let competitionId: string | null = null;
    if (competitionExternalId) {
      const id = stableProviderId('competition_sm', providerId, competitionExternalId);
      await tx.query(
        `INSERT INTO sports_competitions (id,provider_id,external_id,name,country_name,season_label,competition_type,logo_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (provider_id,external_id) DO UPDATE SET name=EXCLUDED.name,country_name=EXCLUDED.country_name,
          season_label=EXCLUDED.season_label,logo_url=EXCLUDED.logo_url,updated_at=NOW()`,
        [id,providerId,competitionExternalId,asText(league.name,'Unknown competition'),
          asText(asRecord(league.country).name),asText(asRecord(fixture.season).name),
          asText(league.type,'league'),asText(league.image_path)],
      );
      const competition = await tx.query<{ id: string }>(
        'SELECT id FROM sports_competitions WHERE provider_id=$1 AND external_id=$2',
        [providerId,competitionExternalId],
      );
      competitionId = competition.rows[0]?.id ?? null;
    }
    const id = stableProviderId('fixture_sm', providerId, externalId);
    const existing = await tx.query<{ id: string }>(
      'SELECT id FROM sports_fixtures WHERE provider_id=$1 AND external_id=$2',
      [providerId,externalId],
    );
    await tx.query(
      `INSERT INTO sports_fixtures
       (id,provider_id,external_id,competition_id,home_team_id,away_team_id,starts_at,status,home_score,away_score,
        elapsed_minute,round_label,venue_name,timezone_name,last_score_update_at,provider_payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW(),$15::jsonb)
       ON CONFLICT (provider_id,external_id) DO UPDATE SET competition_id=EXCLUDED.competition_id,
        home_team_id=EXCLUDED.home_team_id,away_team_id=EXCLUDED.away_team_id,starts_at=EXCLUDED.starts_at,
        status=EXCLUDED.status,home_score=EXCLUDED.home_score,away_score=EXCLUDED.away_score,
        elapsed_minute=EXCLUDED.elapsed_minute,round_label=EXCLUDED.round_label,venue_name=EXCLUDED.venue_name,
        timezone_name=EXCLUDED.timezone_name,last_score_update_at=NOW(),provider_payload=EXCLUDED.provider_payload,updated_at=NOW()`,
      [id,providerId,externalId,competitionId,homeTeamId,awayTeamId,startsAt,status,homeScore,awayScore,
        elapsed,asText(round.name),asText(venue.name),asText(fixture.timezone,'UTC'),JSON.stringify(fixture)],
    );
    for (const event of asArray(fixture.events)) {
      const eventId = asText(event.id);
      if (!eventId) continue;
      const eventParticipantId = asText(event.participant_id);
      const eventTeamId = eventParticipantId === homeExternalId ? homeTeamId
        : eventParticipantId === awayExternalId ? awayTeamId : null;
      await tx.query(
        `INSERT INTO sports_fixture_events
         (id,fixture_id,provider_id,external_id,event_type,elapsed_minute,team_id,player_name,detail,occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (provider_id,external_id) DO UPDATE SET event_type=EXCLUDED.event_type,
          elapsed_minute=EXCLUDED.elapsed_minute,player_name=EXCLUDED.player_name,detail=EXCLUDED.detail,
          occurred_at=EXCLUDED.occurred_at`,
        [stableProviderId('event_sm', providerId, eventId),id,providerId,eventId,mapEventType(event),
          asNumber(event.minute),eventTeamId,asText(asRecord(event.player).name),asText(event.info || event.description),
          safeDate(event.added_at)],
      );
    }
    return existing.rows[0] ? 'updated' : 'created';
  });
}

export async function syncSportmonksFixtures(options: SportmonksOptions): Promise<SportmonksSyncResult> {
  validateDateRange(options.startDate, options.endDate);
  if (!options.token.trim()) throw new Error('SPORTMONKS_CREDENTIAL_MISSING');
  const fetchImpl = options.fetchImpl ?? fetch;
  const result: SportmonksSyncResult = { pages: 0, recordsSeen: 0, recordsCreated: 0, recordsUpdated: 0, recordsSkipped: 0 };
  let page = 1;
  let hasMore = true;
  while (hasMore && page <= 20) {
    const url = new URL(`https://api.sportmonks.com/v3/football/fixtures/between/${options.startDate}/${options.endDate}`);
    url.searchParams.set('include', 'participants;league;season;state;scores;events.type;venue;round');
    url.searchParams.set('per_page', '50');
    url.searchParams.set('page', String(page));
    const body = await requestPage(url, options.token, fetchImpl);
    result.pages += 1;
    const fixtures = asArray(body.data);
    result.recordsSeen += fixtures.length;
    for (const fixture of fixtures) {
      const outcome = await upsertFixture(options.providerId, fixture);
      if (outcome === 'created') result.recordsCreated += 1;
      else if (outcome === 'updated') result.recordsUpdated += 1;
      else result.recordsSkipped += 1;
    }
    const pagination = asRecord(body.pagination);
    hasMore = pagination.has_more === true;
    page += 1;
  }
  if (hasMore) throw new Error('SPORTMONKS_SYNC_PAGE_LIMIT_REACHED');
  return result;
}

