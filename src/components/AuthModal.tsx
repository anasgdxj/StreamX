import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock, Mail, UserPlus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

type AuthMode = 'signin' | 'register' | 'verify' | 'forgot';

const GOOGLE_ONLY_AUTH = import.meta.env.VITE_STREAMX_GOOGLE_ONLY_AUTH === 'true';

export function AuthModal() {
  const {
    t,
    lang,
    authModalOpen,
    closeAuthModal,
    loginWithEmail,
    registerWithEmail,
    verifyEmailToken,
    resendVerificationEmail,
    requestPasswordReset,
    confirmPasswordReset,
    signInWithGoogleAccount,
  } = useApp();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');

  if (!authModalOpen) return null;

  const resetMessages = () => {
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await loginWithEmail(email, password);
      closeAuthModal();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'ACCOUNT_LOCKED') {
        setErrorMsg(t.auth.accountLockedError);
      } else {
        setErrorMsg(t.auth.invalidCredsError);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await registerWithEmail(email, password, displayName);
      setInfoMsg(
        res.devVerificationToken
          ? `${t.auth.registerSuccessVerify} (${res.devVerificationToken})`
          : t.auth.registerSuccessVerify,
      );
      if (res.devVerificationToken) {
        setToken(res.devVerificationToken);
      }
      setMode('verify');
    } catch (err) {
      const code = err instanceof Error ? err.message : 'REGISTRATION_FAILED';
      if (code === 'EMAIL_DELIVERY_UNAVAILABLE') {
        setMode('verify');
        setErrorMsg(
          lang === 'ar'
            ? 'تم إنشاء الحساب، لكن تعذّر إرسال الرسالة. استخدم إعادة إرسال رمز التأكيد.'
            : lang === 'tr'
              ? 'Hesap oluşturuldu ancak e-posta gönderilemedi. Doğrulama kodunu yeniden gönderin.'
              : 'Your account was created, but the email could not be delivered. Use Resend verification code.',
        );
      } else {
        setErrorMsg(code);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      await verifyEmailToken(token);
      setInfoMsg(t.auth.verifySuccess);
      setMode('signin');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    resetMessages();
    setBusy(true);
    try {
      const res = await resendVerificationEmail(email);
      if (res.devVerificationToken) setToken(res.devVerificationToken);
      setInfoMsg(
        lang === 'ar'
          ? 'أرسلنا رمز تأكيد جديد إلى بريدك الإلكتروني.'
          : lang === 'tr'
            ? 'Yeni doğrulama kodu e-posta adresinize gönderildi.'
            : 'A new verification code has been sent to your email.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Email delivery failed');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotOrReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      if (forgotStep === 'request') {
        const res = await requestPasswordReset(email);
        setInfoMsg(
          res.devResetToken ? `${t.auth.forgotSent} (${res.devResetToken})` : t.auth.forgotSent,
        );
        if (res.devResetToken) {
          setToken(res.devResetToken);
        }
        setForgotStep('reset');
      } else {
        await confirmPasswordReset(token, newPassword);
        setInfoMsg(t.auth.resetSuccess);
        setMode('signin');
        setForgotStep('request');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    resetMessages();
    setBusy(true);
    try {
      await signInWithGoogleAccount();
      closeAuthModal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={t.auth.signInTab}
    >
      <div className="w-full max-w-md bg-[#101216] border border-white/10 rounded-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <span className="font-display text-lg font-bold text-[#F4F5F7]">{t.brand}</span>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label={t.actions.close}
            className="p-2 rounded-lg bg-[#171A21] border border-white/10 text-[#9AA2B1] hover:text-[#F4F5F7] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {GOOGLE_ONLY_AUTH && errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {GOOGLE_ONLY_AUTH && infoMsg && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-all">{infoMsg}</span>
            </div>
          )}

          {!GOOGLE_ONLY_AUTH && (
          <>
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#07080A] border border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('signin');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'signin' ? 'bg-[#E5A93B] text-[#07080A]' : 'text-[#9AA2B1] hover:text-[#F4F5F7]'
              }`}
            >
              {t.auth.signInTab}
            </button>
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('register');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-[#E5A93B] text-[#07080A]' : 'text-[#9AA2B1] hover:text-[#F4F5F7]'
              }`}
            >
              {t.auth.registerTab}
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-all">{infoMsg}</span>
            </div>
          )}

          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.emailLabel}</span>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute top-1/2 -translate-y-1/2 ltr:left-3 rtl:right-3 text-[#9AA2B1]" aria-hidden="true" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#07080A] border border-white/10 rounded-lg py-2.5 ltr:pl-9 ltr:pr-3 rtl:pr-9 rtl:pl-3 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                  />
                </div>
              </label>

              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.passwordLabel}</span>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute top-1/2 -translate-y-1/2 ltr:left-3 rtl:right-3 text-[#9AA2B1]" aria-hidden="true" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#07080A] border border-white/10 rounded-lg py-2.5 ltr:pl-9 ltr:pr-3 rtl:pr-9 rtl:pl-3 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                  />
                </div>
              </label>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMode('forgot');
                    setForgotStep('request');
                  }}
                  className="text-[#E5A93B] hover:underline cursor-pointer"
                >
                  {t.auth.forgotTab}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMode('verify');
                  }}
                  className="text-[#9AA2B1] hover:text-[#F4F5F7] cursor-pointer"
                >
                  {t.auth.verifyTab}
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] disabled:opacity-50 cursor-pointer"
              >
                {t.auth.submitSignIn}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.displayNameLabel}</span>
                <div className="relative">
                  <UserPlus className="w-4 h-4 absolute top-1/2 -translate-y-1/2 ltr:left-3 rtl:right-3 text-[#9AA2B1]" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full bg-[#07080A] border border-white/10 rounded-lg py-2.5 ltr:pl-9 ltr:pr-3 rtl:pr-9 rtl:pl-3 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                  />
                </div>
              </label>

              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.emailLabel}</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                />
              </label>

              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.passwordLabel}</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] disabled:opacity-50 cursor-pointer"
              >
                {t.auth.submitRegister}
              </button>
            </form>
          )}

          {mode === 'verify' && (
            <form onSubmit={handleVerifyEmail} className="space-y-4">
              <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                <span>{t.auth.tokenLabel}</span>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute top-1/2 -translate-y-1/2 ltr:left-3 rtl:right-3 text-[#9AA2B1]" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="w-full bg-[#07080A] border border-white/10 rounded-lg py-2.5 ltr:pl-9 ltr:pr-3 rtl:pr-9 rtl:pl-3 text-sm font-mono-tabular text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                  />
                </div>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] disabled:opacity-50 cursor-pointer"
              >
                {t.auth.submitVerifyEmail}
              </button>
              <button
                type="button"
                disabled={busy || !email.trim()}
                onClick={() => void handleResendVerification()}
                className="w-full py-2 text-xs font-semibold text-[#E5A93B] hover:text-[#F0B94E] disabled:opacity-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إعادة إرسال رمز التأكيد' : lang === 'tr' ? 'Doğrulama kodunu yeniden gönder' : 'Resend verification code'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotOrReset} className="space-y-4">
              {forgotStep === 'request' ? (
                <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                  <span>{t.auth.emailLabel}</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#E5A93B]"
                  />
                </label>
              ) : (
                <>
                  <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                    <span>{t.auth.tokenLabel}</span>
                    <input
                      type="text"
                      required
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2.5 text-sm font-mono-tabular text-[#F4F5F7]"
                    />
                  </label>
                  <label className="block space-y-1.5 text-xs text-[#9AA2B1]">
                    <span>{t.auth.newPasswordLabel}</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full bg-[#07080A] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#F4F5F7]"
                    />
                  </label>
                </>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#E5A93B] text-[#07080A] text-sm font-bold rounded-lg hover:bg-[#F0B94E] disabled:opacity-50 cursor-pointer"
              >
                {forgotStep === 'request' ? t.auth.submitForgot : t.auth.submitReset}
              </button>
            </form>
          )}

          </>
          )}

          {GOOGLE_ONLY_AUTH && (
            <p className="text-center text-xs leading-6 text-[#9AA2B1]">
              {lang === 'ar'
                ? 'سجّل الدخول باستخدام حساب Google موثّق. تسجيل البريد وكلمة المرور غير متاح في هذه البيئة.'
                : lang === 'tr'
                  ? 'Doğrulanmış Google hesabınızla giriş yapın. E-posta ve şifre kaydı bu ortamda kapalıdır.'
                  : 'Sign in with a verified Google account. Email and password authentication is disabled in this environment.'}
            </p>
          )}

          {/* Divider + Google Sign-In */}
          {!GOOGLE_ONLY_AUTH && <div className="flex items-center gap-3 text-xs text-[#9AA2B1]">
            <div className="flex-1 h-px bg-white/10" />
            <span>{t.auth.orDivider}</span>
            <div className="flex-1 h-px bg-white/10" />
          </div>}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogle()}
            className="w-full py-2.5 px-4 bg-[#171A21] border border-white/10 text-[#F4F5F7] text-sm font-semibold rounded-lg hover:border-[#E5A93B]/60 transition-colors cursor-pointer"
          >
            {t.auth.continueGoogle}
          </button>
        </div>
      </div>
    </div>
  );
}
