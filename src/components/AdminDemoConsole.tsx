import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Bell,
  Clapperboard,
  CreditCard,
  LayoutDashboard,
  LockKeyhole,
  Radio,
  Search,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

type DemoTab = 'overview' | 'content' | 'subscriptions' | 'users' | 'activity';

const copy = {
  ar: {
    title: 'مركز إدارة StreamX',
    subtitle: 'نظرة عامة على المنصة',
    back: 'العودة إلى المنصة',
    demo: 'معاينة تجريبية',
    readonly: 'وضع القراءة فقط',
    warning: 'هذه بيانات اصطناعية للمعاينة فقط. لا توجد قاعدة بيانات متصلة، ولا تُحفظ أي تغييرات.',
    nav: { overview: 'نظرة عامة', content: 'المحتوى والقنوات', subscriptions: 'الاشتراكات', users: 'المستخدمون', activity: 'سجل النشاط' },
    metrics: { users: 'إجمالي الحسابات', active: 'نشطون الآن', subscribers: 'اشتراكات فعّالة', revenue: 'إيرادات تجريبية' },
    compared: 'مقارنة بالشهر السابق',
    analytics: 'أداء المنصة',
    last7: 'آخر 7 أيام',
    distribution: 'توزيع المحتوى',
    channels: 'قنوات مباشرة',
    movies: 'أفلام',
    series: 'مسلسلات',
    recent: 'أحدث النشاطات',
    viewAll: 'عرض السجل',
    search: 'بحث في البيانات التجريبية',
    user: 'المستخدم التجريبي',
    role: 'الدور',
    plan: 'الخطة',
    status: 'الحالة',
    joined: 'تاريخ الانضمام',
    contentTitle: 'العنوان',
    type: 'النوع',
    country: 'المنطقة',
    updated: 'آخر تحديث',
    amount: 'القيمة',
    date: 'التاريخ',
    event: 'النشاط',
    actor: 'المنفّذ',
    activeStatus: 'نشط',
    pending: 'قيد المراجعة',
    expired: 'منتهٍ',
    admin: 'مدير',
    member: 'مستخدم',
    starter: 'أساسية',
    premium: 'مميزة',
    trial: 'تجريبية',
    live: 'مباشر',
    movie: 'فيلم',
    show: 'مسلسل',
    records: 'سجلات تجريبية',
    secure: 'محمي',
    footer: 'StreamX · لوحة توضيحية مستقلة عن بيانات التشغيل الحقيقية',
  },
  en: {
    title: 'StreamX Control Center',
    subtitle: 'Platform overview',
    back: 'Back to platform',
    demo: 'Demo preview',
    readonly: 'Read-only mode',
    warning: 'Synthetic preview data only. No database is connected and no changes are saved.',
    nav: { overview: 'Overview', content: 'Content & channels', subscriptions: 'Subscriptions', users: 'Users', activity: 'Activity log' },
    metrics: { users: 'Total accounts', active: 'Active now', subscribers: 'Active subscriptions', revenue: 'Demo revenue' },
    compared: 'Compared with previous month',
    analytics: 'Platform performance',
    last7: 'Last 7 days',
    distribution: 'Content distribution',
    channels: 'Live channels',
    movies: 'Movies',
    series: 'Series',
    recent: 'Recent activity',
    viewAll: 'View log',
    search: 'Search demo data',
    user: 'Demo user',
    role: 'Role',
    plan: 'Plan',
    status: 'Status',
    joined: 'Joined',
    contentTitle: 'Title',
    type: 'Type',
    country: 'Region',
    updated: 'Last updated',
    amount: 'Amount',
    date: 'Date',
    event: 'Activity',
    actor: 'Actor',
    activeStatus: 'Active',
    pending: 'Review',
    expired: 'Expired',
    admin: 'Admin',
    member: 'Member',
    starter: 'Starter',
    premium: 'Premium',
    trial: 'Trial',
    live: 'Live',
    movie: 'Movie',
    show: 'Series',
    records: 'Demo records',
    secure: 'Protected',
    footer: 'StreamX · Standalone dashboard preview with no live operational data',
  },
  tr: {
    title: 'StreamX Yönetim Merkezi',
    subtitle: 'Platform genel bakışı',
    back: 'Platforma dön',
    demo: 'Demo önizleme',
    readonly: 'Salt okunur mod',
    warning: 'Yalnızca örnek veriler. Veritabanı bağlı değil ve hiçbir değişiklik kaydedilmez.',
    nav: { overview: 'Genel bakış', content: 'İçerik ve kanallar', subscriptions: 'Abonelikler', users: 'Kullanıcılar', activity: 'Etkinlik kaydı' },
    metrics: { users: 'Toplam hesaplar', active: 'Şu an aktif', subscribers: 'Aktif abonelikler', revenue: 'Demo geliri' },
    compared: 'Önceki aya göre',
    analytics: 'Platform performansı',
    last7: 'Son 7 gün',
    distribution: 'İçerik dağılımı',
    channels: 'Canlı kanallar',
    movies: 'Filmler',
    series: 'Diziler',
    recent: 'Son etkinlikler',
    viewAll: 'Kaydı gör',
    search: 'Demo verilerinde ara',
    user: 'Demo kullanıcısı',
    role: 'Rol',
    plan: 'Paket',
    status: 'Durum',
    joined: 'Katılım',
    contentTitle: 'Başlık',
    type: 'Tür',
    country: 'Bölge',
    updated: 'Son güncelleme',
    amount: 'Tutar',
    date: 'Tarih',
    event: 'Etkinlik',
    actor: 'İşlemi yapan',
    activeStatus: 'Aktif',
    pending: 'İncelemede',
    expired: 'Süresi doldu',
    admin: 'Yönetici',
    member: 'Kullanıcı',
    starter: 'Başlangıç',
    premium: 'Premium',
    trial: 'Deneme',
    live: 'Canlı',
    movie: 'Film',
    show: 'Dizi',
    records: 'Demo kayıtları',
    secure: 'Korumalı',
    footer: 'StreamX · Gerçek işletim verilerinden bağımsız gösterge paneli önizlemesi',
  },
} as const;

const performance = [34, 48, 42, 62, 55, 78, 68];
const demoUsers = [
  { id: 'SX-DEMO-001', name: 'مستخدم تجريبي 01', email: 'demo01@example.test', role: 'member', plan: 'premium', status: 'activeStatus', joined: '11 Dec 2026' },
  { id: 'SX-DEMO-002', name: 'مستخدم تجريبي 02', email: 'demo02@example.test', role: 'member', plan: 'starter', status: 'activeStatus', joined: '10 Dec 2026' },
  { id: 'SX-DEMO-003', name: 'مستخدم تجريبي 03', email: 'demo03@example.test', role: 'admin', plan: 'premium', status: 'activeStatus', joined: '09 Dec 2026' },
  { id: 'SX-DEMO-004', name: 'مستخدم تجريبي 04', email: 'demo04@example.test', role: 'member', plan: 'trial', status: 'pending', joined: '08 Dec 2026' },
  { id: 'SX-DEMO-005', name: 'مستخدم تجريبي 05', email: 'demo05@example.test', role: 'member', plan: 'starter', status: 'expired', joined: '07 Dec 2026' },
];
const demoContent = [
  { title: 'قناة StreamX التجريبية', type: 'live', region: 'Global', status: 'activeStatus', updated: 'قبل 8 دقائق' },
  { title: 'رحلة إلى الغد', type: 'movie', region: 'MENA', status: 'activeStatus', updated: 'قبل ساعة' },
  { title: 'حكايات المدينة', type: 'show', region: 'Türkiye', status: 'pending', updated: 'قبل 3 ساعات' },
  { title: 'مساحة الرياضة', type: 'live', region: 'Global', status: 'activeStatus', updated: 'أمس' },
];
const demoActivity = [
  { action: 'تم تحديث بيانات قناة تجريبية', actor: 'مشرف تجريبي', time: 'قبل 3 دقائق', kind: 'content' },
  { action: 'تم إنشاء اشتراك تجريبي', actor: 'النظام التجريبي', time: 'قبل 18 دقيقة', kind: 'billing' },
  { action: 'تمت مراجعة حساب تجريبي', actor: 'مشرف تجريبي', time: 'قبل ساعة', kind: 'user' },
  { action: 'تم تسجيل دخول تجريبي', actor: 'مستخدم تجريبي', time: 'قبل ساعتين', kind: 'auth' },
];

function formatNumber(value: number, locale: string) {
  return new Intl.NumberFormat(locale).format(value);
}

export function AdminDemoConsole({ onExit }: { onExit: () => void }) {
  const { lang } = useApp();
  const t = copy[lang];
  const locale = lang === 'ar' ? 'ar' : lang === 'tr' ? 'tr-TR' : 'en-US';
  const [tab, setTab] = useState<DemoTab>('overview');
  const [query, setQuery] = useState('');

  const filteredUsers = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return demoUsers;
    return demoUsers.filter((user) =>
      [user.id, user.name, user.email].some((value) => value.toLowerCase().includes(normalized)),
    );
  }, [query]);

  const navItems: { id: DemoTab; label: string; Icon: LucideIcon }[] = [
    { id: 'overview', label: t.nav.overview, Icon: LayoutDashboard },
    { id: 'content', label: t.nav.content, Icon: Clapperboard },
    { id: 'subscriptions', label: t.nav.subscriptions, Icon: CreditCard },
    { id: 'users', label: t.nav.users, Icon: Users },
    { id: 'activity', label: t.nav.activity, Icon: Activity },
  ];

  const metrics = [
    { label: t.metrics.users, value: formatNumber(24856, locale), change: '+12.8%', Icon: Users, positive: true },
    { label: t.metrics.active, value: formatNumber(18420, locale), change: '+8.4%', Icon: Activity, positive: true },
    { label: t.metrics.subscribers, value: formatNumber(3918, locale), change: '+6.2%', Icon: BadgeCheck, positive: true },
    { label: t.metrics.revenue, value: '$28,450', change: '+4.6%', Icon: CreditCard, positive: true },
  ];

  const renderStatus = (status: 'activeStatus' | 'pending' | 'expired') => {
    const label = t[status];
    const isActive = status === 'activeStatus';
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${isActive ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300' : status === 'pending' ? 'border-amber-400/20 bg-amber-400/10 text-amber-300' : 'border-white/10 bg-white/5 text-[#9AA2B1]'}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-emerald-300' : status === 'pending' ? 'bg-amber-300' : 'bg-[#9AA2B1]'}`} />
        {label}
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#07080A] text-[#F4F5F7]" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="border-b border-amber-300/20 bg-amber-300/[0.06] px-4 py-2.5 text-center text-xs text-amber-100">
        <span className="inline-flex flex-wrap items-center justify-center gap-2">
          <LockKeyhole className="h-3.5 w-3.5" />
          <strong>{t.demo} · {t.readonly}</strong>
          <span className="hidden sm:inline">—</span>
          <span>{t.warning}</span>
        </span>
      </div>

      <div className="mx-auto flex min-h-[calc(100vh-42px)] max-w-[1600px]">
        <aside className="hidden w-64 shrink-0 border-e border-white/[0.08] bg-[#0D1015] p-5 lg:flex lg:flex-col">
          <div className="mb-10 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E5A93B] text-[#08090B]">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-base font-bold">StreamX</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#E5A93B]">CONTROL CENTER</div>
            </div>
          </div>

          <div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#667080]">{t.subtitle}</div>
          <nav className="space-y-1">
            {navItems.map(({ id, label, Icon }) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${tab === id ? 'bg-[#E5A93B]/10 text-[#F3C66F]' : 'text-[#9AA2B1] hover:bg-white/[0.04] hover:text-white'}`}>
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                {tab === id && <span className="ms-auto h-1.5 w-1.5 rounded-full bg-[#E5A93B]" />}
              </button>
            ))}
          </nav>

          <div className="mt-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" /> {t.secure}
            </div>
            <p className="text-[11px] leading-5 text-[#7F8998]">{t.warning}</p>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-5 sm:px-7 sm:py-7 lg:px-10">
          <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="mb-1 flex items-center gap-2 text-xs text-[#8D97A6]">
                <span>StreamX</span><span>/</span><span>{t.demo}</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.title}</h1>
              <p className="mt-1 text-sm text-[#8D97A6]">{t.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-[#AAB2BF] sm:flex">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> PREVIEW ENVIRONMENT
              </div>
              <button type="button" onClick={onExit} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-xs font-semibold text-[#D5DAE2] transition hover:bg-white/[0.06]">
                <ArrowLeft className="h-4 w-4" /> {t.back}
              </button>
            </div>
          </header>

          <div className="mb-5 flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {navItems.map(({ id, label, Icon }) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${tab === id ? 'border-[#E5A93B]/30 bg-[#E5A93B]/10 text-[#F3C66F]' : 'border-white/10 text-[#9AA2B1]'}`}>
                <Icon className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <>
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {metrics.map(({ label, value, change, Icon, positive }) => (
                  <article key={label} className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5">
                    <div className="mb-5 flex items-center justify-between">
                      <span className="text-xs text-[#9AA2B1]">{label}</span>
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] text-[#E5B85E]"><Icon className="h-4 w-4" /></span>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <strong className="text-2xl font-semibold tabular-nums">{value}</strong>
                      <span className="mb-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-300">{positive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}{change}</span>
                    </div>
                    <p className="mt-2 text-[10px] text-[#687382]">{t.compared}</p>
                  </article>
                ))}
              </section>

              <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
                <article className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
                  <div className="mb-6 flex items-center justify-between">
                    <div><h2 className="font-semibold">{t.analytics}</h2><p className="mt-1 text-xs text-[#7F8998]">{t.last7}</p></div>
                    <span className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] text-[#9AA2B1]">DEMO DATA</span>
                  </div>
                  <div className="flex h-48 items-end gap-3 border-b border-white/[0.08] pb-2 sm:gap-5">
                    {performance.map((height, index) => (
                      <div key={index} className="flex h-full flex-1 flex-col justify-end gap-2">
                        <div className="w-full rounded-t-md bg-gradient-to-t from-[#A87926] to-[#E9BE67]" style={{ height: `${height}%` }} />
                        <span className="text-center text-[10px] text-[#667080]">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index]}</span>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
                  <h2 className="font-semibold">{t.distribution}</h2>
                  <p className="mt-1 text-xs text-[#7F8998]">{t.records}</p>
                  <div className="mt-6 space-y-5">
                    {[{ name: t.channels, count: 126, percent: 15 }, { name: t.movies, count: 842, percent: 68 }, { name: t.series, count: 214, percent: 38 }].map((item) => (
                      <div key={item.name}>
                        <div className="mb-2 flex justify-between text-xs"><span className="text-[#B8C0CB]">{item.name}</span><strong className="tabular-nums">{formatNumber(item.count, locale)}</strong></div>
                        <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-[#D6A84E]" style={{ width: `${item.percent}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </article>
              </section>

              <section className="mt-4 rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">{t.recent}</h2><button type="button" onClick={() => setTab('activity')} className="text-xs font-semibold text-[#E5B85E]">{t.viewAll}</button></div>
                <div className="space-y-3">
                  {demoActivity.slice(0, 3).map((entry) => (
                    <div key={entry.action} className="flex items-center gap-3 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-[#D9B15C]"><Activity className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1"><p className="truncate text-sm text-[#D9DEE6]">{entry.action}</p><p className="mt-1 text-[11px] text-[#707B8B]">{entry.actor}</p></div>
                      <span className="shrink-0 text-[10px] text-[#707B8B]">{entry.time}</span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === 'users' && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div><h2 className="font-semibold">{t.nav.users}</h2><p className="mt-1 text-xs text-[#7F8998]">{t.records}: 5</p></div>
                <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#080B10] px-3 py-2.5 sm:w-72"><Search className="h-4 w-4 text-[#7F8998]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#667080]" /></label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-start text-xs">
                  <thead className="text-[#748091]"><tr className="border-b border-white/[0.08]">{[t.user, t.role, t.plan, t.status, t.joined].map((heading) => <th key={heading} className="px-3 py-3 text-start font-medium">{heading}</th>)}</tr></thead>
                  <tbody>{filteredUsers.map((user) => (
                    <tr key={user.id} className="border-b border-white/[0.05] last:border-0">
                      <td className="px-3 py-4"><div className="font-semibold text-[#E5E9EF]">{lang === 'ar' ? user.name : `Demo user ${user.id.slice(-2)}`}</div><div className="mt-1 text-[10px] text-[#738092]">{user.email}</div></td>
                      <td className="px-3 py-4 text-[#AAB3C0]">{user.role === 'admin' ? t.admin : t.member}</td>
                      <td className="px-3 py-4 text-[#AAB3C0]">{user.plan === 'premium' ? t.premium : user.plan === 'starter' ? t.starter : t.trial}</td>
                      <td className="px-3 py-4">{renderStatus(user.status as 'activeStatus' | 'pending' | 'expired')}</td>
                      <td className="px-3 py-4 text-[#8792A2]">{user.joined}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {filteredUsers.length === 0 && <p className="py-10 text-center text-xs text-[#7F8998]">—</p>}
              </div>
            </section>
          )}

          {tab === 'content' && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
              <div className="mb-5"><h2 className="font-semibold">{t.nav.content}</h2><p className="mt-1 text-xs text-[#7F8998]">{t.records}</p></div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="text-[#748091]"><tr className="border-b border-white/[0.08]">{[t.contentTitle, t.type, t.country, t.status, t.updated].map((heading) => <th key={heading} className="px-3 py-3 text-start font-medium">{heading}</th>)}</tr></thead>
                  <tbody>{demoContent.map((item) => <tr key={item.title} className="border-b border-white/[0.05] last:border-0"><td className="px-3 py-4 font-semibold text-[#E5E9EF]">{item.title}</td><td className="px-3 py-4 text-[#AAB3C0]">{item.type === 'live' ? t.live : item.type === 'movie' ? t.movie : t.show}</td><td className="px-3 py-4 text-[#AAB3C0]">{item.region}</td><td className="px-3 py-4">{renderStatus(item.status as 'activeStatus' | 'pending')}</td><td className="px-3 py-4 text-[#8792A2]">{item.updated}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'subscriptions' && (
            <section className="grid gap-4 md:grid-cols-3">
              {[{ name: t.starter, price: '$4.99', count: 1480, devices: '1' }, { name: t.premium, price: '$9.99', count: 2180, devices: '3' }, { name: t.trial, price: '$0.00', count: 258, devices: '1' }].map((plan) => (
                <article key={plan.name} className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5">
                  <div className="mb-4 flex items-center justify-between"><span className="text-sm font-semibold">{plan.name}</span><CreditCard className="h-4 w-4 text-[#D6A84E]" /></div>
                  <strong className="text-3xl">{plan.price}</strong><div className="mt-1 text-[10px] text-[#768293]">USD / month · DEMO</div>
                  <div className="mt-6 flex justify-between border-t border-white/[0.07] pt-4 text-xs"><span className="text-[#8994A4]">{t.metrics.subscribers}</span><strong>{formatNumber(plan.count, locale)}</strong></div>
                  <div className="mt-3 flex justify-between text-xs"><span className="text-[#8994A4]">Devices</span><strong>{plan.devices}</strong></div>
                  <div className="mt-5">{renderStatus('activeStatus')}</div>
                </article>
              ))}
            </section>
          )}

          {tab === 'activity' && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#10141A] p-5 sm:p-6">
              <div className="mb-5"><h2 className="font-semibold">{t.nav.activity}</h2><p className="mt-1 text-xs text-[#7F8998]">{t.records}</p></div>
              <div className="space-y-4">{demoActivity.map((entry, index) => <div key={entry.action} className="flex gap-3 border-b border-white/[0.06] pb-4 last:border-0"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-[#D9B15C]">{index === 1 ? <CreditCard className="h-4 w-4" /> : index === 2 ? <Users className="h-4 w-4" /> : <Activity className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><p className="text-sm text-[#E0E5EC]">{entry.action}</p><p className="mt-1 text-[11px] text-[#778394]">{t.actor}: {entry.actor}</p></div><time className="shrink-0 text-[10px] text-[#778394]">{entry.time}</time></div>)}</div>
            </section>
          )}

          <footer className="mt-8 flex flex-col gap-2 border-t border-white/[0.08] pt-5 text-[10px] text-[#687382] sm:flex-row sm:items-center sm:justify-between">
            <span>{t.footer}</span><span className="inline-flex items-center gap-1.5"><Bell className="h-3 w-3" /> {t.readonly}</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
