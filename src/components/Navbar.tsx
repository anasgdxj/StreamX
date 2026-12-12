import { Bookmark, Globe, Search, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { LanguageCode } from '../types/streamx';

export type AppSection = 'home' | 'live' | 'sports' | 'movies' | 'series' | 'plans' | 'favorites' | 'account';

interface NavbarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

export function Navbar({ activeSection, onNavigate, searchQuery, onSearchChange }: NavbarProps) {
  const { lang, setLang, t, user, unreadCount, signIn } = useApp();

  const navItems: { id: AppSection; label: string }[] = [
    { id: 'home', label: t.nav.home },
    { id: 'live', label: t.nav.liveTv },
    { id: 'sports', label: t.nav.sports },
    { id: 'movies', label: t.nav.movies },
    { id: 'series', label: t.nav.series },
    { id: 'plans', label: t.nav.plans },
  ];

  const handlePrimaryAction = () => {
    if (user) {
      onNavigate('account');
    } else {
      void signIn();
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#07080A]/92 backdrop-blur-md border-b border-white/[0.08]">
        {/* Strict 3-Zone Top Bar Contract */}
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7] hover:text-[#E5A93B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.brand}
          </button>

          <nav className="hidden md:flex items-center gap-7" aria-label="Primary Navigation">
            {navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive ? 'text-[#F4F5F7]' : 'text-[#9AA2B1] hover:text-[#F4F5F7]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[#E5A93B]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                user
                  ? 'bg-[#171A21] text-[#F4F5F7] border border-white/10 hover:border-[#E5A93B]/60'
                  : 'bg-[#E5A93B] text-[#07080A] hover:bg-[#F0B94E]'
              }`}
            >
              <User className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[140px]">
                {user ? user.displayName || t.actions.manageAccount : t.actions.signIn}
              </span>
              {user && unreadCount > 0 && (
                <span className="font-mono-tabular text-xs font-bold text-[#E5A93B]">
                  ({unreadCount})
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Discovery & Multilingual Utility Bar (scrolls naturally to preserve mobile sticky budget) */}
      <div className="border-b border-white/[0.06] bg-[#0B0D11]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[220px] max-w-md">
            <label htmlFor="streamx-global-search" className="sr-only">
              {t.actions.searchPlaceholder}
            </label>
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-[#9AA2B1] absolute top-1/2 -translate-y-1/2 ltr:left-3 rtl:right-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="streamx-global-search"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={t.actions.searchPlaceholder}
                className="w-full bg-[#101216] border border-white/10 rounded-lg py-1.5 ltr:pl-9 ltr:pr-3 rtl:pr-9 rtl:pl-3 text-sm text-[#F4F5F7] placeholder:text-[#9AA2B1]/70 focus:outline-none focus:border-[#E5A93B]/70 transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('favorites')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSection === 'favorites'
                  ? 'bg-[#E5A93B]/15 border-[#E5A93B]/50 text-[#E5A93B]'
                  : 'bg-[#101216] border-white/10 text-[#9AA2B1] hover:text-[#F4F5F7]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.nav.favorites}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0" role="group" aria-label="Language">
            <Globe className="w-4 h-4 text-[#9AA2B1]" aria-hidden="true" />
            {(['ar', 'en', 'tr'] as LanguageCode[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === code
                    ? 'bg-[#E5A93B] text-[#07080A]'
                    : 'text-[#9AA2B1] hover:text-[#F4F5F7] bg-[#101216] border border-white/10'
                }`}
              >
                {code === 'ar' ? 'العربية' : code === 'tr' ? 'Türkçe' : 'English'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Mobile Bottom Nav (< 768px) — positioned cleanly outside backdrop-blur ancestor */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-12 bg-[#07080A]/95 backdrop-blur-md border-t border-white/10 px-2 flex items-center justify-around"
        aria-label="Mobile Navigation"
      >
        {navItems.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`min-h-[40px] px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                isActive ? 'text-[#E5A93B]' : 'text-[#9AA2B1]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </>
  );
}
