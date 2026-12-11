import { Bookmark, Check, Clock, Play, Radio, Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Channel, Title } from '../types/streamx';
import { formatDuration, getLocalizedField } from '../utils/streamxLogic';
import { ChannelLogoBadge } from './ChannelLogoBadge';
import { MediaImage } from './MediaImage';

function formatEpgClock(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChannelCard({
  channel,
  onPlay,
  isSelected,
  onSelectPreview,
}: {
  channel: Channel;
  onPlay: (ch: Channel) => void;
  isSelected?: boolean;
  onSelectPreview?: (ch: Channel) => void;
}) {
  const { lang, t, catalog, favoriteIds, toggleFavorite } = useApp();
  const name = getLocalizedField(channel as unknown as Record<string, unknown>, 'name', lang);
  const country = catalog.countries.find((c) => c.id === channel.countryId);
  const category = catalog.categories.find((c) => c.id === channel.categoryId);
  const countryName = country
    ? getLocalizedField(country as unknown as Record<string, unknown>, 'name', lang)
    : channel.countryId;
  const categoryName = category
    ? getLocalizedField(category as unknown as Record<string, unknown>, 'name', lang)
    : channel.categoryId;
  const isFav = favoriteIds.has(channel.id);

  const epgNowTitle = channel.epgNow
    ? getLocalizedField(channel.epgNow as unknown as Record<string, unknown>, 'title', lang)
    : null;
  const epgNextTitle = channel.epgNext
    ? getLocalizedField(channel.epgNext as unknown as Record<string, unknown>, 'title', lang)
    : null;

  const statusLabel =
    channel.streamStatus === 'live'
      ? t.liveTv.statusLive
      : channel.streamStatus === 'licensed_demo'
        ? t.liveTv.statusLicensedDemo
        : t.liveTv.statusOpenRef;

  return (
    <article
      className={`group bg-[#101216] border rounded-xl overflow-hidden transition-colors flex flex-col ${
        isSelected ? 'border-[#E5A93B]/70' : 'border-white/[0.08] hover:border-white/25'
      }`}
    >
      <div className="relative aspect-video overflow-hidden bg-[#0B0D11]">
        <MediaImage
          src={channel.posterUrl}
          alt={name}
          kind="channel"
          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#07080A]/92 via-[#07080A]/25 to-transparent"
        />

        <div className="absolute top-3 inset-x-3 flex items-start justify-between gap-2">
          <ChannelLogoBadge
            logoCode={channel.logoCode}
            channelNumber={channel.channelNumber}
            name={name}
            size="sm"
          />
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular px-2 py-1 rounded bg-[#07080A]/80 border border-white/10 text-[#F4F5F7]/90">
            <Radio className="w-3 h-3 text-[#E5A93B]" aria-hidden="true" />
            <span>{statusLabel}</span>
          </span>
        </div>

        <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between text-xs font-mono-tabular">
          <span className="text-[#E5A93B] font-semibold uppercase">{channel.streamType}</span>
          <span className="text-[#F4F5F7]/85">CH {channel.channelNumber}</span>
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => (onSelectPreview ? onSelectPreview(channel) : onPlay(channel))}
            className="text-start w-full cursor-pointer"
          >
            <h3 className="text-base font-semibold text-[#F4F5F7] group-hover:text-[#E5A93B] transition-colors line-clamp-1">
              {name}
            </h3>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9AA2B1]">
            <span>{countryName}</span>
            <span aria-hidden="true">·</span>
            <span>{categoryName}</span>
            <span aria-hidden="true">·</span>
            <span className={channel.isFreePreview ? 'text-[#E5A93B]' : 'text-[#9AA2B1]'}>
              {channel.isFreePreview ? t.actions.freePreview : t.hero.subscriberBadge}
            </span>
          </div>

          {epgNowTitle && (
            <div className="pt-1.5 border-t border-white/[0.06] space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2 text-[#F4F5F7]/90">
                <span className="truncate font-medium">
                  <span className="text-[#E5A93B] me-1.5">{t.liveTv.nowPlaying}:</span>
                  {epgNowTitle}
                </span>
                {channel.epgNow?.startsAt && (
                  <span className="text-[11px] font-mono-tabular text-[#9AA2B1] shrink-0 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    {formatEpgClock(channel.epgNow.startsAt)}
                  </span>
                )}
              </div>
              {epgNextTitle && (
                <div className="text-[#9AA2B1] truncate">
                  <span className="me-1.5">{t.liveTv.upNext}:</span>
                  {epgNextTitle}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onPlay(channel)}
            aria-label={`${t.actions.watchNow} ${name}`}
            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#171A21] hover:bg-[#E5A93B] text-[#F4F5F7] hover:text-[#07080A] border border-white/10 hover:border-[#E5A93B] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>{t.actions.watchNow}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFavorite(channel.id, 'channel')}
            aria-label={`${isFav ? t.actions.removeFavorite : t.actions.addFavorite} ${name}`}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 bg-[#171A21] border border-white/10 rounded-lg text-[#9AA2B1] hover:text-[#E5A93B] hover:border-[#E5A93B]/50 transition-colors cursor-pointer"
          >
            {isFav ? (
              <Check className="w-4 h-4 text-[#E5A93B]" aria-hidden="true" />
            ) : (
              <Bookmark className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

export function TitleCard({
  title,
  onSelect,
  onQuickPlay,
}: {
  title: Title;
  onSelect: (t: Title) => void;
  onQuickPlay?: (t: Title) => void;
}) {
  const { lang, t, favoriteIds, toggleFavorite } = useApp();
  const name = getLocalizedField(title as unknown as Record<string, unknown>, 'title', lang);
  const isFav = favoriteIds.has(title.id);

  return (
    <article className="group flex flex-col gap-2.5">
      <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-[#101216] border border-white/[0.08] group-hover:border-white/25 transition-colors">
        <button
          type="button"
          onClick={() => onSelect(title)}
          aria-label={`${t.actions.details} ${name}`}
          className="w-full h-full block text-start cursor-pointer"
        >
          <MediaImage
            src={title.posterUrl || title.backdropUrl}
            alt={name}
            kind={title.kind}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#07080A]/90 via-transparent to-transparent"
          />
          <div className="absolute bottom-3 inset-x-3 flex items-center justify-between text-xs text-[#F4F5F7]">
            <span className="font-mono-tabular uppercase">{title.streamType}</span>
            {typeof title.ratingScore === 'number' && (
              <span className="inline-flex items-center gap-1 font-mono-tabular text-[#E5A93B]">
                <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>{title.ratingScore.toFixed(1)}</span>
              </span>
            )}
          </div>
        </button>

        {onQuickPlay && (
          <button
            type="button"
            onClick={() => onQuickPlay(title)}
            aria-label={`${t.actions.watchNow} ${name}`}
            className="absolute top-2.5 ltr:left-2.5 rtl:right-2.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center p-2 rounded-lg bg-[#07080A]/75 border border-white/15 text-[#E5A93B] hover:bg-[#E5A93B] hover:text-[#07080A] transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => void toggleFavorite(title.id, title.kind)}
          aria-label={`${isFav ? t.actions.removeFavorite : t.actions.addFavorite} ${name}`}
          className="absolute top-2.5 ltr:right-2.5 rtl:left-2.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center p-2 rounded-lg bg-[#07080A]/75 border border-white/15 text-[#F4F5F7] hover:text-[#E5A93B] transition-colors cursor-pointer"
        >
          {isFav ? (
            <Check className="w-3.5 h-3.5 text-[#E5A93B]" aria-hidden="true" />
          ) : (
            <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      <div className="space-y-1 px-0.5">
        <button
          type="button"
          onClick={() => onSelect(title)}
          className="text-start text-sm font-semibold text-[#F4F5F7] hover:text-[#E5A93B] transition-colors line-clamp-1 cursor-pointer"
        >
          {name}
        </button>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9AA2B1] font-mono-tabular">
          <span>{title.releaseYear}</span>
          <span aria-hidden="true">·</span>
          <span>{formatDuration(title.durationMinutes, lang)}</span>
          <span aria-hidden="true">·</span>
          <span className={title.isFreePreview ? 'text-[#E5A93B]' : 'text-[#9AA2B1]'}>
            {title.isFreePreview ? t.actions.freePreview : t.hero.subscriberBadge}
          </span>
        </div>
      </div>
    </article>
  );
}
