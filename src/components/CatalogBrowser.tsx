import { useMemo, useState } from 'react';
import { AlertCircle, ChevronRight, Globe2, Play, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Channel, LanguageCode, Title } from '../types/streamx';
import { filterChannels, filterTitles, getLocalizedField } from '../utils/streamxLogic';
import { ChannelCard, TitleCard } from './CatalogCards';
import { HeroSpotlight } from './HeroSpotlight';
import { LiveTvHub } from './LiveTvHub';
import { MediaImage } from './MediaImage';
import type { AppSection } from './Navbar';
import type { PlayableSelection } from './VideoPlayerModal';

interface CatalogBrowserProps {
  section: Extract<AppSection, 'home' | 'live' | 'movies' | 'series' | 'favorites'>;
  searchQuery: string;
  onNavigate: (s: AppSection) => void;
  onPlay: (sel: PlayableSelection) => void;
  onOpenTitle: (title: Title) => void;
  onClearSearch: () => void;
}

export function CatalogBrowser({
  section,
  searchQuery,
  onNavigate,
  onPlay,
  onOpenTitle,
  onClearSearch,
}: CatalogBrowserProps) {
  const { lang, t, catalog, catalogLoading, catalogError, refreshCatalog, favoriteIds, watchHistory } =
    useApp();

  const [countryFilter, setCountryFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [languageFilter, setLanguageFilter] = useState<'all' | LanguageCode>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'popular'>('featured');

  const onlyFavorites = section === 'favorites';
  const parsedYear = yearFilter === 'all' ? 'all' : Number(yearFilter);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const item of catalog.titles) {
      if (item.isActive && item.releaseYear) years.add(item.releaseYear);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [catalog.titles]);

  const visibleChannels = filterChannels(catalog.channels, {
    search: searchQuery,
    countryId: countryFilter,
    categoryId: categoryFilter,
    onlyFavorites,
    favoriteIds,
  });

  const visibleMovies = filterTitles(catalog.titles, {
    kind: 'movie',
    search: searchQuery,
    countryId: countryFilter,
    categoryId: categoryFilter,
    year: parsedYear,
    originalLang: languageFilter,
    sortBy,
    onlyFavorites,
    favoriteIds,
  });

  const visibleSeries = filterTitles(catalog.titles, {
    kind: 'series',
    search: searchQuery,
    countryId: countryFilter,
    categoryId: categoryFilter,
    year: parsedYear,
    originalLang: languageFilter,
    sortBy,
    onlyFavorites,
    favoriteIds,
  });

  const latestMovies = useMemo(
    () =>
      filterTitles(catalog.titles, {
        kind: 'movie',
        sortBy: 'newest',
      }),
    [catalog.titles],
  );

  const popularSeries = useMemo(
    () =>
      filterTitles(catalog.titles, {
        kind: 'series',
        sortBy: 'popular',
      }),
    [catalog.titles],
  );

  const recentlyAdded = useMemo(
    () =>
      [...catalog.titles]
        .filter((item) => item.isActive)
        .sort((a, b) => (b.createdAt ?? b.releaseYear) - (a.createdAt ?? a.releaseYear))
        .slice(0, 5),
    [catalog.titles],
  );

  const featuredTitles = catalog.titles.filter((item) => item.isFeatured && item.isActive);

  const resetAllFilters = () => {
    setCountryFilter('all');
    setCategoryFilter('all');
    setYearFilter('all');
    setLanguageFilter('all');
    setSortBy('featured');
    onClearSearch();
  };

  const hasActiveFilter =
    countryFilter !== 'all' ||
    categoryFilter !== 'all' ||
    yearFilter !== 'all' ||
    languageFilter !== 'all' ||
    sortBy !== 'featured' ||
    searchQuery.trim().length > 0;

  const renderFilterBar = () => (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs text-[#9AA2B1]">
          <span className="sr-only">{t.filters.allCountries}</span>
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-2 text-xs font-medium text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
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

        <label className="text-xs text-[#9AA2B1]">
          <span className="sr-only">{t.filters.allCategories}</span>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-2 text-xs font-medium text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
          >
            <option value="all">{t.filters.allCategories}</option>
            {catalog.categories
              .filter((c) => c.isActive)
              .map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {getLocalizedField(cat as unknown as Record<string, unknown>, 'name', lang)}
                </option>
              ))}
          </select>
        </label>

        {(section === 'movies' || section === 'series' || searchQuery.trim().length > 0) && (
          <>
            <label className="text-xs text-[#9AA2B1]">
              <span className="sr-only">{t.filters.allYears}</span>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-2 text-xs font-medium text-[#F4F5F7] font-mono-tabular focus:outline-none focus:border-[#E5A93B]"
              >
                <option value="all">{t.filters.allYears}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-[#9AA2B1]">
              <span className="sr-only">{t.filters.allLanguages}</span>
              <select
                value={languageFilter}
                onChange={(e) => setLanguageFilter(e.target.value as 'all' | LanguageCode)}
                className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-2 text-xs font-medium text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
              >
                <option value="all">{t.filters.allLanguages}</option>
                <option value="ar">العربية</option>
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
              </select>
            </label>

            <label className="text-xs text-[#9AA2B1]">
              <span className="sr-only">{t.filters.sortFeatured}</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'featured' | 'newest' | 'popular')}
                className="min-h-[38px] bg-[#101216] border border-white/10 rounded-lg px-3 py-2 text-xs font-medium text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
              >
                <option value="featured">{t.filters.sortFeatured}</option>
                <option value="newest">{t.filters.sortNewest}</option>
                <option value="popular">{t.filters.sortPopular}</option>
              </select>
            </label>
          </>
        )}
      </div>

      {hasActiveFilter && (
        <button
          type="button"
          onClick={resetAllFilters}
          className="text-xs font-medium text-[#E5A93B] hover:underline cursor-pointer"
        >
          {t.filters.clearFilters}
        </button>
      )}
    </div>
  );

  const handlePlayChannel = (ch: Channel) => onPlay({ type: 'channel', channel: ch });
  const handlePlayTitle = (title: Title) => onPlay({ type: 'title', title });

  if (catalogLoading && catalog.titles.length === 0 && catalog.channels.length === 0) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8 animate-pulse" aria-busy="true">
        <div className="h-[380px] rounded-2xl bg-[#101216] border border-white/[0.06]" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-60 rounded-xl bg-[#101216] border border-white/[0.06]" />
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="aspect-[3/4] rounded-xl bg-[#101216] border border-white/[0.06]" />
          ))}
        </div>
      </div>
    );
  }

  if (catalogError && catalog.titles.length === 0 && catalog.channels.length === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-400/30 flex items-center justify-center mx-auto">
          <AlertCircle className="w-5 h-5 text-rose-400" aria-hidden="true" />
        </div>
        <p className="text-sm text-[#F4F5F7] font-medium">{t.filters.catalogError}</p>
        <button
          type="button"
          onClick={() => void refreshCatalog()}
          className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#E5A93B] text-[#07080A] text-xs font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>{t.filters.retryLoad}</span>
        </button>
      </div>
    );
  }

  const totalMatches =
    (section === 'movies'
      ? visibleMovies.length
      : section === 'series'
        ? visibleSeries.length
        : visibleChannels.length + visibleMovies.length + visibleSeries.length);

  return (
    <div className="space-y-10 pb-20 md:pb-12">
      {section === 'home' && !searchQuery.trim() && (
        <HeroSpotlight
          featuredTitles={featuredTitles}
          onPlayTitle={handlePlayTitle}
          onInspectTitle={onOpenTitle}
        />
      )}

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 space-y-10">
        {section === 'live' && !searchQuery.trim() ? (
          <LiveTvHub
            searchQuery={searchQuery}
            countryFilter={countryFilter}
            categoryFilter={categoryFilter}
            onCountryChange={setCountryFilter}
            onCategoryChange={setCategoryFilter}
            onPlayChannel={handlePlayChannel}
            onResetFilters={resetAllFilters}
          />
        ) : (
          <>
            {(section !== 'home' || searchQuery.trim().length > 0) && renderFilterBar()}

            {/* Continue Watching Rail */}
            {section === 'home' && watchHistory.length > 0 && !searchQuery.trim() && (
              <section className="space-y-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                  {t.hero.continueWatching}
                </h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {watchHistory.slice(0, 4).map((item) => {
                    const pct =
                      item.durationSeconds > 0
                        ? Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100))
                        : 0;
                    return (
                      <button
                        key={item.itemId}
                        type="button"
                        onClick={() => {
                          if (item.itemType === 'channel') {
                            const ch = catalog.channels.find((c) => c.id === item.itemId);
                            if (ch) handlePlayChannel(ch);
                          } else {
                            const title = catalog.titles.find((ti) => ti.id === item.itemId);
                            if (title)
                              onPlay({ type: 'title', title, initialEpisodeId: item.episodeId });
                          }
                        }}
                        className="text-start bg-[#101216] border border-white/[0.08] hover:border-[#E5A93B]/60 rounded-xl p-3 flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <div className="w-16 h-11 rounded-lg overflow-hidden bg-[#0B0D11] shrink-0">
                          <MediaImage
                            src={item.posterUrl}
                            alt={item.titleSnapshot}
                            kind={item.itemType}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="text-sm font-semibold text-[#F4F5F7] truncate">
                            {item.titleSnapshot}
                          </div>
                          <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                            <div className="h-full bg-[#E5A93B]" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="text-[11px] text-[#9AA2B1] font-mono-tabular">
                            {Math.floor(item.progressSeconds / 60)}m / {Math.floor(item.durationSeconds / 60)}m
                          </div>
                        </div>
                        <Play className="w-4 h-4 text-[#E5A93B] shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Empty State */}
            {totalMatches === 0 && (
              <div className="py-16 text-center space-y-3 bg-[#101216] border border-white/[0.08] rounded-2xl">
                <p className="text-sm text-[#9AA2B1]">{t.filters.noResults}</p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#E5A93B] text-[#07080A] rounded-lg cursor-pointer"
                  >
                    {t.filters.clearFilters}
                  </button>
                )}
              </div>
            )}

            {/* Live TV Channels Section (Home / Search / Favorites) */}
            {(section === 'home' || section === 'favorites') && visibleChannels.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                      {t.hero.liveChannelsTitle}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#9AA2B1] mt-1">
                      {t.hero.liveChannelsSubtitle}
                    </p>
                  </div>
                  {section === 'home' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('live')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5A93B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{t.hero.viewAll}</span>
                      <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {(section === 'home' && !searchQuery.trim()
                    ? visibleChannels.slice(0, 6)
                    : visibleChannels
                  ).map((ch) => (
                    <ChannelCard key={ch.id} channel={ch} onPlay={handlePlayChannel} />
                  ))}
                </div>
              </section>
            )}

            {/* Latest / Filtered Movies Section */}
            {(section === 'home' || section === 'movies' || section === 'favorites') &&
              (section === 'home' && !searchQuery.trim() ? latestMovies : visibleMovies).length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                      {section === 'home' ? t.hero.latestMoviesTitle : t.hero.moviesTitle}
                    </h2>
                    {section === 'home' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('movies')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5A93B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{t.hero.viewAll}</span>
                        <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
                    {(section === 'home' && !searchQuery.trim() ? latestMovies : visibleMovies).map(
                      (movie) => (
                        <TitleCard
                          key={movie.id}
                          title={movie}
                          onSelect={onOpenTitle}
                          onQuickPlay={handlePlayTitle}
                        />
                      ),
                    )}
                  </div>
                </section>
              )}

            {/* Most Watched / Filtered Series Section */}
            {(section === 'home' || section === 'series' || section === 'favorites') &&
              (section === 'home' && !searchQuery.trim() ? popularSeries : visibleSeries).length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                      {section === 'home' ? t.hero.popularSeriesTitle : t.hero.seriesTitle}
                    </h2>
                    {section === 'home' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('series')}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5A93B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{t.hero.viewAll}</span>
                        <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
                    {(section === 'home' && !searchQuery.trim() ? popularSeries : visibleSeries).map(
                      (series) => (
                        <TitleCard
                          key={series.id}
                          title={series}
                          onSelect={onOpenTitle}
                          onQuickPlay={handlePlayTitle}
                        />
                      ),
                    )}
                  </div>
                </section>
              )}

            {/* Recently Added (Home only) */}
            {section === 'home' && !searchQuery.trim() && recentlyAdded.length > 0 && (
              <section className="space-y-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                  {t.hero.recentlyAddedTitle}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5">
                  {recentlyAdded.map((item) => (
                    <TitleCard
                      key={`recent-${item.id}`}
                      title={item}
                      onSelect={onOpenTitle}
                      onQuickPlay={handlePlayTitle}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Browse by Country & Category Discovery Strip (Home only) */}
            {section === 'home' && !searchQuery.trim() && catalog.countries.length > 0 && (
              <section className="space-y-4 pt-2">
                <div className="flex items-center gap-2">
                  <Globe2 className="w-4 h-4 text-[#E5A93B]" aria-hidden="true" />
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#F4F5F7]">
                    {t.hero.browseByCountry}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {catalog.countries
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCountryFilter(c.id);
                          onNavigate('movies');
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#101216] border border-white/10 hover:border-[#E5A93B]/60 text-xs font-semibold text-[#F4F5F7] transition-colors cursor-pointer"
                      >
                        <span className="font-mono-tabular text-[#E5A93B] me-1.5">{c.code}</span>
                        <span>{getLocalizedField(c as unknown as Record<string, unknown>, 'name', lang)}</span>
                      </button>
                    ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
