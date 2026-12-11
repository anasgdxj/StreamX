import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAuthorizeDevice,
  computeRetryBackoffMs,
  computeWatchProgress,
  detectPlayerPlaybackSupport,
  filterChannels,
  filterTitles,
  formatDuration,
  getAdjacentChannel,
  getLocalizedField,
  getNextEpisode,
  getSimilarTitles,
  hashActivationCode,
  isSubscriptionActive,
  normalizeActivationCode,
} from './streamxLogic';
import type { Channel, Title } from '../types/streamx';

test('normalizeActivationCode strips spaces and dashes and uppercases', () => {
  assert.equal(normalizeActivationCode(' sx-2026 tr 9f4a '), 'SX2026TR9F4A');
});

test('hashActivationCode produces deterministic 64-char sha256 hex regardless of formatting', async () => {
  const h1 = await hashActivationCode('SX-2026-GOLD');
  const h2 = await hashActivationCode('sx 2026 gold');
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});

test('isSubscriptionActive checks both active status and future expiration', () => {
  const now = 1_700_000_000_000;
  assert.equal(isSubscriptionActive('active', now + 60_000, now), true);
  assert.equal(isSubscriptionActive('active', now - 1000, now), false);
  assert.equal(isSubscriptionActive('none', now + 60_000, now), false);
  assert.equal(isSubscriptionActive('expired', now + 60_000, now), false);
});

test('canAuthorizeDevice enforces maxDevices slot limit while allowing existing devices', () => {
  assert.equal(canAuthorizeDevice(['dev1', 'dev2'], 'dev1', 2), true);
  assert.equal(canAuthorizeDevice(['dev1', 'dev2'], 'dev3', 2), false);
  assert.equal(canAuthorizeDevice(['dev1', 'dev2'], 'dev3', 3), true);
});

test('computeWatchProgress marks >= 92% as completed and clamps progress', () => {
  const mid = computeWatchProgress(150, 300);
  assert.equal(mid.percent, 50);
  assert.equal(mid.completed, false);

  const end = computeWatchProgress(295, 300);
  assert.equal(end.completed, true);

  const over = computeWatchProgress(450, 300);
  assert.equal(over.progressSeconds, 300);
  assert.equal(over.percent, 100);
});

test('filterChannels filters by country, category, search, and sorts by channelNumber', () => {
  const channels: Channel[] = [
    {
      id: 'ch2',
      slug: 'ch2',
      nameAr: 'الوثائقية',
      nameEn: 'Doc World',
      nameTr: 'Belgesel',
      countryId: 'tr',
      categoryId: 'doc',
      streamType: 'hls',
      channelNumber: 20,
      isFreePreview: true,
      licenseHolder: 'Open',
      isActive: true,
    },
    {
      id: 'ch1',
      slug: 'ch1',
      nameAr: 'أخبار الشرق',
      nameEn: 'East News',
      nameTr: 'Doğu Haber',
      countryId: 'sa',
      categoryId: 'news',
      streamType: 'dash',
      channelNumber: 5,
      isFreePreview: false,
      licenseHolder: 'Open',
      isActive: true,
    },
  ];
  assert.deepEqual(filterChannels(channels, {}).map((c) => c.id), ['ch1', 'ch2']);
  assert.deepEqual(filterChannels(channels, { countryId: 'tr' }).map((c) => c.id), ['ch2']);
  assert.deepEqual(filterChannels(channels, { search: 'haber' }).map((c) => c.id), ['ch1']);
});

test('filterTitles filters movies vs series, year, originalLang, sortBy, and favorites', () => {
  const titles: Title[] = [
    {
      id: 'm1',
      slug: 'm1',
      kind: 'movie',
      titleAr: 'سراب',
      titleEn: 'Mirage',
      titleTr: 'Serap',
      releaseYear: 2025,
      durationMinutes: 112,
      originalLang: 'ar',
      ratingScore: 8.5,
      watchCount: 15,
      countryId: 'sa',
      categoryIds: ['drama'],
      cast: ['Tariq'],
      streamType: 'hls',
      isFeatured: true,
      isFreePreview: true,
      licenseHolder: 'Blender CC',
      isActive: true,
      createdAt: 100,
    },
    {
      id: 's1',
      slug: 's1',
      kind: 'series',
      titleAr: 'أفق البوسفور',
      titleEn: 'Bosphorus Horizon',
      titleTr: 'Boğaz Ufku',
      releaseYear: 2026,
      durationMinutes: 48,
      originalLang: 'tr',
      ratingScore: 9.2,
      watchCount: 90,
      countryId: 'tr',
      categoryIds: ['thriller', 'drama'],
      cast: ['Kerem'],
      streamType: 'dash',
      isFeatured: true,
      isFreePreview: false,
      seasonCount: 2,
      licenseHolder: 'Open Studio',
      isActive: true,
      createdAt: 200,
    },
  ];
  assert.deepEqual(filterTitles(titles, { kind: 'series' }).map((t) => t.id), ['s1']);
  assert.deepEqual(filterTitles(titles, { onlyFavorites: true, favoriteIds: new Set(['m1']) }).map((t) => t.id), ['m1']);
  assert.deepEqual(filterTitles(titles, { year: 2025 }).map((t) => t.id), ['m1']);
  assert.deepEqual(filterTitles(titles, { originalLang: 'tr' }).map((t) => t.id), ['s1']);
  assert.deepEqual(filterTitles(titles, { search: 'kerem' }).map((t) => t.id), ['s1']);
  assert.deepEqual(filterTitles(titles, { sortBy: 'newest' }).map((t) => t.id), ['s1', 'm1']);
  assert.deepEqual(filterTitles(titles, { sortBy: 'popular' }).map((t) => t.id), ['s1', 'm1']);
});

test('getSimilarTitles, getNextEpisode, and getAdjacentChannel compute correct navigation targets', () => {
  const catalog: Title[] = [
    {
      id: 'target',
      slug: 'target',
      kind: 'movie',
      titleAr: 'Target',
      titleEn: 'Target',
      titleTr: 'Target',
      releaseYear: 2026,
      durationMinutes: 100,
      countryId: 'tr',
      categoryIds: ['drama', 'thriller'],
      streamType: 'hls',
      isFeatured: true,
      isFreePreview: false,
      licenseHolder: 'Open',
      isActive: true,
    },
    {
      id: 'sim_high',
      slug: 'sim_high',
      kind: 'movie',
      titleAr: 'High',
      titleEn: 'High',
      titleTr: 'High',
      releaseYear: 2025,
      durationMinutes: 95,
      countryId: 'tr',
      categoryIds: ['drama', 'thriller'],
      streamType: 'hls',
      isFeatured: false,
      isFreePreview: false,
      licenseHolder: 'Open',
      isActive: true,
    },
    {
      id: 'sim_low',
      slug: 'sim_low',
      kind: 'series',
      titleAr: 'Low',
      titleEn: 'Low',
      titleTr: 'Low',
      releaseYear: 2024,
      durationMinutes: 45,
      countryId: 'sa',
      categoryIds: ['comedy'],
      streamType: 'dash',
      isFeatured: false,
      isFreePreview: false,
      licenseHolder: 'Open',
      isActive: true,
    },
  ];
  const sim = getSimilarTitles(catalog[0], catalog, 2);
  assert.deepEqual(sim.map((s) => s.id), ['sim_high', 'sim_low']);

  const episodes = [
    { id: 'e2', seasonNumber: 1, episodeNumber: 2 },
    { id: 'e1', seasonNumber: 1, episodeNumber: 1 },
    { id: 'e3', seasonNumber: 2, episodeNumber: 1 },
  ];
  assert.equal(getNextEpisode(episodes, 'e1')?.id, 'e2');
  assert.equal(getNextEpisode(episodes, 'e2')?.id, 'e3');
  assert.equal(getNextEpisode(episodes, 'e3'), null);

  const channels: Channel[] = [
    { id: 'c2', slug: 'c2', nameAr: '2', nameEn: '2', nameTr: '2', countryId: 'tr', categoryId: 'news', streamType: 'hls', channelNumber: 2, isFreePreview: true, licenseHolder: 'Open', isActive: true },
    { id: 'c1', slug: 'c1', nameAr: '1', nameEn: '1', nameTr: '1', countryId: 'tr', categoryId: 'news', streamType: 'hls', channelNumber: 1, isFreePreview: true, licenseHolder: 'Open', isActive: true },
  ];
  assert.equal(getAdjacentChannel(channels, 'c1', 'next')?.id, 'c2');
  assert.equal(getAdjacentChannel(channels, 'c1', 'prev')?.id, 'c2');
});

test('detectPlayerPlaybackSupport & computeRetryBackoffMs handle codecs and retry caps', () => {
  assert.deepEqual(
    detectPlayerPlaybackSupport({ hlsJsSupported: true, nativeHlsSupported: false, mediaSourceSupported: true }, 'hls'),
    { supported: true, engine: 'hls_js' },
  );
  assert.deepEqual(
    detectPlayerPlaybackSupport({ hlsJsSupported: false, nativeHlsSupported: true, mediaSourceSupported: false }, 'hls'),
    { supported: true, engine: 'native_hls' },
  );
  assert.equal(
    detectPlayerPlaybackSupport({ hlsJsSupported: false, nativeHlsSupported: false, mediaSourceSupported: false }, 'dash').supported,
    false,
  );
  assert.equal(computeRetryBackoffMs(1, 3), 1000);
  assert.equal(computeRetryBackoffMs(2, 3), 2000);
  assert.equal(computeRetryBackoffMs(3, 3), 4000);
  assert.equal(computeRetryBackoffMs(4, 3), null);
});

test('localization helpers format text and duration per language', () => {
  assert.equal(getLocalizedField({ nameAr: 'سينما', nameEn: 'Cinema', nameTr: 'Sinema' }, 'name', 'tr'), 'Sinema');
  assert.equal(formatDuration(95, 'en'), '1h 35m');
  assert.equal(formatDuration(45, 'tr'), '45 dk');
});

