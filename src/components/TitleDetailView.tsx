import { apiFetch } from '../lib/apiClient';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bookmark, Check, Play, RotateCcw, Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Episode, SeasonInfo, Title } from '../types/streamx';
import { formatDuration, getLocalizedField } from '../utils/streamxLogic';
import { TitleCard } from './CatalogCards';
import { MediaImage } from './MediaImage';
import type { PlayableSelection } from './VideoPlayerModal';

interface TitleDetailViewProps {
  titleId: string;
  initialTitle?: Title;
  onBack: () => void;
  onPlay: (sel: PlayableSelection) => void;
  onSelectTitle: (title: Title) => void;
}

interface TitleDetailPayload {
  title: Title;
  seasons: SeasonInfo[];
  episodes: Episode[];
  similarTitles: Title[];
}

export function TitleDetailView({
  titleId,
  initialTitle,
  onBack,
  onPlay,
  onSelectTitle,
}: TitleDetailViewProps) {
  const { lang, t, catalog, favoriteIds, toggleFavorite, watchHistory } = useApp();

  const [detail, setDetail] = useState<TitleDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/v1/titles/${encodeURIComponent(titleId)}`);
      if (!res.ok) {
        throw new Error(`HTTP_${res.status}`);
      }
      const data = (await res.json()) as TitleDetailPayload;
      setDetail(data);
      const firstSeason = data.seasons?.[0]?.seasonNumber ?? data.episodes?.[0]?.seasonNumber ?? 1;
      setSelectedSeason(firstSeason);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DETAIL_LOAD_FAILED');
    } finally {
      setLoading(false);
    }
  }, [titleId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const title = detail?.title ?? initialTitle;
  const episodes = detail?.episodes ?? [];
  const seasons = detail?.seasons ?? [];
  const similarTitles = detail?.similarTitles ?? [];

  const availableSeasonNumbers = useMemo(() => {
    const nums = new Set<number>();
    for (const s of seasons) nums.add(s.seasonNumber);
    for (const e of episodes) nums.add(e.seasonNumber);
    return Array.from(nums).sort((a, b) => a - b);
  }, [episodes, seasons]);

  const seasonEpisodes = useMemo(
    () => episodes.filter((e) => e.seasonNumber === selectedSeason),
    [episodes, selectedSeason],
  );

  const historyEntry = watchHistory.find((w) => w.itemId === titleId);

  if (loading && !title) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-10 space-y-6 animate-pulse">
        <div className="h-9 w-28 bg-[#171A21] rounded-lg" />
        <div className="h-[360px] bg-[#101216] rounded-2xl border border-white/[0.06]" />
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="h-28 bg-[#101216] rounded-xl" />
          <div className="h-28 bg-[#101216] rounded-xl" />
          <div className="h-28 bg-[#101216] rounded-xl" />
        </div>
      </div>
    );
  }

  if (error && !title) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-16 text-center space-y-4">
        <p className="text-sm text-[#9AA2B1]">{t.details.loadError}</p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-[#E5A93B] text-[#07080A] text-xs font-bold rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>{t.actions.retry}</span>
          </button>
          <button
            type="button"
            onClick={onBack}
            className="min-h-[42px] px-4 py-2 bg-[#171A21] border border-white/10 text-xs font-semibold text-[#F4F5F7] rounded-lg cursor-pointer"
          >
            {t.actions.back}
          </button>
        </div>
      </div>
    );
  }

  if (!title) return null;

  const titleName = getLocalizedField(title as unknown as Record<string, unknown>, 'title', lang);
  const synopsis = getLocalizedField(title as unknown as Record<string, unknown>, 'synopsis', lang);
  const country = catalog.countries.find((c) => c.id === title.countryId);
  const countryName = country
    ? getLocalizedField(country as unknown as Record<string, unknown>, 'name', lang)
    : title.countryId;

  const categoryLabels = (title.categoryIds ?? [])
    .map((cid) => catalog.categories.find((c) => c.id === cid))
    .filter(Boolean)
    .map((c) => getLocalizedField(c as unknown as Record<string, unknown>, 'name', lang));

  const isFav = favoriteIds.has(title.id);
  const resumeEpisodeId = historyEntry?.episodeId ?? episodes[0]?.id;

  return (
    <div className="pb-20 md:pb-12">
      {/* Hero Detail Backdrop */}
      <section className="relative border-b border-white/[0.07] overflow-hidden">
        <div className="relative max-w-[1440px] mx-auto px-4 sm:px-8 py-8 lg:py-14">
          <div className="absolute inset-0 -z-10">
            <MediaImage
              src={title.backdropUrl || title.posterUrl}
              alt={titleName}
              kind={title.kind}
              priority
              className="w-full h-full object-cover opacity-40"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#07080A] via-[#07080A]/80 to-[#07080A]/65"
            />
          </div>

          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 mb-6 bg-[#101216]/90 border border-white/15 rounded-lg text-xs font-semibold text-[#F4F5F7] hover:border-[#E5A93B] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t.actions.back}</span>
          </button>

          <div className="grid md:grid-cols-[240px_1fr] lg:grid-cols-[280px_1fr] gap-8 items-start">
            <div className="w-44 sm:w-56 md:w-full aspect-[3/4] rounded-2xl overflow-hidden border border-white/15 bg-[#101216] shadow-2xl">
              <MediaImage
                src={title.posterUrl || title.backdropUrl}
                alt={titleName}
                kind={title.kind}
                priority
                className="w-full h-full object-cover"
              />
            </div>

            <div className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wider text-[#E5A93B]">
                  {title.kind === 'series' ? t.details.seriesTag : t.details.movieTag}
                </p>
                <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#F4F5F7] leading-tight">
                  {titleName}
                </h1>
              </div>

              {/* Clean unboxed metadata strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-[#D1D5DB] font-mono-tabular">
                <span>{title.releaseYear}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDuration(title.durationMinutes, lang)}</span>
                {typeof title.ratingScore === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#E5A93B]">
                      <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>{title.ratingScore.toFixed(1)}</span>
                    </span>
                  </>
                )}
                {title.ageRating && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{title.ageRating}</span>
                  </>
                )}
                {title.originalLang && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase">{title.originalLang}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{countryName}</span>
                {categoryLabels.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{categoryLabels.join(' / ')}</span>
                  </>
                )}
              </div>

              <p className="text-sm sm:text-base text-[#D1D5DB]/90 leading-relaxed max-w-2xl">
                {synopsis}
              </p>

              {title.cast && title.cast.length > 0 && (
                <div className="text-xs sm:text-sm text-[#9AA2B1]">
                  <span className="font-semibold text-[#F4F5F7] me-2">{t.details.cast}:</span>
                  <span>{title.cast.join(' · ')}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onPlay({
                      type: 'title',
                      title,
                      initialEpisodeId: title.kind === 'series' ? resumeEpisodeId : undefined,
                    })
                  }
                  className="min-h-[44px] inline-flex items-center gap-2 px-6 py-3 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] transition-colors cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>
                    {historyEntry && !historyEntry.completed
                      ? `${t.details.resumeWatching} (${Math.floor(historyEntry.progressSeconds / 60)}m)`
                      : title.kind === 'series'
                        ? t.details.playFirstEpisode
                        : title.isFreePreview
                          ? t.actions.freePreview
                          : t.actions.watchNow}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleFavorite(title.id, title.kind)}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-3 bg-[#171A21] border border-white/15 rounded-lg text-sm font-semibold text-[#F4F5F7] hover:border-[#E5A93B]/60 transition-colors cursor-pointer"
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
          </div>
        </div>
      </section>

      {/* Main Detail Content: Seasons/Episodes + Similar Titles */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 pt-10 space-y-12">
        {title.kind === 'series' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
                {t.player.episodes}
              </h2>

              {availableSeasonNumbers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t.details.seasons}>
                  {availableSeasonNumbers.map((sNum) => {
                    const seasonObj = seasons.find((s) => s.seasonNumber === sNum);
                    const sLabel = seasonObj
                      ? getLocalizedField(seasonObj as unknown as Record<string, unknown>, 'title', lang)
                      : `${t.player.season} ${sNum}`;
                    return (
                      <button
                        key={sNum}
                        type="button"
                        role="tab"
                        aria-selected={selectedSeason === sNum}
                        onClick={() => setSelectedSeason(sNum)}
                        className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          selectedSeason === sNum
                            ? 'bg-[#E5A93B] text-[#07080A] border-[#E5A93B]'
                            : 'bg-[#101216] text-[#9AA2B1] border-white/10 hover:text-[#F4F5F7]'
                        }`}
                      >
                        {sLabel}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {loading ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
                <div className="h-32 bg-[#101216] rounded-xl" />
                <div className="h-32 bg-[#101216] rounded-xl" />
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {seasonEpisodes.map((ep) => {
                  const epTitle = getLocalizedField(ep as unknown as Record<string, unknown>, 'title', lang);
                  const epSynopsis = getLocalizedField(ep as unknown as Record<string, unknown>, 'synopsis', lang);
                  return (
                    <article
                      key={ep.id}
                      className="bg-[#101216] border border-white/[0.08] hover:border-[#E5A93B]/55 rounded-xl overflow-hidden transition-colors flex flex-col"
                    >
                      <div className="relative aspect-video bg-[#0B0D11]">
                        <MediaImage
                          src={ep.thumbnailUrl || title.backdropUrl || title.posterUrl}
                          alt={epTitle}
                          kind="series"
                          className="w-full h-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-[#07080A]/90 via-transparent to-transparent"
                        />
                        <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between text-xs font-mono-tabular">
                          <span className="text-[#E5A93B] font-semibold">
                            {t.player.season} {ep.seasonNumber} · {t.player.episode} {ep.episodeNumber}
                          </span>
                          <span className="text-[#F4F5F7]/85">
                            {formatDuration(ep.durationMinutes, lang)}
                          </span>
                        </div>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1.5">
                          <h3 className="text-sm font-bold text-[#F4F5F7] line-clamp-1">{epTitle}</h3>
                          {epSynopsis && (
                            <p className="text-xs text-[#9AA2B1] line-clamp-2 leading-relaxed">{epSynopsis}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onPlay({
                              type: 'title',
                              title,
                              initialEpisodeId: ep.id,
                            })
                          }
                          className="min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-[#171A21] hover:bg-[#E5A93B] text-[#F4F5F7] hover:text-[#07080A] border border-white/10 hover:border-[#E5A93B] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                          <span>{ep.isFreePreview ? t.actions.freePreview : t.actions.watchNow}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Similar Content */}
        {similarTitles.length > 0 && (
          <section className="space-y-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F4F5F7]">
              {t.details.similarContent}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
              {similarTitles.map((sim) => (
                <TitleCard
                  key={sim.id}
                  title={sim}
                  onSelect={onSelectTitle}
                  onQuickPlay={(item) => onPlay({ type: 'title', title: item })}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
