import crypto from 'node:crypto';
import type { StreamType } from '../types/streamx.ts';

interface ServerStreamEntry {
  targetType: 'channel' | 'movie' | 'episode';
  targetId: string;
  streamType: StreamType;
  streamUrl: string;
  isFreePreview: boolean;
  licenseHolder: string;
}

// Server-only licensed open-reference HLS & MPEG-DASH streams.
// Never exposed directly in public catalog endpoints unless authorized.
const LICENSED_OPEN_STREAMS: Record<string, ServerStreamEntry> = {
  'channel:ch_streamx_news_intl': {
    targetType: 'channel',
    targetId: 'ch_streamx_news_intl',
    streamType: 'hls',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    isFreePreview: true,
    licenseHolder: 'Mux / Blender CC-BY 3.0 Open Reference Stream',
  },
  'channel:ch_bosphorus_doc': {
    targetType: 'channel',
    targetId: 'ch_bosphorus_doc',
    streamType: 'dash',
    streamUrl: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd',
    isFreePreview: false,
    licenseHolder: 'DASH-IF Official Open Reference Feed',
  },
  'channel:ch_arabia_cinema': {
    targetType: 'channel',
    targetId: 'ch_arabia_cinema',
    streamType: 'hls',
    streamUrl: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    isFreePreview: false,
    licenseHolder: 'Blender Foundation Sintel CC-BY 3.0',
  },
  'channel:ch_levant_heritage': {
    targetType: 'channel',
    targetId: 'ch_levant_heritage',
    streamType: 'hls',
    streamUrl: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    isFreePreview: true,
    licenseHolder: 'Apple Developer Reference HLS Feed',
  },
  'channel:ch_gulf_sports_analysis': {
    targetType: 'channel',
    targetId: 'ch_gulf_sports_analysis',
    streamType: 'dash',
    streamUrl: 'https://bitmovin-a.akamaihd.net/content/MI201109210084_1/mpds/f08e80da-bf1d-4e3d-8899-f0f6155f6efa.mpd',
    isFreePreview: false,
    licenseHolder: 'Bitmovin Open Reference DASH Stream',
  },
  'channel:ch_cairo_classic': {
    targetType: 'channel',
    targetId: 'ch_cairo_classic',
    streamType: 'hls',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    isFreePreview: false,
    licenseHolder: 'Mux Open Reference HLS Feed',
  },
  'movie:title_desert_lantern': {
    targetType: 'movie',
    targetId: 'title_desert_lantern',
    streamType: 'hls',
    streamUrl: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    isFreePreview: false,
    licenseHolder: 'Blender Foundation Sintel CC-BY 3.0',
  },
  'movie:title_mediterranean_noir': {
    targetType: 'movie',
    targetId: 'title_mediterranean_noir',
    streamType: 'dash',
    streamUrl: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd',
    isFreePreview: false,
    licenseHolder: 'DASH-IF Open Reference Film',
  },
  'movie:title_big_buck_family': {
    targetType: 'movie',
    targetId: 'title_big_buck_family',
    streamType: 'hls',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    isFreePreview: true,
    licenseHolder: 'Blender Foundation CC-BY 3.0',
  },
  'episode:ep_bh_s1e1': {
    targetType: 'episode',
    targetId: 'ep_bh_s1e1',
    streamType: 'hls',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    isFreePreview: true,
    licenseHolder: 'StreamX Original Demo (CC)',
  },
  'episode:ep_bh_s1e2': {
    targetType: 'episode',
    targetId: 'ep_bh_s1e2',
    streamType: 'hls',
    streamUrl: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    isFreePreview: false,
    licenseHolder: 'StreamX Original Demo (CC)',
  },
  'episode:ep_lc_s1e1': {
    targetType: 'episode',
    targetId: 'ep_lc_s1e1',
    streamType: 'hls',
    streamUrl: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    isFreePreview: true,
    licenseHolder: 'Apple Developer Reference HLS Feed',
  },
  'episode:ep_sa_s1e1': {
    targetType: 'episode',
    targetId: 'ep_sa_s1e1',
    streamType: 'dash',
    streamUrl: 'https://bitmovin-a.akamaihd.net/content/MI201109210084_1/mpds/f08e80da-bf1d-4e3d-8899-f0f6155f6efa.mpd',
    isFreePreview: false,
    licenseHolder: 'Bitmovin Open Reference Stream',
  },
};

const fallbackSigningSecret = crypto.randomBytes(32).toString('hex');
const MAX_PLAYBACK_TTL_MS = 2 * 60 * 60 * 1000;
const TARGET_TYPES = new Set(['channel', 'movie', 'episode']);
const TARGET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function getSigningSecret(): string {
  const configured = process.env.PLAYBACK_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 32) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('PLAYBACK_SIGNING_SECRET_NOT_CONFIGURED');
  }
  return fallbackSigningSecret;
}

export function getServerStreamFallback(
  targetType: 'channel' | 'movie' | 'episode',
  targetId: string,
): ServerStreamEntry | null {
  return LICENSED_OPEN_STREAMS[`${targetType}:${targetId}`] ?? null;
}

export function signPlaybackSession(payload: {
  uid: string;
  targetType: string;
  targetId: string;
  deviceId: string;
  expiresAt: number;
  sessionId: string;
}): string {
  const now = Date.now();
  if (
    !payload.uid || payload.uid.length > 256 ||
    !TARGET_TYPES.has(payload.targetType) ||
    !TARGET_ID_PATTERN.test(payload.targetId) ||
    !payload.deviceId || payload.deviceId.length > 128 ||
    !/^[a-f0-9-]{36}$/i.test(payload.sessionId) ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.expiresAt <= now ||
    payload.expiresAt > now + MAX_PLAYBACK_TTL_MS
  ) {
    throw new Error('INVALID_PLAYBACK_SESSION_CLAIMS');
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPlaybackToken(token: string): {
  uid: string;
  targetType: 'channel' | 'movie' | 'episode';
  targetId: string;
  deviceId: string;
  expiresAt: number;
  sessionId: string;
} | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      uid?: string;
      targetType?: 'channel' | 'movie' | 'episode';
      targetId?: string;
      deviceId?: string;
      expiresAt?: number;
      sessionId?: string;
    };
    if (
      typeof parsed.uid !== 'string' ||
      parsed.uid.length === 0 ||
      parsed.uid.length > 256 ||
      typeof parsed.targetType !== 'string' ||
      !TARGET_TYPES.has(parsed.targetType) ||
      typeof parsed.targetId !== 'string' ||
      !TARGET_ID_PATTERN.test(parsed.targetId) ||
      typeof parsed.deviceId !== 'string' ||
      parsed.deviceId.length === 0 ||
      parsed.deviceId.length > 128 ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isSafeInteger(parsed.expiresAt) ||
      typeof parsed.sessionId !== 'string' ||
      !/^[a-f0-9-]{36}$/i.test(parsed.sessionId) ||
      parsed.expiresAt <= Date.now() ||
      parsed.expiresAt > Date.now() + MAX_PLAYBACK_TTL_MS
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      targetType: parsed.targetType,
      targetId: parsed.targetId,
      deviceId: parsed.deviceId || 'web',
      expiresAt: parsed.expiresAt,
      sessionId: parsed.sessionId,
    };
  } catch {
    return null;
  }
}
