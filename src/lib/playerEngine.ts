import Hls from 'hls.js';
import type { ExoPlayerMediaContract, PlaybackAuthorization, StreamType } from '../types/streamx';
import { detectPlayerPlaybackSupport } from '../utils/streamxLogic';

export interface QualityTrackOption {
  index: number;
  label: string;
}

export interface SubtitleTrackOption {
  index: number;
  label: string;
  lang?: string;
}

export interface AudioTrackOption {
  index: number;
  label: string;
  lang?: string;
}

export interface UnifiedPlayerMediaDescriptor {
  streamType: StreamType;
  streamUrl: string;
  playbackToken: string;
  resumePositionSeconds: number;
  isLive: boolean;
  exoPlayerMedia: ExoPlayerMediaContract;
}

/**
 * Normalizes a server `/api/v1/playback/authorize` payload into a cross-platform
 * media descriptor usable both by Web (`hls.js` / `dash.js` / native HLS) and
 * future Android / Android TV `androidx.media3.exoplayer.ExoPlayer` clients.
 */
export function buildUnifiedMediaDescriptor(
  authData: PlaybackAuthorization,
  targetId: string,
  isLive: boolean,
): UnifiedPlayerMediaDescriptor {
  const resumeSec = Math.max(0, Number(authData.resumePositionSeconds ?? 0));
  const exo: ExoPlayerMediaContract = authData.exoPlayerMedia ?? {
    mediaId: targetId,
    mimeType: authData.streamType === 'hls' ? 'application/x-mpegURL' : 'application/dash+xml',
    uri: authData.streamUrl,
    authHeader: `Bearer ${authData.playbackToken}`,
    startPositionMs: Math.round(resumeSec * 1000),
    isLive,
  };

  return {
    streamType: authData.streamType,
    streamUrl: authData.streamUrl,
    playbackToken: authData.playbackToken,
    resumePositionSeconds: resumeSec,
    isLive,
    exoPlayerMedia: exo,
  };
}

/**
 * Checks browser runtime MediaSource / native HLS capabilities before attaching
 * playback engines so unsupported browsers receive a clean actionable error.
 */
export function checkBrowserStreamCapability(
  streamType: StreamType,
  videoEl: HTMLVideoElement | null,
): { supported: boolean; reason?: string } {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'SSR_UNSUPPORTED' };
  }
  const hasMse =
    typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function';
  const nativeHls = Boolean(videoEl?.canPlayType('application/vnd.apple.mpegurl'));

  return detectPlayerPlaybackSupport(
    {
      hlsJsSupported: Hls.isSupported(),
      nativeHlsSupported: nativeHls,
      mediaSourceSupported: hasMse,
    },
    streamType,
  );
}
