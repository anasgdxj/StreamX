import { useEffect, useState } from 'react';
import { CalendarClock, Play, Radio, Tv } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Channel } from '../types/streamx';
import { filterChannels, getLocalizedField } from '../utils/streamxLogic';
import { ChannelCard } from './CatalogCards';
import { ChannelLogoBadge } from './ChannelLogoBadge';

interface LiveTvHubProps {
  searchQuery: string;
  countryFilter: string;
  categoryFilter: string;
  onCountryChange: (id: string) => void;
  onCategoryChange: (id: string) => void;
  onPlayChannel: (ch: Channel) => void;
  onResetFilters: () => void;
}

function formatClock(ts?: number): string {
  if (!ts) return '--:--';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function LiveTvHub({
  searchQuery,
  countryFilter,
  categoryFilter,
  onCountryChange,
  onCategoryChange,
  onPlayChannel,
  onResetFilters,
}: LiveTvHubProps) {
  const { lang, t, catalog, epgSchedules, lastChannelId } = useApp();

  const liveCategories = catalog.categories.filter(
    (c) => c.isActive && (c.kind === 'live' || c.kind === 'all'),
  );

  const visibleChannels = filterChannels(catalog.channels, {
    search: searchQuery,
    countryId: countryFilter,
    categoryId: categoryFilter,
  });

  const lastChannel = lastChannelId
    ? catalog.channels.find((c) => c.id === lastChannelId && c.isActive) ?? null
    : null;

  const [previewChannelId, setPreviewChannelId] = useState<string | null>(
    lastChannel?.id ?? visibleChannels[0]?.id ?? null,
  );

  useEffect(() => {
    if (!previewChannelId || !visibleChannels.some((c) => c.id === previewChannelId)) {
      setPreviewChannelId(visibleChannels[0]?.id ?? null);
    }
  }, [previewChannelId, visibleChannels]);

  const activePreviewChannel =
    visibleChannels.find((c) => c.id === previewChannelId) ?? visibleChannels[0] ?? null;

  const previewSchedule = activePreviewChannel
    ? epgSchedules[activePreviewChannel.id] ??
      ([activePreviewChannel.epgNow, activePreviewChannel.epgNext].filter(Boolean) as NonNullable<
        Channel['epgNow']
      >[])
    : [];

  return (
    <section className="space-y-6">
      {/* Header + Last Watched Channel Resume */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[#101216] border border-white/[0.08] rounded-2xl p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#E5A93B]">
            <Tv className="w-4 h-4" aria-hidden="true" />
            <span>{visibleChannels.length} {t.liveTv.channelCount}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7]">
            {t.hero.liveChannelsTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA2B1]">
            {t.hero.liveChannelsSubtitle}
          </p>
        </div>

        {lastChannel && (
          <button
            type="button"
            onClick={() => onPlayChannel(lastChannel)}
            className="min-h-[44px] inline-flex items-center gap-3 px-4 py-2.5 bg-[#171A21] hover:bg-[#1E222B] border border-[#E5A93B]/50 rounded-xl text-start transition-colors cursor-pointer shrink-0"
          >
            <ChannelLogoBadge
              logoCode={lastChannel.logoCode}
              channelNumber={lastChannel.channelNumber}
              name={getLocalizedField(lastChannel as unknown as Record<string, unknown>, 'name', lang)}
              size="sm"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#E5A93B]">
                {t.liveTv.resumeLastChannel}
              </div>
              <div className="text-sm font-semibold text-[#F4F5F7] truncate max-w-[200px]">
                {getLocalizedField(lastChannel as unknown as Record<string, unknown>, 'name', lang)}
              </div>
            </div>
            <Play className="w-4 h-4 text-[#E5A93B] fill-current shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Category & Country Quick Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t.filters.allCategories}>
          <button
            type="button"
            onClick={() => onCategoryChange('all')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[#E5A93B] text-[#07080A] border-[#E5A93B]'
                : 'bg-[#101216] text-[#9AA2B1] border-white/10 hover:text-[#F4F5F7]'
            }`}
          >
            {t.liveTv.allLiveCategories}
          </button>
          {liveCategories.map((cat) => {
            const label = getLocalizedField(cat as unknown as Record<string, unknown>, 'name', lang);
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange(cat.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#E5A93B] text-[#07080A] border-[#E5A93B]'
                    : 'bg-[#101216] text-[#9AA2B1] border-white/10 hover:text-[#F4F5F7]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <label className="text-xs text-[#9AA2B1]">
          <span className="sr-only">{t.filters.allCountries}</span>
          <select
            value={countryFilter}
            onChange={(e) => onCountryChange(e.target.value)}
            className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-1.5 text-xs font-medium text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
          >
            <option value="all">{t.filters.allCountries}</option>
            {catalog.countries
              .filter((c) => c.isActive)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {getLocalizedField(c as unknown as Record<string, unknown>, 'name', lang)}
                </option>
              ))}
          </select>
        </label>
      </div>

      {/* Selected Channel EPG Guide Panel */}
      {activePreviewChannel && (
        <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div className="flex items-center gap-3">
              <ChannelLogoBadge
                logoCode={activePreviewChannel.logoCode}
                channelNumber={activePreviewChannel.channelNumber}
                name={getLocalizedField(activePreviewChannel as unknown as Record<string, unknown>, 'name', lang)}
              />
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#F4F5F7]">
                  {getLocalizedField(activePreviewChannel as unknown as Record<string, unknown>, 'name', lang)}
                </h2>
                <p className="text-xs text-[#9AA2B1] inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[#E5A93B]" aria-hidden="true" />
                  <span>{t.liveTv.scheduleDisclaimer}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onPlayChannel(activePreviewChannel)}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 bg-[#E5A93B] text-[#07080A] text-xs font-bold rounded-lg hover:bg-[#F0B94E] transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>{t.actions.watchNow}</span>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {previewSchedule.slice(0, 2).map((slot, idx) => {
              const slotTitle = getLocalizedField(slot as unknown as Record<string, unknown>, 'title', lang);
              const slotDesc = getLocalizedField(slot as unknown as Record<string, unknown>, 'description', lang);
              return (
                <div
                  key={slot.id}
                  className={`p-3.5 rounded-xl border ${
                    idx === 0
                      ? 'bg-[#171A21] border-[#E5A93B]/40'
                      : 'bg-[#0B0D11] border-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular mb-1">
                    <span className={idx === 0 ? 'text-[#E5A93B] font-semibold inline-flex items-center gap-1' : 'text-[#9AA2B1]'}>
                      {idx === 0 && <Radio className="w-3 h-3" aria-hidden="true" />}
                      {idx === 0 ? t.liveTv.nowPlaying : t.liveTv.upNext}
                    </span>
                    <span className="text-[#9AA2B1]">
                      {formatClock(slot.startsAt)} – {formatClock(slot.endsAt)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-[#F4F5F7]">{slotTitle}</div>
                  {slotDesc && (
                    <p className="text-xs text-[#9AA2B1] mt-1 line-clamp-2">{slotDesc}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Channel Grid */}
      {visibleChannels.length === 0 ? (
        <div className="py-14 text-center space-y-3 bg-[#101216] border border-white/[0.08] rounded-2xl">
          <p className="text-sm text-[#9AA2B1]">{t.filters.noResults}</p>
          <button
            type="button"
            onClick={onResetFilters}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#E5A93B] text-[#07080A] rounded-lg cursor-pointer"
          >
            {t.filters.clearFilters}
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleChannels.map((ch) => (
            <ChannelCard
              key={ch.id}
              channel={ch}
              isSelected={ch.id === activePreviewChannel?.id}
              onSelectPreview={(c) => setPreviewChannelId(c.id)}
              onPlay={onPlayChannel}
            />
          ))}
        </div>
      )}
    </section>
  );
}
