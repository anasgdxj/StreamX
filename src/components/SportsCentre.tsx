import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, CalendarDays, ChevronDown, Clock3, RefreshCw, Trophy } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { useApp } from '../context/AppContext';

type Fixture = {
  id: string;
  starts_at: string;
  status: 'scheduled' | 'live' | 'halftime' | 'finished' | 'postponed' | 'cancelled' | 'suspended';
  home_score: number | null;
  away_score: number | null;
  elapsed_minute: number | null;
  competition_name: string | null;
  competition_logo: string | null;
  home_team: string;
  away_team: string;
  home_logo: string;
  away_logo: string;
};

type FixtureEvent = {
  id: string;
  event_type: string;
  elapsed_minute: number | null;
  team_name: string | null;
  player_name: string;
  detail: string;
};

type FixtureDetail = Fixture & {
  venue_name: string;
  round_label: string;
  timezone_name: string;
  events: FixtureEvent[];
};

type Filter = 'all' | 'live' | 'scheduled' | 'finished';

function statusLabel(status: Fixture['status'], lang: string): string {
  const labels: Record<Fixture['status'], Record<string, string>> = {
    scheduled: { ar: 'قريبًا', en: 'Upcoming', tr: 'Yaklaşan' },
    live: { ar: 'مباشر', en: 'Live', tr: 'Canlı' },
    halftime: { ar: 'استراحة', en: 'Half-time', tr: 'Devre arası' },
    finished: { ar: 'انتهت', en: 'Finished', tr: 'Tamamlandı' },
    postponed: { ar: 'مؤجلة', en: 'Postponed', tr: 'Ertelendi' },
    cancelled: { ar: 'أُلغيت', en: 'Cancelled', tr: 'İptal' },
    suspended: { ar: 'متوقفة', en: 'Suspended', tr: 'Durduruldu' },
  };
  return labels[status]?.[lang] ?? labels[status].en;
}

function dateLabel(value: string, lang: string): string {
  const locale = lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : 'en-US';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function eventLabel(event: FixtureEvent, lang: string): string {
  const types: Record<string, Record<string, string>> = {
    Goal: { ar: 'هدف', en: 'Goal', tr: 'Gol' },
    'Yellow Card': { ar: 'بطاقة صفراء', en: 'Yellow card', tr: 'Sarı kart' },
    'Red Card': { ar: 'بطاقة حمراء', en: 'Red card', tr: 'Kırmızı kart' },
    Substitution: { ar: 'تبديل', en: 'Substitution', tr: 'Oyuncu değişikliği' },
    Penalty: { ar: 'ركلة جزاء', en: 'Penalty', tr: 'Penaltı' },
  };
  return types[event.event_type]?.[lang] ?? event.event_type;
}

export function SportsCentre() {
  const { lang } = useApp();
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [selected, setSelected] = useState<FixtureDetail | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = {
    ar: {
      eyebrow: 'مركز المباريات',
      title: 'الرياضة والنتائج',
      subtitle: 'المباريات القادمة والنتائج المباشرة في مكان واحد.',
      all: 'الكل',
      live: 'مباشر',
      scheduled: 'القادمة',
      finished: 'النتائج',
      refresh: 'تحديث',
      noMatches: 'لا توجد مباريات مستوردة حاليًا',
      noMatchesBody: 'ستظهر المباريات والنتائج هنا عند ربط مزود البيانات واستيرادها.',
      loadError: 'تعذّر تحميل بيانات المباريات.',
      tryAgain: 'إعادة المحاولة',
      matchDetails: 'تفاصيل المباراة',
      events: 'أحداث المباراة',
      noEvents: 'لا توجد أحداث مسجلة لهذه المباراة.',
      venue: 'الملعب',
      round: 'الجولة',
      minute: 'دقيقة',
      rightsNote: 'بيانات النتائج لا تعني توفر بث فيديو للمباراة.',
      noCompetition: 'مباراة',
    },
    en: {
      eyebrow: 'Match centre',
      title: 'Sports & Scores',
      subtitle: 'Upcoming fixtures and live results in one place.',
      all: 'All',
      live: 'Live',
      scheduled: 'Upcoming',
      finished: 'Results',
      refresh: 'Refresh',
      noMatches: 'No imported fixtures yet',
      noMatchesBody: 'Matches and results will appear here after a sports data provider is connected and synced.',
      loadError: 'Could not load sports fixtures.',
      tryAgain: 'Try again',
      matchDetails: 'Match details',
      events: 'Match events',
      noEvents: 'No events have been recorded for this fixture.',
      venue: 'Venue',
      round: 'Round',
      minute: 'min',
      rightsNote: 'Match data does not mean that a live video broadcast is available.',
      noCompetition: 'Fixture',
    },
    tr: {
      eyebrow: 'Maç merkezi',
      title: 'Spor ve Skorlar',
      subtitle: 'Yaklaşan maçlar ve canlı skorlar tek yerde.',
      all: 'Tümü',
      live: 'Canlı',
      scheduled: 'Yaklaşan',
      finished: 'Sonuçlar',
      refresh: 'Yenile',
      noMatches: 'Henüz içe aktarılan maç yok',
      noMatchesBody: 'Spor veri sağlayıcısı bağlanıp senkronize edildiğinde maçlar ve sonuçlar burada görünür.',
      loadError: 'Maç verileri yüklenemedi.',
      tryAgain: 'Tekrar dene',
      matchDetails: 'Maç ayrıntıları',
      events: 'Maç olayları',
      noEvents: 'Bu maç için kaydedilmiş olay bulunmuyor.',
      venue: 'Stadyum',
      round: 'Tur',
      minute: 'dk',
      rightsNote: 'Maç verileri canlı video yayını hakkı anlamına gelmez.',
      noCompetition: 'Maç',
    },
  }[lang];

  const loadFixtures = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/v1/sports/fixtures');
      if (!response.ok) throw new Error('SPORTS_FIXTURES_LOAD_FAILED');
      const payload = await response.json() as { fixtures?: Fixture[] };
      setFixtures(Array.isArray(payload.fixtures) ? payload.fixtures : []);
    } catch {
      setError(copy.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [copy.loadError]);

  useEffect(() => {
    void loadFixtures();
    const intervalId = window.setInterval(() => void loadFixtures(true), 45_000);
    return () => window.clearInterval(intervalId);
  }, [loadFixtures]);

  const visibleFixtures = useMemo(() => fixtures.filter((fixture) => {
    if (filter === 'live') return fixture.status === 'live' || fixture.status === 'halftime';
    if (filter === 'scheduled') return fixture.status === 'scheduled' || fixture.status === 'postponed';
    if (filter === 'finished') return fixture.status === 'finished';
    return true;
  }), [fixtures, filter]);

  const liveCount = fixtures.filter((fixture) => fixture.status === 'live' || fixture.status === 'halftime').length;

  const openFixture = async (fixture: Fixture) => {
    setDetailLoading(true);
    setSelected(null);
    try {
      const response = await apiFetch(`/api/v1/sports/fixtures/${encodeURIComponent(fixture.id)}`);
      if (!response.ok) throw new Error('SPORTS_FIXTURE_DETAILS_FAILED');
      const payload = await response.json() as { fixture: FixtureDetail };
      setSelected(payload.fixture);
    } catch {
      setSelected({
        ...fixture,
        venue_name: '',
        round_label: '',
        timezone_name: 'UTC',
        events: [],
      });
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <main className="min-h-[65vh] bg-[#07080A] px-4 py-8 text-[#F4F5F7] sm:px-8 sm:py-12">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-col gap-5 border-b border-white/[0.08] pb-7 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-[#E5B85E]">
              <Trophy className="h-4 w-4" aria-hidden="true" />
              <span>{copy.eyebrow}</span>
            </div>
            <div>
              <h1 className="font-display text-3xl font-bold sm:text-4xl">{copy.title}</h1>
              <p className="mt-2 max-w-xl text-sm text-[#9AA2B1]">{copy.subtitle}</p>
            </div>
          </div>
          <button type="button" onClick={() => void loadFixtures(true)} disabled={refreshing || loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#101216] px-4 py-2.5 text-sm font-semibold transition hover:border-[#E5B85E]/50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {copy.refresh}
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          {([
            ['all', copy.all],
            ['live', `${copy.live}${liveCount ? ` · ${liveCount}` : ''}`],
            ['scheduled', copy.scheduled],
            ['finished', copy.finished],
          ] as Array<[Filter, string]>).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)}
              className={`rounded-full border px-4 py-2 text-sm transition ${filter === value ? 'border-[#E5B85E] bg-[#E5B85E] text-[#07080A]' : 'border-white/10 bg-[#101216] text-[#AAB2C0] hover:text-white'}`}>
              {label}
            </button>
          ))}
          {liveCount > 0 && <span className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-rose-300"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />{copy.live}</span>}
        </div>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-4 text-sm text-rose-200">
            <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden="true" />{error}</span>
            <button type="button" onClick={() => void loadFixtures()} className="font-semibold underline">{copy.tryAgain}</button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-36 animate-pulse rounded-xl border border-white/[0.06] bg-[#101216]" />)}
          </div>
        ) : visibleFixtures.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#101216] px-6 py-16 text-center">
            <CalendarDays className="mx-auto h-9 w-9 text-[#E5B85E]" aria-hidden="true" />
            <h2 className="mt-4 text-lg font-semibold">{copy.noMatches}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#9AA2B1]">{copy.noMatchesBody}</p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleFixtures.map((fixture) => {
              const isLive = fixture.status === 'live' || fixture.status === 'halftime';
              return (
                <button key={fixture.id} type="button" onClick={() => void openFixture(fixture)}
                  className="group rounded-xl border border-white/[0.08] bg-[#101216] p-4 text-left transition hover:border-[#E5B85E]/45 hover:bg-[#14171D]">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#9AA2B1]">
                    <span className="truncate">{fixture.competition_name || copy.noCompetition}</span>
                    <span className={`shrink-0 rounded-full px-2 py-1 font-semibold ${isLive ? 'bg-rose-500/15 text-rose-300' : 'bg-white/[0.06] text-[#AAB2C0]'}`}>{statusLabel(fixture.status, lang)}</span>
                  </div>
                  <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                    <div className="min-w-0 text-center">
                      {fixture.home_logo ? <img src={fixture.home_logo} alt="" loading="lazy" className="mx-auto h-9 w-9 object-contain" /> : <div className="mx-auto h-9 w-9 rounded-full bg-white/5" />}
                      <div className="mt-2 line-clamp-2 text-sm font-semibold">{fixture.home_team}</div>
                    </div>
                    <div className="min-w-[74px] text-center">
                      <div className="font-mono-tabular text-2xl font-bold">{fixture.home_score ?? '—'} : {fixture.away_score ?? '—'}</div>
                      {isLive && fixture.elapsed_minute !== null && <div className="mt-1 text-[11px] font-semibold text-rose-300">{fixture.elapsed_minute}{copy.minute}</div>}
                      {!isLive && <div className="mt-1 text-[10px] text-[#7F8998]">{dateLabel(fixture.starts_at, lang)}</div>}
                    </div>
                    <div className="min-w-0 text-center">
                      {fixture.away_logo ? <img src={fixture.away_logo} alt="" loading="lazy" className="mx-auto h-9 w-9 object-contain" /> : <div className="mx-auto h-9 w-9 rounded-full bg-white/5" />}
                      <div className="mt-2 line-clamp-2 text-sm font-semibold">{fixture.away_team}</div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-center gap-1 text-[11px] text-[#788393] transition group-hover:text-[#E5B85E]">
                    <span>{copy.matchDetails}</span><ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="flex items-center gap-2 text-xs text-[#788393]"><Activity className="h-3.5 w-3.5" aria-hidden="true" />{copy.rightsNote}</p>

        {detailLoading && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"><div className="rounded-xl border border-white/10 bg-[#101216] px-6 py-5 text-sm">{copy.matchDetails}…</div></div>}

        {selected && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-6" role="presentation" onClick={() => setSelected(null)}>
            <section role="dialog" aria-modal="true" aria-labelledby="sports-match-title" onClick={(event) => event.stopPropagation()}
              className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101216] p-5 shadow-2xl sm:p-7">
              <div className="flex items-start justify-between gap-3">
                <div><p className="text-xs uppercase tracking-wider text-[#E5B85E]">{copy.matchDetails}</p><h2 id="sports-match-title" className="mt-1 text-xl font-bold">{selected.home_team} – {selected.away_team}</h2><p className="mt-1 text-xs text-[#9AA2B1]">{selected.competition_name}</p></div>
                <button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#AAB2C0]">×</button>
              </div>
              <div className="my-6 flex items-center justify-center gap-5 text-center">
                <div className="max-w-[38%]"><div className="text-sm font-semibold">{selected.home_team}</div></div>
                <div className="font-mono-tabular text-3xl font-bold">{selected.home_score ?? '—'} : {selected.away_score ?? '—'}</div>
                <div className="max-w-[38%]"><div className="text-sm font-semibold">{selected.away_team}</div></div>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-[#9AA2B1]"><span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" />{dateLabel(selected.starts_at, lang)}</span>{selected.venue_name && <span>{copy.venue}: {selected.venue_name}</span>}{selected.round_label && <span>{copy.round}: {selected.round_label}</span>}</div>
              <h3 className="mt-6 border-b border-white/10 pb-2 text-sm font-semibold">{copy.events}</h3>
              {selected.events.length === 0 ? <p className="py-5 text-sm text-[#9AA2B1]">{copy.noEvents}</p> : <div className="space-y-3 py-4">{selected.events.map((event) => <div key={event.id} className="flex items-center justify-between gap-3 text-sm"><span className="font-mono-tabular text-[#E5B85E]">{event.elapsed_minute ?? '—'}{copy.minute}</span><div className="flex-1"><span className="font-semibold">{eventLabel(event, lang)}</span><span className="ml-2 text-xs text-[#9AA2B1]">{event.player_name || event.team_name}</span><p className="text-xs text-[#788393]">{event.team_name} {event.detail}</p></div></div>)}</div>}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}

