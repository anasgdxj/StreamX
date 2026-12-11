import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import * as dashjs from 'dashjs';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, apiUrl } from '../lib/apiClient';
import {
  buildUnifiedMediaDescriptor,
  checkBrowserStreamCapability,
  type AudioTrackOption,
  type QualityTrackOption,
  type SubtitleTrackOption,
} from '../lib/playerEngine';
import type { Channel, Episode, PlaybackAuthorization, Title } from '../types/streamx';
import {
  computeRetryBackoffMs,
  computeWatchProgress,
  formatDuration,
  getAdjacentChannel,
  getLocalizedField,
  getNextEpisode,
} from '../utils/streamxLogic';

export type PlayableSelection =
  | { type: 'channel'; channel: Channel }
  | { type: 'title'; title: Title; initialEpisodeId?: string };

interface VideoPlayerModalProps {
  selection: PlayableSelection;
  onClose: () => void;
  onGoPlans: () => void;
  onSwitchChannel?: (ch: Channel) => void;
}

const MAX_AUTO_RETRIES = 3;
const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VideoPlayerModal({
  selection,
  onClose,
  onGoPlans,
  onSwitchChannel,
}: VideoPlayerModalProps) {
  const {
    lang,
    t,
    user,
    catalog,
    currentDeviceId,
    watchHistory,
    recordWatchProgress,
    saveLastChannel,
    signIn,
  } = useApp();

  const playerShellRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<dashjs.MediaPlayerClass | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const resumeAppliedRef = useRef<boolean>(false);

  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(null);
  const [loading, setLoading] = useState(true);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [authData, setAuthData] = useState<PlaybackAuthorization | null>(null);

  const [qualities, setQualities] = useState<QualityTrackOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);
  const [subtitles, setSubtitles] = useState<SubtitleTrackOption[]>([]);
  const [selectedSubtitle, setSelectedSubtitle] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<AudioTrackOption[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [retryCount, setRetryCount] = useState(0);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [resumedBannerSeconds, setResumedBannerSeconds] = useState<number>(0);
  const [attachRevision, setAttachRevision] = useState(0);

  const itemTitle =
    selection.type === 'channel'
      ? getLocalizedField(selection.channel as unknown as Record<string, unknown>, 'name', lang)
      : getLocalizedField(selection.title as unknown as Record<string, unknown>, 'title', lang);

  const itemSubtitle =
    selection.type === 'channel'
      ? getLocalizedField(selection.channel as unknown as Record<string, unknown>, 'description', lang)
      : getLocalizedField(selection.title as unknown as Record<string, unknown>, 'synopsis', lang);

  const licenseHolder =
    selection.type === 'channel' ? selection.channel.licenseHolder : selection.title.licenseHolder;

  const targetId =
    selection.type === 'channel'
      ? selection.channel.id
      : selection.title.kind === 'movie'
        ? selection.title.id
        : selectedEpisode?.id ?? selection.title.id;

  const isLiveChannel = selection.type === 'channel';

  const nextEpisode = useMemo(() => {
    if (selection.type !== 'title' || selection.title.kind !== 'series') return null;
    return getNextEpisode(episodes, selectedEpisode?.id);
  }, [episodes, selectedEpisode, selection]);

  const prevChannel = useMemo(() => {
    if (selection.type !== 'channel') return null;
    return getAdjacentChannel(catalog.channels, selection.channel.id, 'prev');
  }, [catalog.channels, selection]);

  const nextChannel = useMemo(() => {
    if (selection.type !== 'channel') return null;
    return getAdjacentChannel(catalog.channels, selection.channel.id, 'next');
  }, [catalog.channels, selection]);

  // Track last watched channel whenever a channel opens
  useEffect(() => {
    if (selection.type === 'channel') {
      void saveLastChannel(selection.channel.id);
    }
  }, [selection, saveLastChannel]);

  // Load episodes from PostgreSQL REST API when selection is a series
  useEffect(() => {
    let active = true;
    if (selection.type === 'title' && selection.title.kind === 'series') {
      void apiFetch(`/api/v1/titles/${encodeURIComponent(selection.title.id)}/episodes`)
        .then(async (res) => {
          if (!res.ok) return [];
          const payload = (await res.json()) as { episodes?: Episode[] };
          return Array.isArray(payload.episodes) ? payload.episodes : [];
        })
        .then((list) => {
          if (!active) return;
          setEpisodes(list);
          const initial =
            (selection.initialEpisodeId
              ? list.find((e) => e.id === selection.initialEpisodeId)
              : list[0]) ?? null;
          setSelectedEpisode(initial);
        })
        .catch(() => {
          if (active) {
            setEpisodes([]);
            setSelectedEpisode(null);
          }
        });
    } else {
      setEpisodes([]);
      setSelectedEpisode(null);
    }
    return () => {
      active = false;
    };
  }, [selection]);

  // Authorize playback with server
  useEffect(() => {
    if (selection.type === 'title' && selection.title.kind === 'series' && !selectedEpisode) {
      return;
    }

    let cancelled = false;
    const targetType =
      selection.type === 'channel'
        ? 'channel'
        : selection.title.kind === 'movie'
          ? 'movie'
          : 'episode';
    const resolvedTargetId =
      selection.type === 'channel'
        ? selection.channel.id
        : selection.title.kind === 'movie'
          ? selection.title.id
          : selectedEpisode!.id;

    const isItemFreePreview =
      selection.type === 'channel'
        ? selection.channel.isFreePreview
        : selection.title.kind === 'movie'
          ? selection.title.isFreePreview
          : Boolean(selectedEpisode?.isFreePreview);

    if (!isItemFreePreview && !user) {
      setLoading(false);
      setGateReason('AUTH_REQUIRED');
      setAuthData(null);
      return;
    }

    setLoading(true);
    setGateReason(null);
    setAuthData(null);
    setStreamError(null);
    setRetryCount(0);
    resumeAppliedRef.current = false;

    void apiFetch('/api/v1/playback/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType,
        targetId: resolvedTargetId,
        deviceId: currentDeviceId,
      }),
    })
      .then(async (res) => {
        if (cancelled) return;
        const body = (await res.json()) as PlaybackAuthorization & { error?: string };
        if (!res.ok) {
          setGateReason(body.error || 'SUBSCRIPTION_REQUIRED');
          setLoading(false);
          return;
        }
        setAuthData(body);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setGateReason('PLAYBACK_AUTHORIZATION_FAILED');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selection, selectedEpisode, currentDeviceId, user]);

  // Online / Offline connectivity listener for stream resilience
  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      setStreamError(null);
      setRetryCount(0);
      setAttachRevision((r) => r + 1);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Fullscreen change listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const descriptor = useMemo(() => {
    if (!authData?.authorized) return null;
    return buildUnifiedMediaDescriptor(authData, targetId, isLiveChannel);
  }, [authData, targetId, isLiveChannel]);

  const localFallbackResume = useMemo(() => {
    if (selection.type === 'channel') return 0;
    const itemId = selection.title.id;
    const match = watchHistory.find(
      (w) =>
        w.itemId === itemId &&
        (!selectedEpisode || !w.episodeId || w.episodeId === selectedEpisode.id),
    );
    return match && !match.completed ? match.progressSeconds : 0;
  }, [selectedEpisode, selection, watchHistory]);

  const effectiveResumeSeconds = useMemo(() => {
    const serverResume = descriptor?.resumePositionSeconds ?? 0;
    return Math.max(serverResume, localFallbackResume);
  }, [descriptor?.resumePositionSeconds, localFallbackResume]);

  const scheduleAutoRetry = useCallback(() => {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setRetryCount((prev) => {
      const next = prev + 1;
      const delayMs = computeRetryBackoffMs(next, MAX_AUTO_RETRIES);
      if (delayMs === null) {
        setStreamError('STREAM_RETRIES_EXHAUSTED');
        return prev;
      }
      retryTimerRef.current = window.setTimeout(() => {
        setAttachRevision((r) => r + 1);
      }, delayMs);
      return next;
    });
  }, []);

  const handleManualRetry = () => {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setRetryCount(0);
    setStreamError(null);
    setAttachRevision((r) => r + 1);
  };

  // Attach HLS.js or DASH.js player
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !descriptor) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      dashRef.current.reset();
      dashRef.current = null;
    }

    setQualities([]);
    setSelectedQuality(-1);
    setSubtitles([]);
    setSelectedSubtitle(-1);
    setAudioTracks([]);
    setSelectedAudioTrack(0);

    const capability = checkBrowserStreamCapability(descriptor.streamType, videoEl);
    if (!capability.supported) {
      setStreamError(capability.reason || 'FORMAT_UNSUPPORTED');
      return;
    }

    const applyResumePoint = () => {
      if (resumeAppliedRef.current || isLiveChannel || effectiveResumeSeconds <= 2) return;
      if (Number.isFinite(videoEl.duration) && effectiveResumeSeconds < videoEl.duration - 2) {
        videoEl.currentTime = effectiveResumeSeconds;
        resumeAppliedRef.current = true;
        setResumedBannerSeconds(effectiveResumeSeconds);
      } else if (!Number.isFinite(videoEl.duration) || videoEl.duration === 0) {
        videoEl.currentTime = effectiveResumeSeconds;
        resumeAppliedRef.current = true;
        setResumedBannerSeconds(effectiveResumeSeconds);
      }
    };

    if (descriptor.streamType === 'hls') {
      if (Hls.isSupported()) {
        const playbackAuthorization = `Bearer ${descriptor.playbackToken}`;
        const apiOrigin = new URL(apiUrl('/api/v1/health'), window.location.href).origin;
        const isApiGatewayRequest = (rawUrl: string): boolean => {
          try {
            return new URL(rawUrl, window.location.href).origin === apiOrigin;
          } catch {
            return false;
          }
        };

        const hls = new Hls({
          enableWorker: true,
          // The gateway must rewrite every playlist resource to its own API origin.
          // Never forward a bearer credential to an external media/CDN origin.
          xhrSetup: (xhr, url) => {
            if (isApiGatewayRequest(url)) {
              // setRequestHeader requires an opened XHR; hls.js will reuse it
              // and therefore will not call open() a second time.
              if (xhr.readyState === 0) xhr.open('GET', url, true);
              xhr.setRequestHeader('Authorization', playbackAuthorization);
            }
          },
          fetchSetup: (context, initParams) => {
            const headers = new Headers(initParams.headers);
            if (isApiGatewayRequest(context.url)) {
              headers.set('Authorization', playbackAuthorization);
            }
            return new Request(context.url, { ...initParams, headers });
          },
        });
        hlsRef.current = hls;
        hls.loadSource(descriptor.streamUrl);
        hls.attachMedia(videoEl);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          setStreamError(null);
          setRetryCount(0);
          const levels = data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`,
          }));
          setQualities(levels);
          applyResumePoint();
          videoEl.playbackRate = playbackSpeed;
          void videoEl.play().catch(() => {});
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_evt, data) => {
          setAudioTracks(
            data.audioTracks.map((tr, idx) => ({
              index: idx,
              label: tr.name || tr.lang || `Audio ${idx + 1}`,
              lang: tr.lang,
            })),
          );
          setSelectedAudioTrack(hls.audioTrack >= 0 ? hls.audioTrack : 0);
        });

        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_evt, data) => {
          setSubtitles(
            data.subtitleTracks.map((tr, idx) => ({
              index: idx,
              label: tr.name || tr.lang || `CC ${idx + 1}`,
              lang: tr.lang,
            })),
          );
          setSelectedSubtitle(hls.subtitleTrack);
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            scheduleAutoRetry();
            return;
          }
          setStreamError('HLS_FATAL_ERROR');
        });
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        const apiOrigin = new URL(apiUrl('/api/v1/health'), window.location.href).origin;
        const mediaOrigin = new URL(descriptor.streamUrl, window.location.href).origin;
        if (mediaOrigin === apiOrigin) {
          // Native HLS cannot attach our Bearer header to manifest/segment requests.
          // Keep protected gateway playback closed until a secure cookie transport exists.
          setStreamError('NATIVE_HLS_AUTH_HEADERS_UNSUPPORTED');
          return;
        }
        videoEl.src = descriptor.streamUrl;
        videoEl.addEventListener('loadedmetadata', applyResumePoint, { once: true });
        void videoEl.play().catch(() => {});
      }
    } else {
      const player = dashjs.MediaPlayer().create();
      dashRef.current = player;
      const playbackAuthorization = `Bearer ${descriptor.playbackToken}`;
      const apiOrigin = new URL(apiUrl('/api/v1/health'), window.location.href).origin;
      player.addRequestInterceptor((request) => {
        try {
          if (new URL(request.url, window.location.href).origin === apiOrigin) {
            request.headers = {
              ...(request.headers ?? {}),
              Authorization: playbackAuthorization,
            };
          }
        } catch {
          // Invalid request URLs receive no authorization header.
        }
        return Promise.resolve(request);
      });
      player.initialize(videoEl, descriptor.streamUrl, true);

      player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
        setStreamError(null);
        setRetryCount(0);
        const videoReps = player.getRepresentationsByType('video') || [];
        setQualities(
          videoReps.map((rep, idx) => ({
            index: idx,
            label: rep.height
              ? `${rep.height}p`
              : rep.bitrateInKbit
                ? `${Math.round(rep.bitrateInKbit)} kbps`
                : `Track ${idx + 1}`,
          })),
        );

        const aTracks = player.getTracksFor('audio') || [];
        setAudioTracks(
          aTracks.map((tr, idx) => ({
            index: idx,
            label: tr.lang || `Audio ${idx + 1}`,
            lang: tr.lang ?? undefined,
          })),
        );

        const tTracks = player.getTracksFor('text') || [];
        setSubtitles(
          tTracks.map((tr, idx) => ({
            index: idx,
            label: tr.lang || `CC ${idx + 1}`,
            lang: tr.lang ?? undefined,
          })),
        );
        applyResumePoint();
      });

      player.on(dashjs.MediaPlayer.events.ERROR, () => {
        scheduleAutoRetry();
      });
    }

    return () => {
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (dashRef.current) {
        dashRef.current.reset();
        dashRef.current = null;
      }
    };
  }, [descriptor, attachRevision, isLiveChannel, effectiveResumeSeconds, scheduleAutoRetry, playbackSpeed]);

  // Video element time, play/pause, volume sync
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const syncState = () => {
      setIsPlaying(!videoEl.paused && !videoEl.ended);
      setIsMuted(videoEl.muted || videoEl.volume === 0);
      setVolume(videoEl.volume);
      setCurrentTime(videoEl.currentTime || 0);
      setDuration(Number.isFinite(videoEl.duration) ? videoEl.duration : 0);
    };

    const events = ['play', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'ended'];
    for (const ev of events) {
      videoEl.addEventListener(ev, syncState);
    }
    syncState();
    return () => {
      for (const ev of events) {
        videoEl.removeEventListener(ev, syncState);
      }
    };
  }, [authData]);

  // Persist watch progress cleanly while playing and on exit
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !user || !authData?.authorized) return;

    const itemId = selection.type === 'channel' ? selection.channel.id : selection.title.id;
    const itemType = selection.type === 'channel' ? 'channel' : selection.title.kind;
    const posterUrl =
      selection.type === 'channel'
        ? selection.channel.posterUrl
        : selection.title.posterUrl || selection.title.backdropUrl;

    const saveCurrent = () => {
      const cur = Math.floor(videoEl.currentTime || 0);
      const dur = Math.floor(videoEl.duration || 0);
      if (cur <= 0 && itemType !== 'channel') return;
      const computed = computeWatchProgress(cur, dur || 600);
      void recordWatchProgress({
        itemId,
        itemType,
        episodeId: selectedEpisode?.id,
        titleSnapshot: itemTitle,
        posterUrl,
        progressSeconds: computed.progressSeconds,
        durationSeconds: computed.durationSeconds,
        completed: computed.completed,
      });
    };

    const timer = window.setInterval(saveCurrent, 10000);
    return () => {
      window.clearInterval(timer);
      saveCurrent();
    };
  }, [authData, itemTitle, recordWatchProgress, selectedEpisode, selection, user]);

  // Controls handlers
  const togglePlayPause = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.paused || videoEl.ended) {
      void videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.muted = !videoEl.muted;
    setIsMuted(videoEl.muted);
  }, []);

  const handleVolumeChange = (nextVol: number) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.volume = nextVol;
    videoEl.muted = nextVol === 0;
    setVolume(nextVol);
    setIsMuted(nextVol === 0);
  };

  const handleSeek = (nextTime: number) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    videoEl.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setPlaybackSpeed(nextSpeed);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
    }
  };

  const handleQualityChange = (idx: number) => {
    setSelectedQuality(idx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = idx;
    } else if (dashRef.current) {
      if (idx === -1) {
        dashRef.current.updateSettings({
          streaming: { abr: { autoSwitchBitrate: { video: true } } },
        });
      } else {
        dashRef.current.updateSettings({
          streaming: { abr: { autoSwitchBitrate: { video: false } } },
        });
        dashRef.current.setRepresentationForTypeByIndex('video', idx, true);
      }
    }
  };

  const handleSubtitleChange = (idx: number) => {
    setSelectedSubtitle(idx);
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = idx;
    } else if (dashRef.current) {
      dashRef.current.setTextTrack(idx);
    }
  };

  const handleAudioChange = (idx: number) => {
    setSelectedAudioTrack(idx);
    if (hlsRef.current) {
      hlsRef.current.audioTrack = idx;
    } else if (dashRef.current) {
      const tracks = dashRef.current.getTracksFor('audio');
      if (tracks[idx]) {
        dashRef.current.setCurrentTrack(tracks[idx]);
      }
    }
  };

  const toggleFullscreen = useCallback(() => {
    const shell = playerShellRef.current;
    if (!shell) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void shell.requestFullscreen().catch(() => {});
    }
  }, []);

  // Keyboard & TV Remote Navigation Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        if (!document.fullscreenElement) onClose();
        return;
      }
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const videoEl = videoRef.current;
        if (!videoEl || isLiveChannel) return;
        e.preventDefault();
        const isRtl = document.documentElement.dir === 'rtl';
        const forward = isRtl ? e.key === 'ArrowLeft' : e.key === 'ArrowRight';
        const delta = forward ? 10 : -10;
        const next = Math.max(0, Math.min(videoEl.duration || Infinity, (videoEl.currentTime || 0) + delta));
        videoEl.currentTime = next;
      } else if (e.key.toLowerCase() === 'n') {
        if (nextEpisode) {
          setSelectedEpisode(nextEpisode);
        } else if (nextChannel && onSwitchChannel) {
          onSwitchChannel(nextChannel);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isLiveChannel,
    nextChannel,
    nextEpisode,
    onClose,
    onSwitchChannel,
    toggleFullscreen,
    toggleMute,
    togglePlayPause,
  ]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/88 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={itemTitle}
    >
      <div className="w-full max-w-5xl bg-[#101216] border border-white/10 rounded-2xl overflow-hidden my-auto">
        {/* Top Modal Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-[#F4F5F7] truncate">{itemTitle}</h2>
            <p className="text-xs text-[#9AA2B1] flex flex-wrap items-center gap-2 mt-0.5">
              <span>{t.player.licenseLabel}: {licenseHolder}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular uppercase">
                {authData?.streamType === 'dash' ||
                (selection.type === 'channel' ? selection.channel.streamType : selection.title.streamType) === 'dash'
                  ? t.player.adaptiveDash
                  : t.player.adaptiveHls}
              </span>
              {resumedBannerSeconds > 2 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#E5A93B] font-mono-tabular">
                    {t.player.resumedFrom} {formatMediaTime(resumedBannerSeconds)}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selection.type === 'channel' && onSwitchChannel && prevChannel && nextChannel && (
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSwitchChannel(prevChannel)}
                  aria-label={t.liveTv.prevChannel}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171A21] border border-white/10 text-xs font-medium text-[#F4F5F7] hover:border-[#E5A93B] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                  <span>{t.liveTv.prevChannel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchChannel(nextChannel)}
                  aria-label={t.liveTv.nextChannel}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171A21] border border-white/10 text-xs font-medium text-[#F4F5F7] hover:border-[#E5A93B] cursor-pointer"
                >
                  <span>{t.liveTv.nextChannel}</span>
                  <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t.actions.close}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg bg-[#171A21] border border-white/10 text-[#9AA2B1] hover:text-[#F4F5F7] cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Video Viewport + Custom Cinema Controls */}
        <div
          ref={playerShellRef}
          className="relative aspect-video bg-black flex flex-col justify-center group"
        >
          {loading && (
            <div className="m-auto text-sm text-[#9AA2B1]" role="status">
              Loading stream authorization...
            </div>
          )}

          {!loading && gateReason && (
            <div className="m-auto p-6 max-w-md text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#E5A93B]/15 border border-[#E5A93B]/40 flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5 text-[#E5A93B]" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-[#F4F5F7]">
                {gateReason === 'SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED'
                  ? t.player.playbackUnavailableTitle
                  : t.player.gateTitle}
              </h3>
              <p className="text-sm text-[#9AA2B1] leading-relaxed">
                {gateReason === 'SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED'
                  ? t.player.playbackUnavailable
                  : gateReason === 'AUTH_REQUIRED'
                    ? t.player.gateSignedOut
                    : gateReason === 'DEVICE_LIMIT_REACHED'
                      ? t.player.deviceLimitReached
                      : t.player.gateNeedPlan}
              </p>
              {gateReason !== 'SECURE_PLAYBACK_DELIVERY_NOT_CONFIGURED' && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  {!user ? (
                    <button
                      type="button"
                      onClick={() => void signIn()}
                      className="min-h-[42px] px-5 py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
                    >
                      {t.actions.signIn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onGoPlans();
                      }}
                      className="min-h-[42px] px-5 py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
                    >
                      {t.player.gateGoPlans}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!loading && !gateReason && authData?.authorized && (
            <>
              <video
                ref={videoRef}
                playsInline
                onClick={togglePlayPause}
                poster={
                  selection.type === 'channel'
                    ? selection.channel.posterUrl
                    : selection.title.backdropUrl || selection.title.posterUrl
                }
                className="w-full h-full bg-black object-contain cursor-pointer"
              />

              {/* Offline / Auto-Retry / Error Status Overlay */}
              {(isOffline || retryCount > 0 || streamError) && (
                <div
                  className="absolute inset-0 bg-black/80 flex items-center justify-center p-6 text-center z-20"
                  role="alert"
                >
                  <div className="max-w-md space-y-4">
                    <WifiOff className="w-8 h-8 text-[#E5A93B] mx-auto" aria-hidden="true" />
                    <p className="text-sm font-semibold text-[#F4F5F7]">
                      {isOffline
                        ? t.player.offlineWarning
                        : streamError === 'FORMAT_UNSUPPORTED'
                          ? t.player.unsupportedFormat
                          : streamError
                            ? t.player.streamErrorTitle
                            : `${t.player.retryingStream} (${retryCount}/${MAX_AUTO_RETRIES})...`}
                    </p>
                    {streamError && streamError !== 'FORMAT_UNSUPPORTED' && (
                      <button
                        type="button"
                        onClick={handleManualRetry}
                        className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 bg-[#E5A93B] text-[#07080A] text-xs font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        <span>{t.player.retryStream}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Custom Accessible HUD Control Bar */}
              <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 pt-8 pb-3 space-y-2.5 z-10">
                {!isLiveChannel && (
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-mono-tabular text-[#F4F5F7] min-w-[44px]">
                      {formatMediaTime(currentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={duration > 0 ? duration : 100}
                      step={1}
                      value={Math.min(currentTime, duration > 0 ? duration : 100)}
                      onChange={(e) => handleSeek(Number(e.target.value))}
                      aria-label="Seek timeline"
                      className="flex-1 accent-[#E5A93B] h-1.5 cursor-pointer"
                    />
                    <span className="text-[11px] font-mono-tabular text-[#9AA2B1] min-w-[44px] text-end">
                      {duration > 0 ? formatMediaTime(duration) : '--:--'}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      aria-label={isPlaying ? t.player.pause : t.player.play}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-[#E5A93B] text-[#F4F5F7] hover:text-[#07080A] transition-colors cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted ? t.player.unmute : t.player.mute}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-[#F4F5F7] transition-colors cursor-pointer"
                    >
                      {isMuted ? (
                        <VolumeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                      aria-label={t.player.mute}
                      className="hidden sm:block w-20 accent-[#E5A93B] h-1 cursor-pointer"
                    />

                    {nextEpisode && (
                      <button
                        type="button"
                        onClick={() => setSelectedEpisode(nextEpisode)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E5A93B] text-[#07080A] text-xs font-bold hover:bg-[#F0B94E] cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t.player.nextEpisode}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Playback Speed */}
                    {!isLiveChannel && (
                      <label className="text-xs">
                        <span className="sr-only">{t.player.speed}</span>
                        <select
                          aria-label={t.player.speed}
                          value={playbackSpeed}
                          onChange={(e) => handleSpeedChange(Number(e.target.value))}
                          className="min-h-[36px] bg-[#171A21]/90 border border-white/15 rounded-lg px-2 py-1 text-xs text-[#F4F5F7] font-mono-tabular cursor-pointer"
                        >
                          {PLAYBACK_SPEEDS.map((spd) => (
                            <option key={spd} value={spd}>
                              {spd}x
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {/* Audio Track */}
                    <label className="text-xs">
                      <span className="sr-only">{t.player.audioTrack}</span>
                      <select
                        aria-label={t.player.audioTrack}
                        value={selectedAudioTrack}
                        onChange={(e) => handleAudioChange(Number(e.target.value))}
                        className="min-h-[36px] bg-[#171A21]/90 border border-white/15 rounded-lg px-2 py-1 text-xs text-[#F4F5F7] cursor-pointer"
                      >
                        {audioTracks.length === 0 ? (
                          <option value={0}>{t.player.audioDefault}</option>
                        ) : (
                          audioTracks.map((a) => (
                            <option key={a.index} value={a.index}>
                              {a.label}
                            </option>
                          ))
                        )}
                      </select>
                    </label>

                    {/* Subtitles */}
                    <label className="text-xs">
                      <span className="sr-only">{t.player.subtitles}</span>
                      <select
                        aria-label={t.player.subtitles}
                        value={selectedSubtitle}
                        onChange={(e) => handleSubtitleChange(Number(e.target.value))}
                        className="min-h-[36px] bg-[#171A21]/90 border border-white/15 rounded-lg px-2 py-1 text-xs text-[#F4F5F7] cursor-pointer"
                      >
                        <option value={-1}>{t.player.subtitlesOff}</option>
                        {subtitles.map((sub) => (
                          <option key={sub.index} value={sub.index}>
                            {sub.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    {/* Quality Selector */}
                    <label className="text-xs">
                      <span className="sr-only">{t.player.qualityAuto}</span>
                      <select
                        aria-label={t.player.qualityAuto}
                        value={selectedQuality}
                        onChange={(e) => handleQualityChange(Number(e.target.value))}
                        className="min-h-[36px] bg-[#171A21]/90 border border-white/15 rounded-lg px-2 py-1 text-xs text-[#F4F5F7] font-mono-tabular cursor-pointer"
                      >
                        <option value={-1}>{t.player.qualityAuto}</option>
                        {qualities.map((q) => (
                          <option key={q.index} value={q.index}>
                            {q.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      aria-label={isFullscreen ? t.player.exitFullscreen : t.player.fullscreen}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-[#F4F5F7] cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Maximize2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Stream Metadata & Episodes / Quick Channel Bar */}
        <div className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <p className="text-sm text-[#9AA2B1] leading-relaxed">{itemSubtitle}</p>
              <p className="text-[11px] text-[#9AA2B1]/80 font-mono-tabular">
                {t.player.keyboardHint}
              </p>
            </div>

            {authData?.authorized && (
              <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{t.player.authorizedLabel}</span>
                </span>
                {descriptor?.exoPlayerMedia && (
                  <span className="font-mono-tabular text-[#9AA2B1]" title={descriptor.exoPlayerMedia.mimeType}>
                    {t.player.media3Ready}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Series Episodes Switcher */}
          {episodes.length > 0 && (
            <div className="border-t border-white/[0.08] pt-4 space-y-3">
              <h3 className="text-sm font-semibold text-[#F4F5F7]">{t.player.episodes}</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {episodes.map((ep) => {
                  const epTitle = getLocalizedField(
                    ep as unknown as Record<string, unknown>,
                    'title',
                    lang,
                  );
                  const isCurrent = selectedEpisode?.id === ep.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => setSelectedEpisode(ep)}
                      className={`text-start p-3 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                        isCurrent
                          ? 'bg-[#E5A93B]/10 border-[#E5A93B]/60'
                          : 'bg-[#171A21] border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-mono-tabular text-[#E5A93B]">
                          {t.player.season} {ep.seasonNumber} · {t.player.episode} {ep.episodeNumber}
                        </div>
                        <div className="text-sm font-semibold text-[#F4F5F7] truncate">{epTitle}</div>
                        <div className="text-xs text-[#9AA2B1] font-mono-tabular">
                          {formatDuration(ep.durationMinutes, lang)}
                        </div>
                      </div>
                      <Play className="w-4 h-4 text-[#E5A93B] shrink-0" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
