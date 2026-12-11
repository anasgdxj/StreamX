import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase';
import { apiFetch, getMemorySessionToken, setMemorySessionToken } from '../lib/apiClient';
import { TRANSLATIONS, type TranslationDict } from '../data/i18n';
import type {
  Category,
  Channel,
  ContentKind,
  Country,
  DeviceSession,
  EpgProgram,
  FavoriteItem,
  LanguageCode,
  Plan,
  SubscriptionRecord,
  Title,
  UserNotification,
  UserProfile,
  WatchHistoryItem,
} from '../types/streamx';
import { detectBrowserDeviceInfo, isSubscriptionActive } from '../utils/streamxLogic';

export interface StreamXAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export interface SessionInfo {
  id: string;
  deviceId: string;
  ipAddress: string;
  isCurrent: boolean;
  expiresAt: number;
  createdAt: number;
}

interface CatalogState {
  countries: Country[];
  categories: Category[];
  plans: Plan[];
  channels: Channel[];
  titles: Title[];
}

interface AppContextValue {
  lang: LanguageCode;
  setLang: (next: LanguageCode) => void;
  t: TranslationDict;
  currency: 'TRY' | 'USD' | 'EUR';
  setCurrency: (c: 'TRY' | 'USD' | 'EUR') => void;
  authReady: boolean;
  user: StreamXAuthUser | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  hasActiveSub: boolean;
  catalog: CatalogState;
  catalogLoading: boolean;
  catalogError: string | null;
  epgSchedules: Record<string, EpgProgram[]>;
  lastChannelId: string | null;
  saveLastChannel: (channelId: string) => Promise<void>;
  refreshCatalog: () => Promise<void>;
  refreshUserState: () => Promise<void>;
  favorites: FavoriteItem[];
  favoriteIds: Set<string>;
  toggleFavorite: (itemId: string, itemType: ContentKind) => Promise<void>;
  watchHistory: WatchHistoryItem[];
  recordWatchProgress: (entry: Omit<WatchHistoryItem, 'updatedAt'>) => Promise<void>;
  devices: DeviceSession[];
  unlinkDevice: (deviceId: string) => Promise<void>;
  notifications: UserNotification[];
  unreadCount: number;
  readNotification: (id: string) => Promise<void>;
  subscriptions: SubscriptionRecord[];
  sessions: SessionInfo[];
  revokeSession: (sessionId: string) => Promise<void>;
  currentDeviceId: string;
  stripeConfigured: boolean;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signIn: () => Promise<void>;
  signInWithGoogleAccount: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<{ devVerificationToken?: string }>;
  verifyEmailToken: (token: string) => Promise<void>;
  resendVerificationEmail: (email: string) => Promise<{ devVerificationToken?: string }>;
  requestPasswordReset: (email: string) => Promise<{ devResetToken?: string }>;
  confirmPasswordReset: (token: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);
const LANG_STORAGE_KEY = 'streamx_lang';
const LAST_CHANNEL_KEY = 'streamx_last_channel';

const EMPTY_CATALOG: CatalogState = {
  countries: [],
  categories: [],
  plans: [],
  channels: [],
  titles: [],
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>(() => {
    if (typeof window === 'undefined') return 'ar';
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'ar' || saved === 'en' || saved === 'tr') return saved;
    return 'ar';
  });

  const [currency, setCurrency] = useState<'TRY' | 'USD' | 'EUR'>(() =>
    lang === 'tr' ? 'TRY' : 'USD',
  );
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [user, setUser] = useState<StreamXAuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState(false);

  const [catalog, setCatalog] = useState<CatalogState>(EMPTY_CATALOG);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [epgSchedules, setEpgSchedules] = useState<Record<string, EpgProgram[]>>({});
  const [lastChannelId, setLastChannelId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(LAST_CHANNEL_KEY);
    } catch {
      return null;
    }
  });

  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);

  const deviceInfo = detectBrowserDeviceInfo();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage failure
    }
  }, [lang]);

  const refreshCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const [catRes, epgRes, healthRes] = await Promise.all([
        apiFetch('/api/v1/catalog'),
        apiFetch('/api/v1/channels/epg').catch(() => null),
        apiFetch('/api/v1/health').catch(() => null),
      ]);
      if (!catRes.ok) {
        throw new Error(`CATALOG_HTTP_${catRes.status}`);
      }
      const data = (await catRes.json()) as Partial<CatalogState>;
      setCatalog({
        countries: Array.isArray(data.countries) ? data.countries : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        plans: Array.isArray(data.plans) ? data.plans : [],
        channels: Array.isArray(data.channels) ? data.channels : [],
        titles: Array.isArray(data.titles) ? data.titles : [],
      });

      if (epgRes && epgRes.ok) {
        const epgPayload = (await epgRes.json()) as { channels?: Record<string, EpgProgram[]> };
        if (epgPayload.channels) {
          setEpgSchedules(epgPayload.channels);
        }
      }

      if (healthRes && healthRes.ok) {
        const h = (await healthRes.json()) as { stripeConfigured?: boolean };
        setStripeConfigured(Boolean(h.stripeConfigured));
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'CATALOG_LOAD_FAILED');
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  const clearAuthenticatedState = useCallback(() => {
    setUser(null);
    setProfile(null);
    setIsAdmin(false);
    setFavorites([]);
    setWatchHistory([]);
    setDevices([]);
    setNotifications([]);
    setSubscriptions([]);
    setSessions([]);
  }, []);

  const refreshUserState = useCallback(async () => {
    const hasSession = Boolean(getMemorySessionToken()) || Boolean(auth.currentUser);
    if (!hasSession) {
      clearAuthenticatedState();
      return;
    }

    try {
      const meRes = await apiFetch('/api/v1/auth/me');
      if (!meRes.ok) {
        if (meRes.status === 401) {
          setMemorySessionToken(null);
          clearAuthenticatedState();
        }
        return;
      }

      const me = (await meRes.json()) as {
        uid: string;
        email: string;
        emailVerified: boolean;
        displayName: string;
        photoURL: string;
        role: UserProfile['role'];
        permissions: string[];
        isAdmin: boolean;
        preferredLang: LanguageCode;
        preferredCurrency: 'USD' | 'TRY' | 'EUR';
        lastChannelId?: string | null;
        subscriptionStatus: UserProfile['subscriptionStatus'];
        subscriptionPlanId: string | null;
        activeSubscriptionId: string | null;
        subscriptionExpiresAt: number | null;
        maxDevices: number;
      };

      setUser({
        uid: me.uid,
        email: me.email,
        displayName: me.displayName,
      });
      setIsAdmin(Boolean(me.isAdmin));
      setProfile({
        uid: me.uid,
        email: me.email,
        emailVerified: me.emailVerified,
        displayName: me.displayName,
        photoURL: me.photoURL,
        role: me.role,
        permissions: me.permissions,
        preferredLang: me.preferredLang,
        preferredCurrency: me.preferredCurrency,
        lastChannelId: me.lastChannelId ?? null,
        subscriptionStatus: me.subscriptionStatus,
        subscriptionPlanId: me.subscriptionPlanId ?? undefined,
        activeSubscriptionId: me.activeSubscriptionId ?? undefined,
        subscriptionExpiresAt: me.subscriptionExpiresAt,
        maxDevices: me.maxDevices,
      });
      if (me.lastChannelId) {
        setLastChannelId(me.lastChannelId);
      }

      await apiFetch('/api/v1/account/devices/register', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: deviceInfo.deviceId,
          deviceName: deviceInfo.deviceName,
          platform: deviceInfo.platform,
        }),
      });

      const [overviewRes, sessionsRes] = await Promise.all([
        apiFetch('/api/v1/account/overview'),
        apiFetch('/api/v1/auth/sessions'),
      ]);

      if (overviewRes.ok) {
        const ov = (await overviewRes.json()) as {
          lastChannelId?: string | null;
          devices: DeviceSession[];
          favorites: FavoriteItem[];
          watchHistory: WatchHistoryItem[];
          notifications: UserNotification[];
          subscriptions: SubscriptionRecord[];
        };
        if (ov.lastChannelId) setLastChannelId(ov.lastChannelId);
        setDevices(ov.devices || []);
        setFavorites(ov.favorites || []);
        setWatchHistory(ov.watchHistory || []);
        setNotifications(ov.notifications || []);
        setSubscriptions(ov.subscriptions || []);
      }

      if (sessionsRes.ok) {
        const sr = (await sessionsRes.json()) as { sessions: SessionInfo[] };
        setSessions(sr.sessions || []);
      }
    } catch (err) {
      console.error('Failed to sync backend user state:', err);
    }
  }, [clearAuthenticatedState, deviceInfo.deviceId, deviceInfo.deviceName, deviceInfo.platform]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        setMemorySessionToken(null);
        await refreshUserState();
      } else if (!getMemorySessionToken()) {
        clearAuthenticatedState();
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [clearAuthenticatedState, refreshUserState]);

  const setLang = useCallback(
    (next: LanguageCode) => {
      setLangState(next);
      if (next === 'tr') setCurrency('TRY');
      if (user) {
        void apiFetch('/api/v1/account/profile', {
          method: 'PATCH',
          body: JSON.stringify({ preferredLang: next }),
        });
      }
    },
    [user],
  );

  const openAuthModal = useCallback(() => setAuthModalOpen(true), []);
  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  const signIn = useCallback(async () => {
    setAuthModalOpen(true);
  }, []);

  const signInWithGoogleAccount = useCallback(async () => {
    await signInWithGoogle();
    await refreshUserState();
  }, [refreshUserState]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          deviceId: deviceInfo.deviceId,
          deviceName: deviceInfo.deviceName,
          platform: deviceInfo.platform,
        }),
      });
      const body = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !body.token) {
        throw new Error(body.error || 'LOGIN_FAILED');
      }
      setMemorySessionToken(body.token);
      await refreshUserState();
    },
    [deviceInfo.deviceId, deviceInfo.deviceName, deviceInfo.platform, refreshUserState],
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const res = await apiFetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName, preferredLang: lang }),
      });
      const body = (await res.json()) as { error?: string; devVerificationToken?: string };
      if (!res.ok) {
        throw new Error(body.error || 'REGISTRATION_FAILED');
      }
      return { devVerificationToken: body.devVerificationToken };
    },
    [lang],
  );

  const verifyEmailToken = useCallback(async (token: string) => {
    const res = await apiFetch('/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(body.error || 'VERIFICATION_FAILED');
    }
  }, []);

  const resendVerificationEmail = useCallback(async (email: string) => {
    const res = await apiFetch('/api/v1/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const body = (await res.json()) as { error?: string; devVerificationToken?: string };
    if (!res.ok) {
      throw new Error(body.error || 'EMAIL_DELIVERY_UNAVAILABLE');
    }
    return { devVerificationToken: body.devVerificationToken };
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    const res = await apiFetch('/api/v1/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const body = (await res.json()) as { error?: string; devResetToken?: string };
    if (!res.ok) {
      throw new Error(body.error || 'RESET_REQUEST_FAILED');
    }
    return { devResetToken: body.devResetToken };
  }, []);

  const confirmPasswordReset = useCallback(async (token: string, newPassword: string) => {
    const res = await apiFetch('/api/v1/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(body.error || 'PASSWORD_RESET_FAILED');
    }
  }, []);

  const signOut = useCallback(async () => {
    if (getMemorySessionToken()) {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
      setMemorySessionToken(null);
    }
    if (auth.currentUser) {
      await logOut();
    }
    clearAuthenticatedState();
  }, [clearAuthenticatedState]);

  const toggleFavorite = useCallback(
    async (itemId: string, itemType: ContentKind) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      const res = await apiFetch('/api/v1/account/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ itemId, itemType }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { saved: boolean };
      setFavorites((prev) =>
        data.saved
          ? [...prev.filter((f) => f.itemId !== itemId), { itemId, itemType, createdAt: Date.now() }]
          : prev.filter((f) => f.itemId !== itemId),
      );
    },
    [user],
  );

  const saveLastChannel = useCallback(
    async (channelId: string) => {
      setLastChannelId(channelId);
      try {
        window.localStorage.setItem(LAST_CHANNEL_KEY, channelId);
      } catch {
        // ignore storage errors
      }
      if (!user) return;
      await apiFetch('/api/v1/account/last-channel', {
        method: 'POST',
        body: JSON.stringify({ channelId }),
      }).catch(() => {});
    },
    [user],
  );

  const recordWatchProgress = useCallback(
    async (entry: Omit<WatchHistoryItem, 'updatedAt'>) => {
      if (!user) return;
      const res = await apiFetch('/api/v1/account/watch-history', {
        method: 'POST',
        body: JSON.stringify(entry),
      });
      if (!res.ok) return;
      if (entry.itemType === 'channel') {
        setLastChannelId(entry.itemId);
        try {
          window.localStorage.setItem(LAST_CHANNEL_KEY, entry.itemId);
        } catch {
          // ignore
        }
      }
      setWatchHistory((prev) => {
        const filtered = prev.filter((w) => w.itemId !== entry.itemId);
        return [{ ...entry, updatedAt: Date.now() }, ...filtered];
      });
    },
    [user],
  );

  const unlinkDevice = useCallback(
    async (deviceId: string) => {
      if (!user) return;
      const res = await apiFetch(`/api/v1/account/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.deviceId !== deviceId));
      }
    },
    [user],
  );

  const readNotification = useCallback(
    async (id: string) => {
      if (!user) return;
      const res = await apiFetch(`/api/v1/account/notifications/${encodeURIComponent(id)}/read`, {
        method: 'POST',
      });
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      }
    },
    [user],
  );

  const revokeSession = useCallback(
    async (sessionId: string) => {
      if (!user) return;
      const res = await apiFetch(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      }
    },
    [user],
  );

  const favoriteIds = new Set(favorites.map((f) => f.itemId));
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const expiresMs =
    typeof profile?.subscriptionExpiresAt === 'number' ? profile.subscriptionExpiresAt : null;
  const hasActiveSub = isAdmin || isSubscriptionActive(profile?.subscriptionStatus, expiresMs);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        t: TRANSLATIONS[lang],
        currency,
        setCurrency,
        authReady,
        user,
        profile,
        isAdmin,
        hasActiveSub,
        catalog,
        catalogLoading,
        catalogError,
        epgSchedules,
        lastChannelId,
        saveLastChannel,
        refreshCatalog,
        refreshUserState,
        favorites,
        favoriteIds,
        toggleFavorite,
        watchHistory,
        recordWatchProgress,
        devices,
        unlinkDevice,
        notifications,
        unreadCount,
        readNotification,
        subscriptions,
        sessions,
        revokeSession,
        currentDeviceId: deviceInfo.deviceId,
        stripeConfigured,
        authModalOpen,
        openAuthModal,
        closeAuthModal,
        signIn,
        signInWithGoogleAccount,
        loginWithEmail,
        registerWithEmail,
        verifyEmailToken,
        resendVerificationEmail,
        requestPasswordReset,
        confirmPasswordReset,
        signOut,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
