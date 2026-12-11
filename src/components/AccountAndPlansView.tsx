import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  CreditCard,
  History,
  KeyRound,
  Laptop,
  LogOut,
  Shield,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/apiClient';
import type { Plan } from '../types/streamx';
import { getLocalizedField } from '../utils/streamxLogic';

interface AccountAndPlansViewProps {
  initialTab?: 'subscription' | 'devices' | 'history' | 'notifications';
  onOpenAdmin?: () => void;
  onResumeItem?: (itemId: string, itemType: 'channel' | 'movie' | 'series', episodeId?: string) => void;
}

export function AccountAndPlansView({
  initialTab = 'subscription',
  onOpenAdmin,
  onResumeItem,
}: AccountAndPlansViewProps) {
  const {
    lang,
    t,
    currency,
    setCurrency,
    user,
    profile,
    isAdmin,
    hasActiveSub,
    catalog,
    devices,
    unlinkDevice,
    currentDeviceId,
    watchHistory,
    notifications,
    readNotification,
    sessions,
    revokeSession,
    refreshUserState,
    stripeConfigured,
    signIn,
    signOut,
  } = useApp();

  const [tab, setTab] = useState<'subscription' | 'devices' | 'history' | 'notifications'>(
    initialTab,
  );
  const [billingFilter, setBillingFilter] = useState<'all' | 'monthly' | 'quarterly' | 'annual'>(
    'all',
  );
  const [code, setCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeFeedback, setCodeFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await signIn();
      return;
    }
    setCodeBusy(true);
    setCodeFeedback(null);
    try {
      const res = await apiFetch('/api/v1/subscriptions/redeem-code', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        throw new Error('INVALID_CODE');
      }
      await refreshUserState();
      setCode('');
      setCodeFeedback({ ok: true, text: t.account.activationSuccess });
    } catch {
      setCodeFeedback({ ok: false, text: t.account.activationInvalid });
    } finally {
      setCodeBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!user) return;
    const res = await apiFetch('/api/v1/subscriptions/cancel', { method: 'POST' });
    if (res.ok) {
      await refreshUserState();
    }
  };

  const handleStripeCheckout = async (plan: Plan) => {
    if (!user) {
      await signIn();
      return;
    }
    setCheckoutMessage(null);
    try {
      const idempotencyKey = `chk_${user.uid}_${plan.id}_${Date.now()}`;
      const res = await apiFetch('/api/v1/payments/create-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ planId: plan.id, currency }),
      });
      const body = (await res.json()) as { checkoutUrl?: string; message?: string };
      if (!res.ok) {
        setCheckoutMessage(body.message || t.account.stripeNote);
        return;
      }
      if (body.checkoutUrl) {
        window.location.assign(body.checkoutUrl);
      }
    } catch {
      setCheckoutMessage(t.account.stripeNote);
    }
  };

  const filteredPlans = catalog.plans.filter(
    (p) => p.isActive && (billingFilter === 'all' || p.billingCycle === billingFilter),
  );

  const formatPrice = (plan: Plan) => {
    if (currency === 'TRY') return `₺${plan.priceTry}`;
    if (currency === 'EUR') return `€${plan.priceEur ?? plan.priceUsd}`;
    return `$${plan.priceUsd}`;
  };

  const expiresDateText =
    typeof profile?.subscriptionExpiresAt === 'number'
      ? new Date(profile.subscriptionExpiresAt).toLocaleDateString(
          lang === 'ar' ? 'ar-SA' : lang === 'tr' ? 'tr-TR' : 'en-US',
        )
      : null;

  const cycleLabel = (cycle: Plan['billingCycle']) => {
    if (cycle === 'quarterly') return t.account.quarterly;
    if (cycle === 'annual') return t.account.annual;
    return t.account.monthly;
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Account Summary Header */}
      <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7]">
            {t.account.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-[#9AA2B1]">
            {user ? (
              <>
                <span className="text-[#F4F5F7] font-medium">{user.email}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={profile?.emailVerified ? 'text-emerald-400 text-xs' : 'text-amber-300 text-xs'}
                >
                  {profile?.emailVerified
                    ? t.account.emailVerifiedBadge
                    : t.account.emailUnverifiedBadge}
                </span>
                <span aria-hidden="true">·</span>
                <span className={hasActiveSub ? 'text-emerald-400 font-semibold' : 'text-[#E5A93B]'}>
                  {hasActiveSub ? t.account.activePlan : t.account.noActivePlan}
                </span>
                {expiresDateText && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {t.account.expiresOn}: {expiresDateText}
                    </span>
                  </>
                )}
              </>
            ) : (
              <span>{t.player.gateSignedOut}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#171A21] border border-[#E5A93B]/40 text-[#E5A93B] rounded-lg hover:bg-[#E5A93B]/10 cursor-pointer"
            >
              <Shield className="w-4 h-4" aria-hidden="true" />
              <span>{t.admin.title}</span>
            </button>
          )}
          {user && profile?.subscriptionStatus === 'active' && (
            <button
              type="button"
              onClick={() => void handleCancelSubscription()}
              className="px-3.5 py-2 text-xs font-semibold bg-[#171A21] border border-rose-500/30 text-rose-300 rounded-lg hover:bg-rose-500/10 cursor-pointer"
            >
              {t.account.cancelSubBtn}
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#171A21] border border-white/10 text-[#F4F5F7] rounded-lg hover:border-white/25 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{t.actions.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              className="px-5 py-2.5 text-sm font-bold bg-[#E5A93B] text-[#07080A] rounded-lg hover:bg-[#F0B94E] cursor-pointer"
            >
              {t.actions.signIn}
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] pb-3" role="tablist">
        {(
          [
            { id: 'subscription', label: t.account.subscriptionTab, icon: CreditCard },
            { id: 'devices', label: t.account.devicesTab, icon: Laptop },
            { id: 'history', label: t.account.historyTab, icon: History },
            { id: 'notifications', label: t.account.notificationsTab, icon: Bell },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#E5A93B] text-[#07080A] font-semibold'
                  : 'bg-[#101216] text-[#9AA2B1] border border-white/10 hover:text-[#F4F5F7]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Subscriptions & Activation Codes */}
      {tab === 'subscription' && (
        <div className="space-y-8">
          <form
            onSubmit={handleRedeemCode}
            className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-[#E5A93B] mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-[#F4F5F7]">{t.account.activationHeading}</h2>
                <p className="text-sm text-[#9AA2B1]">{t.account.activationHint}</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <label htmlFor="activation-code-input" className="sr-only">
                {t.actions.redeemCode}
              </label>
              <input
                id="activation-code-input"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t.account.activationPlaceholder}
                required
                className="flex-1 bg-[#07080A] border border-white/15 rounded-lg px-4 py-2.5 text-sm font-mono-tabular text-[#F4F5F7] placeholder:text-[#9AA2B1]/60 focus:outline-none focus:border-[#E5A93B]"
              />
              <button
                type="submit"
                disabled={codeBusy}
                className="px-6 py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.actions.activateNow}
              </button>
            </div>

            {codeFeedback && (
              <p className={`text-sm font-medium ${codeFeedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                {codeFeedback.text}
              </p>
            )}
          </form>

          {/* Plans Controls */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#101216] border border-white/10 rounded-lg">
              {(['all', 'monthly', 'quarterly', 'annual'] as const).map((cycle) => (
                <button
                  key={cycle}
                  type="button"
                  onClick={() => setBillingFilter(cycle)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    billingFilter === cycle
                      ? 'bg-[#E5A93B] text-[#07080A]'
                      : 'text-[#9AA2B1] hover:text-[#F4F5F7]'
                  }`}
                >
                  {cycle === 'all'
                    ? t.filters.allFormats
                    : cycle === 'monthly'
                      ? t.account.monthly
                      : cycle === 'quarterly'
                        ? t.account.quarterly
                        : t.account.annual}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs text-[#9AA2B1]">
              <span>{t.account.currencyLabel}:</span>
              {(['TRY', 'USD', 'EUR'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`px-2.5 py-1 font-mono-tabular rounded-md border cursor-pointer ${
                    currency === cur
                      ? 'bg-[#171A21] border-[#E5A93B] text-[#E5A93B]'
                      : 'bg-[#101216] border-white/10 text-[#9AA2B1]'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>

          {checkoutMessage && (
            <div className="p-4 rounded-xl bg-[#171A21] border border-amber-500/40 text-sm text-amber-200">
              {checkoutMessage}
            </div>
          )}

          {/* Plan Cards */}
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredPlans.map((plan) => {
              const name = getLocalizedField(plan as unknown as Record<string, unknown>, 'name', lang);
              const desc = getLocalizedField(
                plan as unknown as Record<string, unknown>,
                'description',
                lang,
              );
              const isCurrent = profile?.subscriptionPlanId === plan.id && hasActiveSub;
              return (
                <article
                  key={plan.id}
                  className={`bg-[#101216] border rounded-2xl p-6 flex flex-col justify-between gap-6 ${
                    isCurrent ? 'border-[#E5A93B]' : 'border-white/[0.08]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-xs font-mono-tabular text-[#9AA2B1]">
                      <span>{cycleLabel(plan.billingCycle)}</span>
                      <span>
                        {plan.maxQuality} · {plan.maxDevices} {t.account.devicesLimit}
                      </span>
                    </div>

                    <h3 className="text-xl font-bold text-[#F4F5F7]">{name}</h3>

                    <div className="text-3xl font-bold font-mono-tabular text-[#F4F5F7]">
                      {formatPrice(plan)}
                    </div>

                    <p className="text-sm text-[#9AA2B1] leading-relaxed">{desc}</p>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => void handleStripeCheckout(plan)}
                      className="w-full py-2.5 px-4 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] transition-colors cursor-pointer"
                    >
                      {t.account.cardCheckoutBtn}
                    </button>
                    {!stripeConfigured && (
                      <p className="text-[11px] text-[#9AA2B1] text-center">{t.account.stripeNote}</p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Linked Devices & Active Sessions */}
      {tab === 'devices' && (
        <div className="space-y-6">
          <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#F4F5F7]">{t.account.devicesTab}</h2>
              <span className="text-xs font-mono-tabular text-[#9AA2B1]">
                {devices.length} / {profile?.maxDevices ?? 1} {t.account.devicesLimit}
              </span>
            </div>

            {devices.length === 0 ? (
              <p className="text-sm text-[#9AA2B1] py-6">{t.account.noDevices}</p>
            ) : (
              <div className="divide-y divide-white/[0.07]">
                {devices.map((dev) => (
                  <div key={dev.deviceId} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-[#F4F5F7]">
                        {dev.deviceName}{' '}
                        {dev.deviceId === currentDeviceId && (
                          <span className="text-xs text-[#E5A93B]">({t.account.thisDevice})</span>
                        )}
                      </div>
                      <div className="text-xs text-[#9AA2B1] font-mono-tabular">
                        {dev.platform} · {dev.deviceId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void unlinkDevice(dev.deviceId)}
                      aria-label={`${t.actions.removeDevice} ${dev.deviceName}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-rose-300 bg-[#171A21] border border-white/10 rounded-lg hover:border-rose-400/50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.actions.removeDevice}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {sessions.length > 0 && (
            <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-[#F4F5F7]">{t.account.sessionsTitle}</h2>
              <div className="divide-y divide-white/[0.07]">
                {sessions.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                    <div className="font-mono-tabular text-[#9AA2B1]">
                      {s.deviceId} · {s.ipAddress || 'Web'} {s.isCurrent ? '· Current' : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => void revokeSession(s.id)}
                      className="px-3 py-1 text-rose-300 border border-rose-500/30 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                    >
                      {t.account.revokeSession}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Watch History */}
      {tab === 'history' && (
        <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#F4F5F7]">{t.account.historyTab}</h2>
          {watchHistory.length === 0 ? (
            <p className="text-sm text-[#9AA2B1] py-6">{t.account.noHistory}</p>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {watchHistory.map((item) => (
                <div key={item.itemId} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-[#F4F5F7]">{item.titleSnapshot}</div>
                    <div className="text-xs text-[#9AA2B1] font-mono-tabular">
                      {item.completed
                        ? t.account.completedLabel
                        : `${t.account.resumeAt} ${Math.floor(item.progressSeconds / 60)}m`}
                    </div>
                  </div>
                  {onResumeItem && (
                    <button
                      type="button"
                      onClick={() => onResumeItem(item.itemId, item.itemType, item.episodeId)}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[#E5A93B] text-[#07080A] rounded-lg hover:bg-[#F0B94E] cursor-pointer"
                    >
                      {t.actions.watchNow}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Notifications */}
      {tab === 'notifications' && (
        <div className="bg-[#101216] border border-white/[0.08] rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#F4F5F7]">{t.account.notificationsTab}</h2>
          {notifications.length === 0 ? (
            <p className="text-sm text-[#9AA2B1] py-6">{t.account.noNotifications}</p>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {notifications.map((n) => (
                <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-[#F4F5F7]">
                      {getLocalizedField(n as unknown as Record<string, unknown>, 'title', lang)}
                    </div>
                    <p className="text-xs text-[#9AA2B1]">
                      {getLocalizedField(n as unknown as Record<string, unknown>, 'body', lang)}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => void readNotification(n.id)}
                      className="inline-flex items-center gap-1 text-xs text-[#E5A93B] hover:underline shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.actions.markAllRead}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
