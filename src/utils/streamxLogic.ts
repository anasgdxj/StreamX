import type { Channel, LanguageCode, SubscriptionStatus, Title } from '../types/streamx';

export function normalizeActivationCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function hashActivationCode(raw: string): Promise<string> {
  const normalized = normalizeActivationCode(raw);
  if (!normalized) {
    throw new Error('Activation code cannot be empty.');
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isSubscriptionActive(
  status: SubscriptionStatus | undefined,
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (status !== 'active') return false;
  if (typeof expiresAtMs !== 'number' || !Number.isFinite(expiresAtMs)) return false;
  return expiresAtMs > nowMs;
}

export function canAuthorizeDevice(
  existingDeviceIds: string[],
  currentDeviceId: string,
  maxDevices: number,
): boolean {
  if (!currentDeviceId) return false;
  if (existingDeviceIds.includes(currentDeviceId)) return true;
  return existingDeviceIds.length < Math.max(1, maxDevices);
}

export function getLocalizedField(
  item: Record<string, unknown>,
  baseField: string,
  lang: LanguageCode,
): string {
  const suffix = lang === 'ar' ? 'Ar' : lang === 'tr' ? 'Tr' : 'En';
  const primary = item[`${baseField}${suffix}`];
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  const fallbackEn = item[`${baseField}En`];
  if (typeof fallbackEn === 'string' && fallbackEn.trim().length > 0) return fallbackEn;
  const fallbackAr = item[`${baseField}Ar`];
  if (typeof fallbackAr === 'string') return fallbackAr;
  return '';
}

export function filterChannels(
  channels: Channel[],
  options: {
    search?: string;
    countryId?: string;
    categoryId?: string;
    onlyFavorites?: boolean;
    favoriteIds?: Set<string>;
  },
): Channel[] {
  const q = (options.search ?? '').trim().toLowerCase();
  return channels
    .filter((ch) => ch.isActive)
    .filter((ch) => (!options.countryId || options.countryId === 'all' ? true : ch.countryId === options.countryId))
    .filter((ch) => (!options.categoryId || options.categoryId === 'all' ? true : ch.categoryId === options.categoryId))
    .filter((ch) => (options.onlyFavorites && options.favoriteIds ? options.favoriteIds.has(ch.id) : true))
    .filter((ch) => {
      if (!q) return true;
      return (
        ch.nameAr.toLowerCase().includes(q) ||
        ch.nameEn.toLowerCase().includes(q) ||
        ch.nameTr.toLowerCase().includes(q) ||
        (ch.descriptionAr ?? '').toLowerCase().includes(q) ||
        (ch.descriptionEn ?? '').toLowerCase().includes(q) ||
        (ch.descriptionTr ?? '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => a.channelNumber - b.channelNumber);
}

export function filterTitles(
  titles: Title[],
  options: {
    kind?: 'all' | 'movie' | 'series';
    search?: string;
    countryId?: string;
    categoryId?: string;
    year?: number | 'all';
    originalLang?: LanguageCode | 'all';
    sortBy?: 'featured' | 'newest' | 'popular';
    onlyFavorites?: boolean;
    favoriteIds?: Set<string>;
  },
): Title[] {
  const q = (options.search ?? '').trim().toLowerCase();
  const filtered = titles
    .filter((t) => t.isActive)
    .filter((t) => (!options.kind || options.kind === 'all' ? true : t.kind === options.kind))
    .filter((t) => (!options.countryId || options.countryId === 'all' ? true : t.countryId === options.countryId))
    .filter((t) =>
      !options.categoryId || options.categoryId === 'all'
        ? true
        : (t.categoryIds ?? []).includes(options.categoryId),
    )
    .filter((t) => (!options.year || options.year === 'all' ? true : t.releaseYear === options.year))
    .filter((t) =>
      !options.originalLang || options.originalLang === 'all'
        ? true
        : (t.originalLang ?? 'ar') === options.originalLang,
    )
    .filter((t) => (options.onlyFavorites && options.favoriteIds ? options.favoriteIds.has(t.id) : true))
    .filter((t) => {
      if (!q) return true;
      return (
        t.titleAr.toLowerCase().includes(q) ||
        t.titleEn.toLowerCase().includes(q) ||
        t.titleTr.toLowerCase().includes(q) ||
        (t.synopsisAr ?? '').toLowerCase().includes(q) ||
        (t.synopsisEn ?? '').toLowerCase().includes(q) ||
        (t.synopsisTr ?? '').toLowerCase().includes(q) ||
        (t.cast ?? []).some((actor) => actor.toLowerCase().includes(q))
      );
    });

  if (options.sortBy === 'newest') {
    return [...filtered].sort(
      (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.releaseYear - a.releaseYear,
    );
  }
  if (options.sortBy === 'popular') {
    return [...filtered].sort(
      (a, b) =>
        (b.watchCount ?? 0) - (a.watchCount ?? 0) ||
        (b.ratingScore ?? 0) - (a.ratingScore ?? 0) ||
        b.releaseYear - a.releaseYear,
    );
  }
  return filtered;
}

export function getSimilarTitles(target: Title, allTitles: Title[], maxItems = 4): Title[] {
  const targetGenres = new Set(target.categoryIds ?? []);
  return allTitles
    .filter((t) => t.isActive && t.id !== target.id)
    .map((candidate) => {
      let score = 0;
      if (candidate.kind === target.kind) score += 2;
      if (candidate.countryId === target.countryId) score += 1;
      for (const g of candidate.categoryIds ?? []) {
        if (targetGenres.has(g)) score += 3;
      }
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score || b.candidate.releaseYear - a.candidate.releaseYear)
    .slice(0, maxItems)
    .map((entry) => entry.candidate);
}

export function getNextEpisode<T extends { id: string; seasonNumber: number; episodeNumber: number }>(
  episodes: T[],
  currentEpisodeId: string | null | undefined,
): T | null {
  if (episodes.length === 0) return null;
  const sorted = [...episodes].sort(
    (a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber,
  );
  if (!currentEpisodeId) return sorted[0] ?? null;
  const idx = sorted.findIndex((e) => e.id === currentEpisodeId);
  if (idx < 0 || idx + 1 >= sorted.length) return null;
  return sorted[idx + 1] ?? null;
}

export function getAdjacentChannel(
  channels: Channel[],
  currentChannelId: string,
  direction: 'next' | 'prev',
): Channel | null {
  const activeSorted = channels
    .filter((c) => c.isActive)
    .sort((a, b) => a.channelNumber - b.channelNumber);
  if (activeSorted.length === 0) return null;
  const idx = activeSorted.findIndex((c) => c.id === currentChannelId);
  if (idx < 0) return activeSorted[0] ?? null;
  const nextIdx =
    direction === 'next'
      ? (idx + 1) % activeSorted.length
      : (idx - 1 + activeSorted.length) % activeSorted.length;
  return activeSorted[nextIdx] ?? null;
}

export function detectPlayerPlaybackSupport(
  capabilities: {
    hlsJsSupported: boolean;
    nativeHlsSupported: boolean;
    mediaSourceSupported: boolean;
  },
  streamType: 'hls' | 'dash',
): { supported: boolean; engine: 'hls_js' | 'native_hls' | 'dash_js' | 'unsupported'; reason?: string } {
  if (streamType === 'hls') {
    if (capabilities.hlsJsSupported) return { supported: true, engine: 'hls_js' };
    if (capabilities.nativeHlsSupported) return { supported: true, engine: 'native_hls' };
    return { supported: false, engine: 'unsupported', reason: 'HLS_UNSUPPORTED_IN_BROWSER' };
  }
  if (capabilities.mediaSourceSupported) {
    return { supported: true, engine: 'dash_js' };
  }
  return { supported: false, engine: 'unsupported', reason: 'DASH_MSE_UNSUPPORTED_IN_BROWSER' };
}

export function computeRetryBackoffMs(attempt: number, maxAttempts = 3): number | null {
  if (attempt < 1 || attempt > maxAttempts) return null;
  return Math.min(8000, 1000 * Math.pow(2, attempt - 1));
}

export function computeWatchProgress(
  progressSeconds: number,
  durationSeconds: number,
): { progressSeconds: number; durationSeconds: number; completed: boolean; percent: number } {
  const safeDuration = Math.max(0, Math.floor(durationSeconds));
  const safeProgress = Math.max(0, Math.floor(progressSeconds));
  if (safeDuration <= 0) {
    return { progressSeconds: safeProgress, durationSeconds: 0, completed: false, percent: 0 };
  }
  const clamped = Math.min(safeProgress, safeDuration);
  const ratio = clamped / safeDuration;
  return {
    progressSeconds: clamped,
    durationSeconds: safeDuration,
    completed: ratio >= 0.92,
    percent: Math.round(ratio * 100),
  };
}

export function formatDuration(minutes: number, lang: LanguageCode): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (lang === 'ar') {
    return hrs > 0 ? `${hrs} س ${mins} د` : `${mins} دقيقة`;
  }
  if (lang === 'tr') {
    return hrs > 0 ? `${hrs} sa ${mins} dk` : `${mins} dk`;
  }
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export function detectBrowserDeviceInfo(): {
  deviceId: string;
  deviceName: string;
  platform: 'web';
} {
  if (typeof window === 'undefined') {
    return { deviceId: 'web_server', deviceName: 'Web Browser', platform: 'web' };
  }
  const storageKey = 'streamx_device_id';
  let deviceId = '';
  try {
    deviceId = window.localStorage.getItem(storageKey) || '';
    if (!deviceId || !/^[a-zA-Z0-9_-]{6,64}$/.test(deviceId)) {
      const rand = Math.random().toString(36).slice(2, 10);
      deviceId = `web_${Date.now().toString(36)}_${rand}`;
      window.localStorage.setItem(storageKey, deviceId);
    }
  } catch {
    deviceId = 'web_ephemeral_browser';
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/')) browser = 'Safari';

  let os = 'Web';
  if (ua.includes('Android')) os = 'Android Web';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS Safari';
  else if (ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Linux')) os = 'Linux';

  return {
    deviceId,
    deviceName: `${browser} on ${os}`,
    platform: 'web',
  };
}
