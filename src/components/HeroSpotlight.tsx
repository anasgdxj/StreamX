import { useState } from 'react';
import { Bookmark, Check, Info, Play } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Title } from '../types/streamx';
import { formatDuration, getLocalizedField } from '../utils/streamxLogic';
import { MediaImage } from './MediaImage';

interface HeroSpotlightProps {
  featuredTitles: Title[];
  onPlayTitle: (title: Title) => void;
  onInspectTitle: (title: Title) => void;
}

export function HeroSpotlight({
  featuredTitles,
  onPlayTitle,
  onInspectTitle,
}: HeroSpotlightProps) {
  const { lang, t, favoriteIds, toggleFavorite, catalog } = useApp();
  const [activeIndex, setActiveIndex] = useState(0);

  if (featuredTitles.length === 0) return null;
  const active = featuredTitles[activeIndex % featuredTitles.length];
  const titleText = getLocalizedField(active as unknown as Record<string, unknown>, 'title', lang);
  const synopsisText = getLocalizedField(active as unknown as Record<string, unknown>, 'synopsis', lang);
  const country = catalog.countries.find((c) => c.id === active.countryId);
  const countryName = country
    ? getLocalizedField(country as unknown as Record<string, unknown>, 'name', lang)
    : '';
  const isFav = favoriteIds.has(active.id);

  return (
    <section className="relative w-full overflow-hidden border-b border-white/[0.07]">
      <div className="relative min-h-[460px] lg:min-h-[560px] max-w-[1440px] mx-auto flex items-end">
        {/* Full-bleed hero backdrop with measured contrast scrims */}
        <div className="absolute inset-0">
          <MediaImage
            src={active.backdropUrl || active.posterUrl}
            alt={titleText}
            kind={active.kind}
            className="w-full h-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#07080A] via-[#07080A]/55 to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 ltr:bg-gradient-to-r rtl:bg-gradient-to-l from-[#07080A]/92 via-[#07080A]/50 to-transparent"
          />
        </div>

        {/* Hero Copy Block */}
        <div className="relative z-10 w-full px-4 sm:px-8 pb-10 pt-24 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="max-w-2xl space-y-4">
            <p className="text-xs font-semibold tracking-wider text-[#E5A93B]">
              {t.hero.featuredTag}
            </p>

            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#F4F5F7] leading-tight">
              {titleText}
            </h1>

            {/* Zero-Pill Unboxed Metadata Line */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#D1D5DB] font-mono-tabular">
              <span>{active.releaseYear}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDuration(active.durationMinutes, lang)}</span>
              {active.ageRating && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{active.ageRating}</span>
                </>
              )}
              {countryName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{countryName}</span>
                </>
              )}
              <span className={`inline-flex items-center gap-2 ${active.isFreePreview ? 'text-[#E5A93B]' : 'text-[#F4F5F7]'}`}>
                <span aria-hidden="true" className="text-[#D1D5DB]">·</span>
                <span>{active.isFreePreview ? t.hero.freePreviewBadge : t.hero.subscriberBadge}</span>
              </span>
            </div>

            <p className="text-sm sm:text-base text-[#D1D5DB]/90 leading-relaxed max-w-xl line-clamp-3">
              {synopsisText}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onPlayTitle(active)}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>{active.isFreePreview ? t.actions.freePreview : t.actions.watchNow}</span>
              </button>

              <button
                type="button"
                onClick={() => onInspectTitle(active)}
                className="inline-flex items-center gap-2 px-5 py-3 bg-[#171A21]/90 text-[#F4F5F7] border border-white/15 text-sm font-semibold rounded-lg hover:bg-[#1F232C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Info className="w-4 h-4" aria-hidden="true" />
                <span>{t.actions.details}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleFavorite(active.id, active.kind)}
                aria-label={isFav ? t.actions.removeFavorite : t.actions.addFavorite}
                className="inline-flex items-center gap-2 px-4 py-3 bg-[#101216]/85 text-[#F4F5F7] border border-white/15 text-sm font-medium rounded-lg hover:border-[#E5A93B]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isFav ? (
                  <Check className="w-4 h-4 text-[#E5A93B]" aria-hidden="true" />
                ) : (
                  <Bookmark className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isFav ? t.actions.removeFavorite : t.actions.addFavorite}</span>
              </button>
            </div>
          </div>

          {/* Spotlight Selector Strip */}
          {featuredTitles.length > 1 && (
            <div className="flex items-center gap-2.5 shrink-0" role="tablist" aria-label="Featured titles">
              {featuredTitles.map((item, idx) => {
                const label = getLocalizedField(item as unknown as Record<string, unknown>, 'title', lang);
                const selected = idx === activeIndex % featuredTitles.length;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={label}
                    onClick={() => setActiveIndex(idx)}
                    className={`w-24 sm:w-28 aspect-video rounded-lg overflow-hidden border transition-transform duration-200 cursor-pointer ${
                      selected
                        ? 'border-[#E5A93B] scale-105'
                        : 'border-white/15 opacity-65 hover:opacity-100'
                    }`}
                  >
                    <MediaImage
                      src={item.backdropUrl || item.posterUrl}
                      alt={label}
                      kind={item.kind}
                      className="w-full h-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
