import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Database,
  Film,
  Globe,
  KeyRound,
  LayoutDashboard,
  Plus,
  Radio,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/apiClient';
import type {
  ActivationCodeRecord,
  AuditLogEntry,
  MediaSource,
  SubscriptionRecord,
  UserProfile,
  UserRole,
} from '../types/streamx';
import { getLocalizedField } from '../utils/streamxLogic';

type AdminTab =
  | 'overview'
  | 'channels'
  | 'titles'
  | 'taxonomy'
  | 'plans'
  | 'codes'
  | 'users'
  | 'audit'
  | 'supply';

interface DashboardStats {
  registeredAccounts: number | null;
  activeSubscribers: number | null;
  liveChannels: number | null;
  titles: number | null;
  registeredStreamSources: number | null;
  activationVouchers: number | null;
  verifiedPayments: number | null;
  auditEvents: number | null;
}

function localDateInputValue(date = new Date()): string {
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 10);
}

interface PaymentEntry {
  id: string;
  userId: string;
  planId: string;
  provider: string;
  status: string;
  amount: number;
  currency: string;
  createdAt: number;
}

export function AdminConsole({ onExitAdmin }: { onExitAdmin: () => void }) {
  const { lang, t, user, profile, isAdmin, catalog, refreshCatalog } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [codes, setCodes] = useState<ActivationCodeRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [mediaSources, setMediaSources] = useState<MediaSource[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [supplyProviders, setSupplyProviders] = useState<Array<{ id: string; slug: string; display_name: string; provider_type: string; status: string; credential_configured: boolean; last_synced_at: string | null; last_sync_status: string; last_sync_error_code: string }>>([]);
  const [supplyRights, setSupplyRights] = useState<Array<{ id: string; target_type: string; target_id: string; territory_code: string; rights_status: string; provider_name: string; contract_reference: string; evidence_url: string }>>([]);
  const [supplyFixtures, setSupplyFixtures] = useState<Array<{ id: string; starts_at: string; status: string; home_score: number | null; away_score: number | null; competition_name: string | null; home_team: string; away_team: string }>>([]);
  const [supplySyncRuns, setSupplySyncRuns] = useState<Array<{ id: string; status: string; started_at: string; finished_at: string | null; records_seen: number; records_created: number; records_updated: number; records_skipped: number; error_code: string; provider_name: string }>>([]);
  const [supplyReadiness, setSupplyReadiness] = useState<{
    checkedAt: string;
    providers: { total: number; credentialsConfigured: number };
    sportsData: { providerRegistered: boolean; tokenConfigured: boolean; configurationComplete: boolean; connectivityTested: boolean };
    tmdb: { tokenConfigured: boolean; operatorFlagEnabled: boolean; searchEnabled: boolean; writtenCommercialPermissionMustBeVerifiedSeparately: boolean };
    playbackGateway: { configured: boolean; secretConfigured: boolean; publicApiOriginConfigured: boolean; allowedMediaHostCount: number };
    rights: { active: number; pending: number };
    metadata: { pendingReview: number; approved: number };
  } | null>(null);
  const [tmdbStagingItems, setTmdbStagingItems] = useState<Array<{ id: string; external_id: string; media_type: string; language: string; title: string; original_title: string; overview: string; release_date: string; review_status: string; review_notes: string }>>([]);
  const [tmdbSearch, setTmdbSearch] = useState({ query: '', mediaType: 'movie' as 'movie' | 'tv', language: 'en-US' });
  const [tmdbSearching, setTmdbSearching] = useState(false);
  const [newProvider, setNewProvider] = useState({ slug: '', displayName: '', providerType: 'sports_data', credentialEnvVar: '' });
  const [newRight, setNewRight] = useState({ providerId: '', targetType: 'movie', targetId: '', territoryCode: 'TR', contractReference: '', evidenceUrl: '' });
  const [sportsSyncRange, setSportsSyncRange] = useState({ startDate: localDateInputValue(), endDate: localDateInputValue() });
  const [sportsSyncing, setSportsSyncing] = useState(false);

  const perms = new Set(profile?.permissions || []);

  const [newChannel, setNewChannel] = useState({
    nameAr: '',
    nameEn: '',
    nameTr: '',
    countryId: 'tr',
    categoryId: 'news',
    streamType: 'hls' as 'hls' | 'dash',
    channelNumber: 110,
    licenseHolder: '',
    streamUrl: '',
    isFreePreview: false,
  });

  const [newTitle, setNewTitle] = useState({
    kind: 'movie' as 'movie' | 'series',
    titleAr: '',
    titleEn: '',
    titleTr: '',
    synopsisEn: '',
    releaseYear: 2026,
    durationMinutes: 95,
    countryId: 'tr',
    streamType: 'hls' as 'hls' | 'dash',
    licenseHolder: '',
    streamUrl: '',
    isFreePreview: false,
  });

  const [newCountry, setNewCountry] = useState({ id: '', code: '', nameAr: '', nameEn: '', nameTr: '' });
  const [newCategory, setNewCategory] = useState({
    id: '',
    nameAr: '',
    nameEn: '',
    nameTr: '',
    kind: 'all' as 'live' | 'movie' | 'series' | 'all',
  });

  const [newPlan, setNewPlan] = useState({
    nameAr: '',
    nameEn: '',
    nameTr: '',
    billingCycle: 'monthly' as 'monthly' | 'quarterly' | 'annual',
    priceUsd: 9.99,
    priceTry: 299,
    maxDevices: 3,
    maxQuality: '4K' as 'HD' | '4K',
  });

  const [codeForm, setCodeForm] = useState({
    planId: 'plan_cinema_4k_monthly',
    durationDays: 30,
  });
  const [lastPlainCode, setLastPlainCode] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/admin/dashboard');
      if (!res.ok) {
        const errBody = (await res.json()) as { error?: string };
        throw new Error(errBody.error || 'FORBIDDEN');
      }
      const data = (await res.json()) as {
        users: UserProfile[];
        codes: ActivationCodeRecord[];
        subscriptions: SubscriptionRecord[];
        payments: PaymentEntry[];
        auditLogs: AuditLogEntry[];
        mediaSources: MediaSource[];
        stats: DashboardStats;
      };
      setStats(data.stats || null);
      setUsers(data.users || []);
      setCodes(data.codes || []);
      setSubscriptions(data.subscriptions || []);
      setPayments(data.payments || []);
      setAuditLogs(data.auditLogs || []);
      setMediaSources(data.mediaSources || []);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (!user || !isAdmin) {
    return (
      <main className="min-h-screen bg-[#07080A] text-[#F4F5F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#101216] border border-white/10 rounded-2xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-[#E5A93B] mx-auto" aria-hidden="true" />
          <h1 className="text-xl font-bold">{t.admin.restrictedTitle}</h1>
          <p className="text-sm text-[#9AA2B1]">{t.admin.restrictedBody}</p>
          <button
            type="button"
            onClick={onExitAdmin}
            className="px-5 py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
          >
            {t.admin.backHome}
          </button>
        </div>
      </main>
    );
  }

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/channels', {
      method: 'POST',
      body: JSON.stringify(newChannel),
    });
    if (res.ok) {
      setNewChannel((p) => ({ ...p, nameAr: '', nameEn: '', nameTr: '', streamUrl: '' }));
      await Promise.all([refreshCatalog(), loadDashboard()]);
      setStatusMessage(`Saved channel ${newChannel.nameEn}`);
    }
  };

  const handleDeleteChannel = async (id: string) => {
    const res = await apiFetch(`/api/v1/admin/channels/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      await Promise.all([refreshCatalog(), loadDashboard()]);
    }
  };

  const handleCreateTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/titles', {
      method: 'POST',
      body: JSON.stringify(newTitle),
    });
    if (res.ok) {
      setNewTitle((p) => ({ ...p, titleAr: '', titleEn: '', titleTr: '', streamUrl: '' }));
      await Promise.all([refreshCatalog(), loadDashboard()]);
      setStatusMessage(`Saved ${newTitle.kind}: ${newTitle.titleEn}`);
    }
  };

  const handleDeleteTitle = async (id: string) => {
    const res = await apiFetch(`/api/v1/admin/titles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      await Promise.all([refreshCatalog(), loadDashboard()]);
    }
  };

  const handleCreateCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/countries', {
      method: 'POST',
      body: JSON.stringify(newCountry),
    });
    if (res.ok) {
      setNewCountry({ id: '', code: '', nameAr: '', nameEn: '', nameTr: '' });
      await refreshCatalog();
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/categories', {
      method: 'POST',
      body: JSON.stringify(newCategory),
    });
    if (res.ok) {
      setNewCategory({ id: '', nameAr: '', nameEn: '', nameTr: '', kind: 'all' });
      await refreshCatalog();
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/plans', {
      method: 'POST',
      body: JSON.stringify(newPlan),
    });
    if (res.ok) {
      setNewPlan((p) => ({ ...p, nameAr: '', nameEn: '', nameTr: '' }));
      await refreshCatalog();
    }
  };

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/codes', {
      method: 'POST',
      body: JSON.stringify(codeForm),
    });
    if (res.ok) {
      const data = (await res.json()) as { plainCode: string };
      setLastPlainCode(data.plainCode);
      await loadDashboard();
    }
  };

  const handleRevokeCode = async (codeHash: string) => {
    const res = await apiFetch(`/api/v1/admin/codes/${encodeURIComponent(codeHash)}/revoke`, {
      method: 'POST',
    });
    if (res.ok) await loadDashboard();
  };

  const handleUpdateUserAccess = async (
    targetUserId: string,
    patch: { role?: UserRole; status?: 'active' | 'suspended'; grantDays?: number; planId?: string },
  ) => {
    const res = await apiFetch(`/api/v1/admin/users/${encodeURIComponent(targetUserId)}/access`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) await loadDashboard();
  };

  const handleSendNotification = async (targetUserId: string) => {
    const res = await apiFetch('/api/v1/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({
        userId: targetUserId,
        titleAr: 'تحديث من إدارة StreamX',
        titleEn: 'StreamX Account Update',
        titleTr: 'StreamX Hesap Güncellemesi',
        bodyAr: 'تم تحديث صلاحيات حسابك وبث المحتوى المميز.',
        bodyEn: 'Your StreamX account permissions have been updated.',
        bodyTr: 'StreamX hesap izinleriniz güncellendi.',
        kind: 'billing',
      }),
    });
    if (res.ok) setStatusMessage('Notification delivered.');
  };

  const navTabs: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    show: boolean;
  }[] = [
    { id: 'overview', label: t.admin.tabs.overview, icon: LayoutDashboard, show: true },
    { id: 'channels', label: t.admin.tabs.channels, icon: Radio, show: perms.has('catalog:write') },
    { id: 'titles', label: t.admin.tabs.titles, icon: Film, show: perms.has('catalog:write') },
    { id: 'taxonomy', label: t.admin.tabs.taxonomy, icon: Globe, show: perms.has('catalog:write') },
    {
      id: 'plans',
      label: t.admin.tabs.plans,
      icon: Database,
      show: perms.has('plans:write') || perms.has('payments:read') || perms.has('subscriptions:manage'),
    },
    { id: 'codes', label: t.admin.tabs.codes, icon: KeyRound, show: perms.has('codes:manage') },
    { id: 'users', label: t.admin.tabs.users, icon: Users, show: perms.has('users:read') },
    { id: 'audit', label: t.admin.tabs.audit, icon: ShieldAlert, show: perms.has('audit:read') },
  ];

  navTabs.push({ id: 'supply', label: lang === 'ar' ? 'المزودون والحقوق والرياضة' : lang === 'tr' ? 'Sağlayıcılar ve Haklar' : 'Providers & Rights', icon: Database, show: perms.has('catalog:write') });

  const loadSupplyData = useCallback(async () => {
    try {
      const [providersRes, rightsRes, fixturesRes, runsRes, tmdbRes, readinessRes] = await Promise.all([
        apiFetch('/api/v1/admin/supply/providers'),
        apiFetch('/api/v1/admin/supply/rights'),
        apiFetch('/api/v1/admin/supply/sports/fixtures'),
        apiFetch('/api/v1/admin/supply/sports/sync-runs'),
        apiFetch('/api/v1/admin/supply/tmdb/catalog/staging?status=pending_review'),
        apiFetch('/api/v1/admin/supply/readiness'),
      ]);
      if (!providersRes.ok || !rightsRes.ok || !fixturesRes.ok || !runsRes.ok || !tmdbRes.ok || !readinessRes.ok) throw new Error('SUPPLY_DATA_LOAD_FAILED');
      const [providersData, rightsData, fixturesData, runsData, tmdbData, readinessData] = await Promise.all([
        providersRes.json(), rightsRes.json(), fixturesRes.json(), runsRes.json(), tmdbRes.json(), readinessRes.json(),
      ]);
      setSupplyProviders(providersData.providers || []);
      setSupplyRights(rightsData.rights || []);
      setSupplyFixtures(fixturesData.fixtures || []);
      setSupplySyncRuns(runsData.runs || []);
      setTmdbStagingItems(tmdbData.items || []);
      setSupplyReadiness(readinessData);
      if (!newRight.providerId && providersData.providers?.[0]?.id) setNewRight((current) => ({ ...current, providerId: providersData.providers[0].id }));
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'SUPPLY_DATA_LOAD_FAILED');
    }
  }, [newRight.providerId]);

  useEffect(() => {
    if (tab === 'supply') void loadSupplyData();
  }, [tab, loadSupplyData]);

  const handleValidateProvider = async (providerId: string) => {
    try {
      const response = await apiFetch(`/api/v1/admin/supply/providers/${providerId}/validate`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'PROVIDER_CONFIGURATION_CHECK_FAILED');
      setStatusMessage(data.credentialConfigured
        ? (lang === 'ar' ? 'مفتاح المزود موجود في الخادم. لم يتم اختبار الاتصال الخارجي بعد.' : 'Provider key exists on the server. External connectivity has not been tested yet.')
        : (lang === 'ar' ? `أضف المتغير ${data.requiredEnvVar || ''} إلى أسرار الخادم.` : `Add ${data.requiredEnvVar || 'the credential variable'} to server secrets.`));
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'PROVIDER_CONFIGURATION_CHECK_FAILED');
    }
  };

  const handleCreateProvider = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/v1/admin/supply/providers', { method: 'POST', body: JSON.stringify(newProvider) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'PROVIDER_CREATE_FAILED');
      setNewProvider({ slug: '', displayName: '', providerType: 'sports_data', credentialEnvVar: '' });
      setStatusMessage(lang === 'ar' ? 'تم تسجيل المزود. أضف مفتاحه في أسرار الخادم عند الحاجة.' : 'Provider registered. Add its key to server secrets when available.');
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'PROVIDER_CREATE_FAILED');
    }
  };

  const handleRegisterRights = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/v1/admin/supply/rights', { method: 'POST', body: JSON.stringify({ ...newRight, allowedPlatforms: ['web', 'android', 'android_tv'] }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'RIGHTS_REGISTER_FAILED');
      setNewRight((current) => ({ ...current, targetId: '', contractReference: '', evidenceUrl: '' }));
      setStatusMessage(lang === 'ar' ? 'سُجلت الحقوق بحالة معلّقة حتى مراجعة العقد.' : 'Rights registered as pending until contract review.');
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'RIGHTS_REGISTER_FAILED');
    }
  };

  const handleSportsSync = async (event: React.FormEvent) => {
    event.preventDefault();
    setSportsSyncing(true);
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/v1/admin/supply/sports/sync', { method: 'POST', body: JSON.stringify(sportsSyncRange) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'SPORTS_SYNC_FAILED');
      setStatusMessage(lang === 'ar'
        ? `انتهت المزامنة: ${data.recordsCreated} جديد، ${data.recordsUpdated} محدّث، ${data.recordsSkipped} متجاوز.${data.liveScoresWarning ? ` تعذّر تحديث النتائج المباشرة: ${data.liveScoresWarning}` : ''}`
        : `Sync finished: ${data.recordsCreated} created, ${data.recordsUpdated} updated, ${data.recordsSkipped} skipped.${data.liveScoresWarning ? ` Live-score update warning: ${data.liveScoresWarning}` : ''}`);
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'SPORTS_SYNC_FAILED');
    } finally {
      setSportsSyncing(false);
    }
  };

  const handleTmdbSearch = async (event: React.FormEvent) => {
    event.preventDefault();
    setTmdbSearching(true);
    setStatusMessage(null);
    try {
      const response = await apiFetch('/api/v1/admin/supply/tmdb/catalog/search', {
        method: 'POST',
        body: JSON.stringify({ ...tmdbSearch, page: 1 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'TMDB_CATALOG_SEARCH_FAILED');
      setStatusMessage(lang === 'ar'
        ? 'تم حفظ ' + data.recordsSeen + ' نتيجة كمسودات مراجعة. لم تُمنح أي حقوق بث.'
        : data.recordsSeen + ' results saved as review drafts. No playback rights were granted.');
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'TMDB_CATALOG_SEARCH_FAILED');
    } finally {
      setTmdbSearching(false);
    }
  };

  const handleTmdbReview = async (itemId: string, decision: 'approve' | 'reject') => {
    try {
      const response = await apiFetch('/api/v1/admin/supply/tmdb/catalog/staging/' + encodeURIComponent(itemId) + '/review', {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'TMDB_METADATA_REVIEW_FAILED');
      setStatusMessage(lang === 'ar'
        ? 'تمت مراجعة البيانات الوصفية فقط. المحتوى ما زال غير قابل للمشاهدة.'
        : 'Metadata reviewed only. This item is still not playable.');
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'TMDB_METADATA_REVIEW_FAILED');
    }
  };

  const handleApproveRights = async (rightsId: string, contractReference: string, evidenceUrl: string) => {
    try {
      const response = await apiFetch(`/api/v1/admin/supply/rights/${rightsId}/approve`, { method: 'POST', body: JSON.stringify({ contractReference, evidenceUrl }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'RIGHTS_APPROVAL_FAILED');
      setStatusMessage(lang === 'ar' ? 'تم اعتماد الحقوق بعد إرفاق دليل العقد.' : 'Rights approved with contract evidence.');
      await loadSupplyData();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'RIGHTS_APPROVAL_FAILED');
    }
  };

  const visibleTabs = navTabs.filter((n) => n.show);

  return (
    <div className="min-h-screen bg-[#07080A] text-[#F4F5F7] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 bg-[#101216] border-b lg:border-b-0 ltr:lg:border-r rtl:lg:border-l border-white/[0.08] p-5 flex flex-col justify-between gap-6 shrink-0">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-display text-lg font-bold text-[#F4F5F7] block">
                {t.admin.title}
              </span>
              <span className="text-[11px] font-mono-tabular uppercase text-[#E5A93B]">
                {profile?.role}
              </span>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              aria-label={t.admin.backHome}
              className="p-2 rounded-lg bg-[#171A21] border border-white/10 text-[#9AA2B1] hover:text-[#F4F5F7] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto sx-scrollbar-hide" aria-label="Admin sections">
            {visibleTabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#E5A93B] text-[#07080A] font-semibold'
                      : 'text-[#9AA2B1] hover:text-[#F4F5F7] hover:bg-[#171A21]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="text-xs text-[#9AA2B1] border-t border-white/[0.08] pt-4 truncate">
          {user.email}
        </div>
      </aside>

      <main className="flex-1 p-5 sm:p-8 max-w-6xl space-y-6 overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
          <h1 className="font-display text-2xl font-bold text-[#F4F5F7]">
            {visibleTabs.find((n) => n.id === tab)?.label}
          </h1>
        </div>

        {statusMessage && (
          <div className="p-3 rounded-lg bg-[#171A21] border border-emerald-500/40 text-sm text-emerald-300 flex items-center gap-2">
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {loading && <p className="text-sm text-[#9AA2B1]">Loading administrative records...</p>}

        {tab === 'overview' && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Registered Accounts', val: stats?.registeredAccounts ?? null },
              { label: 'Active Subscribers', val: stats?.activeSubscribers ?? null },
              { label: 'Live Channels', val: stats?.liveChannels ?? null },
              { label: 'Movies & Series', val: stats?.titles ?? null },
              { label: 'Registered Stream Sources', val: stats?.registeredStreamSources ?? null },
              { label: 'Activation Vouchers', val: stats?.activationVouchers ?? null },
              { label: 'Verified Payments', val: stats?.verifiedPayments ?? null },
              { label: 'Audit Events', val: stats?.auditEvents ?? null },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-[#101216] border border-white/[0.08] rounded-xl p-4 space-y-1"
              >
                <div className="text-xs text-[#9AA2B1]">{stat.label}</div>
                <div className="text-2xl font-bold font-mono-tabular text-[#F4F5F7]">{stat.val === null ? '—' : stat.val}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'channels' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateChannel}
              className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              <input
                type="text"
                required
                placeholder="Name (Arabic)"
                value={newChannel.nameAr}
                onChange={(e) => setNewChannel((p) => ({ ...p, nameAr: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Name (English)"
                value={newChannel.nameEn}
                onChange={(e) => setNewChannel((p) => ({ ...p, nameEn: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Name (Turkish)"
                value={newChannel.nameTr}
                onChange={(e) => setNewChannel((p) => ({ ...p, nameTr: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Rights / License Holder"
                value={newChannel.licenseHolder}
                onChange={(e) => setNewChannel((p) => ({ ...p, licenseHolder: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="url"
                placeholder="Protected Stream URL (https://...m3u8 or .mpd)"
                value={newChannel.streamUrl}
                onChange={(e) => setNewChannel((p) => ({ ...p, streamUrl: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={newChannel.countryId}
                  onChange={(e) => setNewChannel((p) => ({ ...p, countryId: e.target.value }))}
                  className="flex-1 bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                >
                  {catalog.countries.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameEn}
                    </option>
                  ))}
                </select>
                <select
                  value={newChannel.streamType}
                  onChange={(e) =>
                    setNewChannel((p) => ({ ...p, streamType: e.target.value as 'hls' | 'dash' }))
                  }
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="hls">HLS</option>
                  <option value="dash">DASH</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#9AA2B1]">
                <input
                  type="checkbox"
                  checked={newChannel.isFreePreview}
                  onChange={(e) => setNewChannel((p) => ({ ...p, isFreePreview: e.target.checked }))}
                />
                <span>Free Preview Stream</span>
              </label>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Save Channel</span>
              </button>
            </form>

            <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
              {catalog.channels.map((ch) => (
                <div key={ch.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-[#F4F5F7]">
                      CH {ch.channelNumber} ·{' '}
                      {getLocalizedField(ch as unknown as Record<string, unknown>, 'name', lang)}
                    </div>
                    <div className="text-xs text-[#9AA2B1]">
                      {ch.streamType.toUpperCase()} · {ch.licenseHolder}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteChannel(ch.id)}
                    aria-label={`Delete ${ch.nameEn}`}
                    className="p-2 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'titles' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateTitle}
              className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              <select
                value={newTitle.kind}
                onChange={(e) => setNewTitle((p) => ({ ...p, kind: e.target.value as 'movie' | 'series' }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              >
                <option value="movie">Movie</option>
                <option value="series">Series</option>
              </select>
              <input
                type="text"
                required
                placeholder="Title (Arabic)"
                value={newTitle.titleAr}
                onChange={(e) => setNewTitle((p) => ({ ...p, titleAr: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Title (English)"
                value={newTitle.titleEn}
                onChange={(e) => setNewTitle((p) => ({ ...p, titleEn: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Title (Turkish)"
                value={newTitle.titleTr}
                onChange={(e) => setNewTitle((p) => ({ ...p, titleTr: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="License Holder"
                value={newTitle.licenseHolder}
                onChange={(e) => setNewTitle((p) => ({ ...p, licenseHolder: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="url"
                placeholder="Protected Stream URL (https://...)"
                value={newTitle.streamUrl}
                onChange={(e) => setNewTitle((p) => ({ ...p, streamUrl: e.target.value }))}
                className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Save Title</span>
              </button>
            </form>

            <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
              {catalog.titles.map((title) => (
                <div key={title.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-[#F4F5F7]">
                      {getLocalizedField(title as unknown as Record<string, unknown>, 'title', lang)}
                    </div>
                    <div className="text-xs text-[#9AA2B1]">
                      {title.kind.toUpperCase()} · {title.releaseYear} · {title.licenseHolder}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTitle(title.id)}
                    aria-label={`Delete ${title.titleEn}`}
                    className="p-2 text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'taxonomy' && (
          <div className="grid md:grid-cols-2 gap-6">
            <form
              onSubmit={handleCreateCountry}
              className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-3"
            >
              <h2 className="text-base font-bold">Add Country</h2>
              <input
                type="text"
                required
                placeholder="ID (e.g. qa)"
                value={newCountry.id}
                onChange={(e) => setNewCountry((p) => ({ ...p, id: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="ISO Code (e.g. QA)"
                value={newCountry.code}
                onChange={(e) => setNewCountry((p) => ({ ...p, code: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Arabic Name"
                value={newCountry.nameAr}
                onChange={(e) => setNewCountry((p) => ({ ...p, nameAr: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="English Name"
                value={newCountry.nameEn}
                onChange={(e) => setNewCountry((p) => ({ ...p, nameEn: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Turkish Name"
                value={newCountry.nameTr}
                onChange={(e) => setNewCountry((p) => ({ ...p, nameTr: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg cursor-pointer"
              >
                Save Country
              </button>
            </form>

            <form
              onSubmit={handleCreateCategory}
              className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-3"
            >
              <h2 className="text-base font-bold">Add Category</h2>
              <input
                type="text"
                required
                placeholder="Slug (e.g. sci-fi)"
                value={newCategory.id}
                onChange={(e) => setNewCategory((p) => ({ ...p, id: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Arabic Name"
                value={newCategory.nameAr}
                onChange={(e) => setNewCategory((p) => ({ ...p, nameAr: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="English Name"
                value={newCategory.nameEn}
                onChange={(e) => setNewCategory((p) => ({ ...p, nameEn: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Turkish Name"
                value={newCategory.nameTr}
                onChange={(e) => setNewCategory((p) => ({ ...p, nameTr: e.target.value }))}
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              />
              <select
                value={newCategory.kind}
                onChange={(e) =>
                  setNewCategory((p) => ({
                    ...p,
                    kind: e.target.value as 'live' | 'movie' | 'series' | 'all',
                  }))
                }
                className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
              >
                <option value="all">All</option>
                <option value="live">Live TV</option>
                <option value="movie">Movies</option>
                <option value="series">Series</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg cursor-pointer"
              >
                Save Category
              </button>
            </form>
          </div>
        )}

        {tab === 'plans' && (
          <div className="space-y-6">
            {perms.has('plans:write') && (
              <form
                onSubmit={handleCreatePlan}
                className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 grid sm:grid-cols-3 gap-4"
              >
                <input
                  type="text"
                  required
                  placeholder="Plan Name (AR)"
                  value={newPlan.nameAr}
                  onChange={(e) => setNewPlan((p) => ({ ...p, nameAr: e.target.value }))}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Plan Name (EN)"
                  value={newPlan.nameEn}
                  onChange={(e) => setNewPlan((p) => ({ ...p, nameEn: e.target.value }))}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Plan Name (TR)"
                  value={newPlan.nameTr}
                  onChange={(e) => setNewPlan((p) => ({ ...p, nameTr: e.target.value }))}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                />
                <select
                  value={newPlan.billingCycle}
                  onChange={(e) =>
                    setNewPlan((p) => ({
                      ...p,
                      billingCycle: e.target.value as 'monthly' | 'quarterly' | 'annual',
                    }))
                  }
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="monthly">Monthly (30d)</option>
                  <option value="quarterly">Quarterly (90d)</option>
                  <option value="annual">Annual (365d)</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="USD Price"
                  value={newPlan.priceUsd}
                  onChange={(e) => setNewPlan((p) => ({ ...p, priceUsd: Number(e.target.value) }))}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular"
                />
                <input
                  type="number"
                  required
                  placeholder="TRY Price"
                  value={newPlan.priceTry}
                  onChange={(e) => setNewPlan((p) => ({ ...p, priceTry: Number(e.target.value) }))}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg cursor-pointer"
                >
                  Save Plan
                </button>
              </form>
            )}

            <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
              {subscriptions.length === 0 ? (
                <div className="p-4 text-sm text-[#9AA2B1]">No subscription ledger entries yet.</div>
              ) : (
                subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-4 flex items-center justify-between text-xs font-mono-tabular"
                  >
                    <span>
                      {sub.uid} · {sub.planId}
                    </span>
                    <span>
                      {sub.paymentProvider} · {sub.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'codes' && (
          <div className="space-y-6">
            <form
              onSubmit={handleGenerateCode}
              className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 flex flex-wrap items-end gap-4"
            >
              <label className="space-y-1 text-xs text-[#9AA2B1]">
                <span>Plan</span>
                <select
                  value={codeForm.planId}
                  onChange={(e) => setCodeForm((p) => ({ ...p, planId: e.target.value }))}
                  className="block bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm text-[#F4F5F7]"
                >
                  {catalog.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[#9AA2B1]">
                <span>Duration (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={730}
                  value={codeForm.durationDays}
                  onChange={(e) => setCodeForm((p) => ({ ...p, durationDays: Number(e.target.value) }))}
                  className="block w-28 bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono-tabular text-[#F4F5F7]"
                />
              </label>
              <button
                type="submit"
                className="px-5 py-2 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] cursor-pointer"
              >
                Generate Activation Code
              </button>
            </form>

            {lastPlainCode && (
              <div className="p-4 rounded-xl bg-[#171A21] border border-[#E5A93B] space-y-1">
                <div className="text-xs text-[#E5A93B]">
                  Copy this single-use code now (only SHA-256 hash is stored):
                </div>
                <div className="text-xl font-bold font-mono-tabular text-[#F4F5F7] select-all">
                  {lastPlainCode}
                </div>
              </div>
            )}

            <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
              {codes.map((c) => (
                <div
                  key={c.codeHash}
                  className="p-4 flex items-center justify-between gap-4 text-xs font-mono-tabular"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#F4F5F7]">{c.codePreview}</div>
                    <div className="text-[#9AA2B1]">
                      {c.planId} · {c.durationDays}d · {c.status}
                    </div>
                  </div>
                  {c.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeCode(c.codeHash)}
                      className="px-3 py-1.5 text-rose-300 border border-rose-400/30 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
            {users.map((u) => (
              <div key={u.uid} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-[#F4F5F7]">{u.email}</div>
                  <div className="text-xs text-[#9AA2B1] font-mono-tabular">
                    role: {u.role} · status: {u.subscriptionStatus} · devices: {u.maxDevices}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {perms.has('roles:manage') && (
                    <select
                      value={u.role}
                      onChange={(e) =>
                        void handleUpdateUserAccess(u.uid, { role: e.target.value as UserRole })
                      }
                      className="bg-[#07080A] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="user">user</option>
                      <option value="support">support</option>
                      <option value="content_manager">content_manager</option>
                      <option value="admin">admin</option>
                      <option value="super_admin">super_admin</option>
                    </select>
                  )}
                  {perms.has('subscriptions:manage') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateUserAccess(u.uid, {
                          grantDays: 30,
                          planId: 'plan_cinema_4k_monthly',
                        })
                      }
                      className="px-3 py-1.5 text-xs font-semibold bg-[#171A21] border border-white/10 rounded-lg hover:border-[#E5A93B] cursor-pointer"
                    >
                      +30d 4K Plan
                    </button>
                  )}
                  {perms.has('notifications:send') && (
                    <button
                      type="button"
                      onClick={() => void handleSendNotification(u.uid)}
                      className="px-3 py-1.5 text-xs text-[#E5A93B] bg-[#171A21] border border-white/10 rounded-lg cursor-pointer"
                    >
                      Notify
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'supply' && (
          <div className="space-y-6">
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{lang === 'ar' ? 'جاهزية المنصة ومصادر المحتوى' : lang === 'tr' ? 'Platform ve içerik hazırlığı' : 'Platform & content readiness'}</h2>
                  <p className="text-xs text-[#9AA2B1] mt-1">{lang === 'ar' ? 'حالة الإعدادات التقنية والحقوق المسجلة، دون كشف أي مفاتيح سرية.' : lang === 'tr' ? 'Gizli anahtarları göstermeden teknik yapılandırma ve kayıtlı hakların durumu.' : 'Technical configuration and registered-rights status without exposing secrets.'}</p>
                </div>
                {supplyReadiness?.checkedAt && <span className="text-[11px] text-[#9AA2B1]">{new Date(supplyReadiness.checkedAt).toLocaleString()}</span>}
              </div>
              <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="rounded-lg border border-white/10 p-3 space-y-1">
                  <div className="text-xs text-[#9AA2B1]">{lang === 'ar' ? 'بيانات المباريات' : lang === 'tr' ? 'Maç verileri' : 'Sports data'}</div>
                  <div className={supplyReadiness?.sportsData.configurationComplete ? 'text-sm text-emerald-300 font-semibold' : 'text-sm text-amber-300 font-semibold'}>{supplyReadiness?.sportsData.configurationComplete ? (lang === 'ar' ? 'المفتاح مضبوط؛ الاتصال لم يُختبر' : lang === 'tr' ? 'Kimlik bilgisi ayarlı; bağlantı test edilmedi' : 'Credential set; connection untested') : (lang === 'ar' ? 'يحتاج إعداد Sportmonks' : lang === 'tr' ? 'Sportmonks kurulumu gerekli' : 'Sportmonks setup needed')}</div>
                  <div className="text-[11px] text-[#9AA2B1]">{lang === 'ar' ? 'بيانات المباريات لا تمنح حقوق بث الفيديو.' : lang === 'tr' ? 'Maç verileri video yayın hakkı vermez.' : 'Sports data does not grant video broadcast rights.'}</div>
                </div>
                <div className="rounded-lg border border-white/10 p-3 space-y-1">
                  <div className="text-xs text-[#9AA2B1]">TMDB</div>
                  <div className={supplyReadiness?.tmdb.searchEnabled ? 'text-sm text-emerald-300 font-semibold' : 'text-sm text-amber-300 font-semibold'}>{supplyReadiness?.tmdb.searchEnabled ? (lang === 'ar' ? 'المفتاح والبوابة التقنية مفعّلان' : lang === 'tr' ? 'Teknik anahtar ve geçit etkin' : 'Technical gate enabled') : (lang === 'ar' ? 'الاستيراد متوقف' : lang === 'tr' ? 'İçe aktarma devre dışı' : 'Import disabled')}</div>
                  <div className="text-[11px] text-[#9AA2B1]">{lang === 'ar' ? 'يجب التحقق من الإذن التجاري المكتوب بصورة مستقلة؛ المفتاح والبوابة لا يثبتان الترخيص.' : lang === 'tr' ? 'Yazılı ticari izin ayrıca doğrulanmalıdır; anahtar ve işaret lisans kanıtı değildir.' : 'Written commercial permission must be verified separately; a token and flag are not a licence.'}</div>
                </div>
                <div className="rounded-lg border border-white/10 p-3 space-y-1">
                  <div className="text-xs text-[#9AA2B1]">{lang === 'ar' ? 'بوابة البث الآمن' : lang === 'tr' ? 'Güvenli yayın geçidi' : 'Secure playback gateway'}</div>
                  <div className={supplyReadiness?.playbackGateway.configured ? 'text-sm text-emerald-300 font-semibold' : 'text-sm text-amber-300 font-semibold'}>{supplyReadiness?.playbackGateway.configured ? (lang === 'ar' ? 'الإعدادات مكتملة' : lang === 'tr' ? 'Ortam yapılandırıldı' : 'Environment configured') : (lang === 'ar' ? 'تحتاج إعداد الخادم' : lang === 'tr' ? 'API ortamı gerekli' : 'API environment needed')}</div>
                  <div className="text-[11px] text-[#9AA2B1]">{lang === 'ar' ? 'النطاقات المسموحة: ' : lang === 'tr' ? 'İzinli medya alan adları: ' : 'Allowed media hosts: '}{supplyReadiness?.playbackGateway.allowedMediaHostCount ?? '—'}</div>
                </div>
                <div className="rounded-lg border border-white/10 p-3 space-y-1">
                  <div className="text-xs text-[#9AA2B1]">{lang === 'ar' ? 'حقوق المحتوى النشطة' : lang === 'tr' ? 'Etkin içerik hakları' : 'Active content rights'}</div>
                  <div className="text-sm font-semibold">{supplyReadiness?.rights.active ?? '—'}</div>
                  <div className="text-[11px] text-[#9AA2B1]">{lang === 'ar' ? 'قيد المراجعة: ' : lang === 'tr' ? 'İnceleme bekliyor: ' : 'Pending review: '}{supplyReadiness?.rights.pending ?? '—'}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#9AA2B1]">
                <span>{lang === 'ar' ? 'المزودون المسجلون: ' : lang === 'tr' ? 'Sağlayıcılar: ' : 'Providers: '}{supplyReadiness?.providers.total ?? '—'}</span>
                <span>{lang === 'ar' ? 'مفاتيح مزودين مضبوطة: ' : lang === 'tr' ? 'Yapılandırılmış kimlik bilgileri: ' : 'Credentials configured: '}{supplyReadiness?.providers.credentialsConfigured ?? '—'}</span>
                <span>{lang === 'ar' ? 'مسودات TMDB: ' : lang === 'tr' ? 'TMDB taslakları: ' : 'TMDB drafts: '}{supplyReadiness?.metadata.pendingReview ?? '—'}</span>
                <span>{lang === 'ar' ? 'بيانات وصفية معتمدة: ' : lang === 'tr' ? 'İncelenen üst veriler: ' : 'Metadata reviewed: '}{supplyReadiness?.metadata.approved ?? '—'}</span>
              </div>
            </section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-4">
              <div><h2 className="font-semibold">{lang === 'ar' ? 'تسجيل مزود محتوى أو بيانات' : lang === 'tr' ? 'İçerik veya veri sağlayıcısı kaydet' : 'Register a content or data provider'}</h2><p className="text-xs text-[#9AA2B1] mt-1">{lang === 'ar' ? 'لا تحفظ مفاتيح API هنا. ضعها في متغيرات بيئة الخادم فقط.' : lang === 'tr' ? 'API anahtarları burada saklanmaz. Yalnızca sunucu ortam değişkenlerinde yapılandırın.' : 'API keys are never stored here. Configure them only as server environment variables.'}</p></div>
              <form onSubmit={handleCreateProvider} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input required value={newProvider.slug} onChange={(e) => setNewProvider({ ...newProvider, slug: e.target.value })} placeholder="provider-slug" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <input required value={newProvider.displayName} onChange={(e) => setNewProvider({ ...newProvider, displayName: e.target.value })} placeholder={lang === 'ar' ? 'اسم المزود' : 'Provider display name'} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <select value={newProvider.providerType} onChange={(e) => setNewProvider({ ...newProvider, providerType: e.target.value })} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"><option value="sports_data">Sports data</option><option value="metadata">Metadata</option><option value="streaming">Streaming / CDN</option><option value="hybrid">Hybrid</option></select>
                <input value={newProvider.credentialEnvVar} onChange={(e) => setNewProvider({ ...newProvider, credentialEnvVar: e.target.value.toUpperCase() })} placeholder="API_KEY_ENV_VAR (optional)" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <button type="submit" className="md:col-span-2 justify-self-start px-4 py-2 bg-[#E5A93B] text-[#07080A] rounded-lg text-sm font-bold">{lang === 'ar' ? 'تسجيل المزود' : lang === 'tr' ? 'Sağlayıcıyı kaydet' : 'Register provider'}</button>
              </form>
              <div className="grid sm:grid-cols-2 gap-3">{supplyProviders.map((provider) => <div key={provider.id} className="rounded-lg border border-white/10 p-3 text-sm"><div className="font-semibold">{provider.display_name}</div><div className="text-xs text-[#9AA2B1]">{provider.slug} · {provider.provider_type}</div><div className="mt-2 text-xs">{provider.status} · {provider.credential_configured ? 'Credential configured' : 'Credential missing'}</div><div className="mt-1 text-[11px] text-[#9AA2B1]">{lang === 'ar' ? 'آخر مزامنة' : 'Last sync'}: {provider.last_synced_at ? new Date(provider.last_synced_at).toLocaleString() : '—'} · {provider.last_sync_status}{provider.last_sync_error_code ? ` · ${provider.last_sync_error_code}` : ''}</div><button type="button" onClick={() => void handleValidateProvider(provider.id)} className="mt-3 px-3 py-1.5 rounded-md border border-white/10 text-xs hover:border-[#E5A93B]">{lang === 'ar' ? 'فحص إعداد المفتاح' : lang === 'tr' ? 'Anahtar yapılandırmasını kontrol et' : 'Check key configuration'}</button></div>)}</div>
            </section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-4">
              <div>
                <h2 className="font-semibold">{lang === 'ar' ? 'استيراد بيانات الأفلام والمسلسلات (TMDB)' : 'Import movie & series metadata (TMDB)'}</h2>
                <p className="text-xs text-[#9AA2B1] mt-1">
                  {lang === 'ar'
                    ? 'يتطلب إذن الاستخدام التجاري المكتوب أولاً، ثم TMDB_BEARER_TOKEN وTMDB_COMMERCIAL_APPROVED=true في بيئة الخادم. الموافقة هنا تخص البيانات الوصفية فقط ولا تمنح حقوق عرض أو بث.'
                    : 'Written commercial permission is required first, then TMDB_BEARER_TOKEN and TMDB_COMMERCIAL_APPROVED=true in the API environment. Approval here covers metadata review only, never distribution or playback rights.'}
                </p>
              </div>
              <form onSubmit={handleTmdbSearch} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={tmdbSearch.query}
                  onChange={(event) => setTmdbSearch({ ...tmdbSearch, query: event.target.value })}
                  placeholder={lang === 'ar' ? 'ابحث عن فيلم أو مسلسل' : 'Search for a movie or series'}
                  className="md:col-span-2 bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                />
                <select
                  value={tmdbSearch.mediaType}
                  onChange={(event) => setTmdbSearch({ ...tmdbSearch, mediaType: event.target.value as 'movie' | 'tv' })}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="movie">Movies</option>
                  <option value="tv">TV series</option>
                </select>
                <select
                  value={tmdbSearch.language}
                  onChange={(event) => setTmdbSearch({ ...tmdbSearch, language: event.target.value })}
                  className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="en-US">English</option>
                  <option value="ar-SA">العربية</option>
                  <option value="tr-TR">Türkçe</option>
                </select>
                <button
                  type="submit"
                  disabled={tmdbSearching || tmdbSearch.query.trim().length < 2}
                  className="md:col-span-2 justify-self-start px-4 py-2 bg-[#E5A93B] text-[#07080A] rounded-lg text-sm font-bold disabled:opacity-50"
                >
                  {tmdbSearching ? (lang === 'ar' ? 'جارٍ البحث…' : 'Searching…') : (lang === 'ar' ? 'بحث وحفظ كمسودات' : 'Search & save drafts')}
                </button>
              </form>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">{lang === 'ar' ? 'مسودات بانتظار المراجعة' : 'Metadata drafts awaiting review'} ({tmdbStagingItems.length})</h3>
                {tmdbStagingItems.length === 0 ? (
                  <p className="text-sm text-[#9AA2B1]">{lang === 'ar' ? 'لا توجد مسودات حاليًا. الاستيراد معطل حتى استكمال اعتماد TMDB التجاري.' : 'No drafts yet. Import remains disabled until TMDB commercial approval is obtained.'}</p>
                ) : tmdbStagingItems.map((item) => (
                  <article key={item.id} className="rounded-lg border border-white/10 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm">{item.title} <span className="text-xs text-[#9AA2B1]">· {item.media_type} · {item.release_date || '—'}</span></div>
                      <span className="text-xs text-[#E5A93B]">{item.review_status}</span>
                    </div>
                    <p className="text-xs text-[#9AA2B1]">{item.overview.slice(0, 260)}{item.overview.length > 260 ? '…' : ''}</p>
                    <p className="text-[11px] text-[#9AA2B1]">TMDB ID: {item.external_id} · {item.language}</p>
                    {perms.has('roles:manage') && item.review_status === 'pending_review' && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => void handleTmdbReview(item.id, 'approve')} className="px-3 py-1.5 bg-[#E5A93B] text-[#07080A] rounded-md text-xs font-semibold">{lang === 'ar' ? 'اعتماد البيانات' : 'Approve metadata'}</button>
                        <button type="button" onClick={() => void handleTmdbReview(item.id, 'reject')} className="px-3 py-1.5 border border-white/15 rounded-md text-xs">{lang === 'ar' ? 'رفض' : 'Reject'}</button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              <p className="text-[11px] text-amber-300/80">
                {lang === 'ar'
                  ? 'تنبيه: اعتماد المسودة لا ينشئ فيلمًا أو مسلسلًا في كتالوج المشاهدة، ولا يعتمد عقد الحقوق، ولا يربط رابط فيديو.'
                  : 'Important: approving a draft does not create a playable title, approve a rights contract, or attach a video source.'}
              </p>
            </section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-4">
              <div><h2 className="font-semibold">{lang === 'ar' ? 'تسجيل حقوق العرض' : 'Register distribution rights'}</h2><p className="text-xs text-[#9AA2B1] mt-1">{lang === 'ar' ? 'تبدأ الحقوق معلّقة ولا تصبح فعالة إلا بعد إضافة مرجع العقد ورابط الدليل.' : 'Rights start pending and require a contract reference and evidence URL before activation.'}</p></div>
              <form onSubmit={handleRegisterRights} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select required value={newRight.providerId} onChange={(e) => setNewRight({ ...newRight, providerId: e.target.value })} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"><option value="">Select provider</option>{supplyProviders.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select>
                <select value={newRight.targetType} onChange={(e) => setNewRight({ ...newRight, targetType: e.target.value })} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm"><option value="movie">Movie</option><option value="series">Series</option><option value="episode">Episode</option><option value="channel">Channel</option><option value="sports_event">Sports event</option></select>
                <input required value={newRight.targetId} onChange={(e) => setNewRight({ ...newRight, targetId: e.target.value })} placeholder="Internal content ID" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <input required value={newRight.territoryCode} onChange={(e) => setNewRight({ ...newRight, territoryCode: e.target.value.toUpperCase() })} placeholder="Territory code (TR)" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <input value={newRight.contractReference} onChange={(e) => setNewRight({ ...newRight, contractReference: e.target.value })} placeholder="Contract reference (optional until review)" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <input value={newRight.evidenceUrl} onChange={(e) => setNewRight({ ...newRight, evidenceUrl: e.target.value })} placeholder="Evidence URL (optional until review)" className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm" />
                <button type="submit" disabled={!newRight.providerId} className="md:col-span-2 justify-self-start px-4 py-2 bg-[#E5A93B] text-[#07080A] rounded-lg text-sm font-bold disabled:opacity-40">{lang === 'ar' ? 'إضافة سجل حقوق معلّق' : 'Add pending rights record'}</button>
              </form>
              <div className="space-y-2">{supplyRights.map((right) => <div key={right.id} className="rounded-lg border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"><div><div className="font-semibold">{right.target_type}: {right.target_id} · {right.territory_code}</div><div className="text-[#9AA2B1]">{right.provider_name} · {right.rights_status}</div></div>{perms.has('roles:manage') && right.rights_status === 'pending' && right.contract_reference && right.evidence_url && <button type="button" onClick={() => void handleApproveRights(right.id, right.contract_reference, right.evidence_url)} className="px-3 py-1.5 bg-[#E5A93B] text-[#07080A] rounded-md font-semibold">Approve evidence</button>}</div>)}</div>
            </section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-4">
              <div><h2 className="font-semibold">{lang === 'ar' ? 'استيراد المباريات من Sportmonks' : 'Import fixtures from Sportmonks'}</h2><p className="text-xs text-[#9AA2B1] mt-1">{lang === 'ar' ? 'تم تسجيل Sportmonks مسبقًا. أضف SPORTMONKS_TOKEN إلى متغيرات بيئة خدمة API على Render قبل المزامنة. الحد الأقصى 31 يومًا لكل عملية.' : 'Sportmonks is pre-registered. Set SPORTMONKS_TOKEN in the Render API service environment before syncing. Maximum 31 days per sync.'}</p></div>
              <form onSubmit={handleSportsSync} className="flex flex-wrap items-end gap-3">
                <label className="grid gap-1 text-xs text-[#9AA2B1]">{lang === 'ar' ? 'من تاريخ' : 'Start date'}<input type="date" required value={sportsSyncRange.startDate} onChange={(e) => setSportsSyncRange({ ...sportsSyncRange, startDate: e.target.value })} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm text-white" /></label>
                <label className="grid gap-1 text-xs text-[#9AA2B1]">{lang === 'ar' ? 'إلى تاريخ' : 'End date'}<input type="date" required value={sportsSyncRange.endDate} onChange={(e) => setSportsSyncRange({ ...sportsSyncRange, endDate: e.target.value })} className="bg-[#07080A] border border-white/10 rounded-lg px-3 py-2 text-sm text-white" /></label>
                <button type="submit" disabled={sportsSyncing} className="px-4 py-2 bg-[#E5A93B] text-[#07080A] rounded-lg text-sm font-bold disabled:opacity-50">{sportsSyncing ? (lang === 'ar' ? 'جارٍ الاستيراد…' : 'Syncing…') : (lang === 'ar' ? 'استيراد المباريات' : 'Import fixtures')}</button>
              </form>
            </section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-3"><h2 className="font-semibold">{lang === 'ar' ? 'سجل مزامنة البيانات الرياضية' : 'Sports data synchronization history'}</h2>{supplySyncRuns.length === 0 ? <p className="text-sm text-[#9AA2B1]">{lang === 'ar' ? 'لم تبدأ أي مزامنة بعد.' : 'No synchronization runs yet.'}</p> : supplySyncRuns.map((run) => <div key={run.id} className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-3 text-xs"><div><div className="font-semibold">{run.provider_name} · {run.status}</div><div className="text-[#9AA2B1]">{new Date(run.started_at).toLocaleString()} · {run.records_seen} {lang === 'ar' ? 'سجل' : 'records'}</div></div><div className="text-[#9AA2B1] text-right">+{run.records_created} / ↻{run.records_updated} / {run.records_skipped} · {run.error_code || '—'}</div></div>)}</section>
            <section className="bg-[#101216] border border-white/[0.08] rounded-xl p-5 space-y-3"><h2 className="font-semibold">{lang === 'ar' ? 'المباريات والنتائج' : 'Sports fixtures & results'}</h2><p className="text-xs text-[#9AA2B1]">{lang === 'ar' ? 'بيانات المباريات منفصلة عن حقوق بث الفيديو.' : 'Fixture data is separate from live video broadcast rights.'}</p>{supplyFixtures.length === 0 ? <p className="text-sm text-[#9AA2B1]">{lang === 'ar' ? 'لا توجد مباريات مستوردة بعد. يلزم ربط مزود بيانات رياضية.' : 'No fixtures imported yet. A sports-data provider must be connected.'}</p> : supplyFixtures.map((fixture) => <div key={fixture.id} className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-3 text-sm"><span>{fixture.home_team} – {fixture.away_team}</span><span className="font-mono-tabular">{fixture.home_score ?? '—'} : {fixture.away_score ?? '—'} · {fixture.status}</span></div>)}</section>
          </div>
        )}

        {tab === 'audit' && (
          <div className="bg-[#101216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.07]">
            {auditLogs.length === 0 ? (
              <div className="p-4 text-sm text-[#9AA2B1]">No audit events logged yet.</div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-mono-tabular font-semibold text-[#F4F5F7]">
                      {log.action} · {log.targetType}/{log.targetId}
                    </div>
                    <div className="text-[#9AA2B1]">{log.details}</div>
                  </div>
                  <div className="text-[#9AA2B1] font-mono-tabular">{log.actorEmail}</div>
                </div>
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}
