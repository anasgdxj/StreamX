import { useEffect, useState } from 'react';
import { AccountAndPlansView } from './components/AccountAndPlansView';
import { AdminConsole } from './components/AdminConsole';
import { AdminDemoConsole } from './components/AdminDemoConsole';
import { AuthModal } from './components/AuthModal';
import { CatalogBrowser } from './components/CatalogBrowser';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar, type AppSection } from './components/Navbar';
import { LegalInfoPage, type LegalPageKind } from './components/LegalInfoPage';
import { TitleDetailView } from './components/TitleDetailView';
import { VideoPlayerModal, type PlayableSelection } from './components/VideoPlayerModal';
import { AppProvider, useApp } from './context/AppContext';
import type { Title } from './types/streamx';

const ADMIN_DEMO_ENABLED = import.meta.env.MODE === 'development' && import.meta.env.VITE_STREAMX_DEMO_ADMIN === 'true';

function StreamXWorkspace() {
  const { catalog, t, lang } = useApp();
  const [isAdminDemoRoute, setIsAdminDemoRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return ADMIN_DEMO_ENABLED && window.location.pathname === '/admin-demo';
  });
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/admin';
  });

  const [legalPage, setLegalPage] = useState<LegalPageKind | null>(() => {
    if (typeof window === 'undefined') return null;
    const path = window.location.pathname.replace(/\\/+$/, '') || '/';
    return path === '/privacy' ? 'privacy' : path === '/terms' ? 'terms' : path === '/contact' ? 'contact' : null;
  });
  const [section, setSection] = useState<AppSection>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTitleDetail, setSelectedTitleDetail] = useState<Title | null>(null);
  const [playerSelection, setPlayerSelection] = useState<PlayableSelection | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname === '/admin');
      setIsAdminDemoRoute(ADMIN_DEMO_ENABLED && window.location.pathname === '/admin-demo');
      const path = window.location.pathname.replace(/\\/+$/, '') || '/';
      setLegalPage(path === '/privacy' ? 'privacy' : path === '/terms' ? 'terms' : path === '/contact' ? 'contact' : null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const enterAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setIsAdminRoute(true);
  };

  const exitAdminDemo = () => {
    window.history.pushState({}, '', '/');
    setIsAdminDemoRoute(false);
    setSelectedTitleDetail(null);
    setSection('home');
  };

  const exitAdmin = () => {
    window.history.pushState({}, '', '/');
    setIsAdminRoute(false);
    setSelectedTitleDetail(null);
    setSection('home');
  };

  if (isAdminRoute) {
    return <AdminConsole onExitAdmin={exitAdmin} />;
  }

  if (isAdminDemoRoute && ADMIN_DEMO_ENABLED) {
    return <AdminDemoConsole onExit={exitAdminDemo} />;
  }

  const handleNavigate = (next: AppSection) => {
    if (legalPage) {
      window.history.pushState({}, '', '/');
      setLegalPage(null);
    }
    setSelectedTitleDetail(null);
    setSection(next);
  };

  const handleResumeItem = (
    itemId: string,
    itemType: 'channel' | 'movie' | 'series',
    episodeId?: string,
  ) => {
    if (itemType === 'channel') {
      const ch = catalog.channels.find((c) => c.id === itemId);
      if (ch) setPlayerSelection({ type: 'channel', channel: ch });
    } else {
      const title = catalog.titles.find((ti) => ti.id === itemId);
      if (title) setPlayerSelection({ type: 'title', title, initialEpisodeId: episodeId });
    }
  };

  return (
    <div className="min-h-screen bg-[#07080A] text-[#F4F5F7] flex flex-col">
      <Navbar
        activeSection={section}
        onNavigate={handleNavigate}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (q.trim()) {
            setSelectedTitleDetail(null);
            if (section === 'plans' || section === 'account') {
              setSection('home');
            }
          }
        }}
      />

      <main className="flex-1">
        {legalPage ? (
          <LegalInfoPage page={legalPage} />
        ) : section === 'plans' || section === 'account' ? (
          <AccountAndPlansView
            initialTab={section === 'plans' ? 'subscription' : 'subscription'}
            onOpenAdmin={enterAdmin}
            onResumeItem={handleResumeItem}
          />
        ) : selectedTitleDetail ? (
          <TitleDetailView
            titleId={selectedTitleDetail.id}
            initialTitle={selectedTitleDetail}
            onBack={() => setSelectedTitleDetail(null)}
            onPlay={setPlayerSelection}
            onSelectTitle={(nextTitle) => setSelectedTitleDetail(nextTitle)}
          />
        ) : (
          <CatalogBrowser
            section={section}
            searchQuery={searchQuery}
            onNavigate={handleNavigate}
            onPlay={setPlayerSelection}
            onOpenTitle={(title) => setSelectedTitleDetail(title)}
            onClearSearch={() => setSearchQuery('')}
          />
        )}
      </main>

      <footer className="border-t border-white/[0.08] py-8 px-4 sm:px-8 mb-14 md:mb-0">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#9AA2B1]">
          <span className="font-display font-semibold text-[#F4F5F7]">{t.brand}</span>
          <nav className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2" aria-label="Legal and support">
            <a href="/privacy" className="transition hover:text-[#E5B85E]">{lang === 'ar' ? 'الخصوصية' : lang === 'tr' ? 'Gizlilik' : 'Privacy'}</a>
            <a href="/terms" className="transition hover:text-[#E5B85E]">{lang === 'ar' ? 'الشروط' : lang === 'tr' ? 'Koşullar' : 'Terms'}</a>
            <a href="/contact" className="transition hover:text-[#E5B85E]">{lang === 'ar' ? 'الدعم' : lang === 'tr' ? 'Destek' : 'Support'}</a>
          </nav>
          <span>
            © {new Date().getFullYear()} StreamX
          </span>
          {ADMIN_DEMO_ENABLED && (
            <a href="/admin-demo" className="font-semibold text-[#E5B85E] transition hover:text-[#F4D38D]">
              {lang === 'ar' ? 'معاينة لوحة الإدارة' : lang === 'tr' ? 'Yönetim paneli demosu' : 'Admin dashboard demo'}
            </a>
          )}
        </div>
      </footer>

      {playerSelection && (
        <VideoPlayerModal
          selection={playerSelection}
          onClose={() => setPlayerSelection(null)}
          onGoPlans={() => handleNavigate('plans')}
          onSwitchChannel={(nextCh) => setPlayerSelection({ type: 'channel', channel: nextCh })}
        />
      )}

      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <StreamXWorkspace />
      </AppProvider>
    </ErrorBoundary>
  );
}
