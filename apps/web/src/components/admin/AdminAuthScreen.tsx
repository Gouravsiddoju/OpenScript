import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { AdminTargetDescriptor } from '@openscript/screenplay-schema';
import { AdminNibLogo } from './AdminNibLogo';
import { UserProfileData, evaluatePasswordStrength } from '../UserProfileModal';
import { setStoredAdminSession } from '../../utils/adminApi';

export type AdminAuthMode = 'login' | 'setup' | 'forgot';

export interface AdminAuthScreenProps {
  initialMode?: AdminAuthMode;
  initialSetupToken?: string | null;
  onExitAdmin: () => void;
  onAdminLoginSuccess: (user: UserProfileData, token: string) => void;
}

export const AdminAuthScreen: React.FC<AdminAuthScreenProps> = ({
  initialMode = 'login',
  initialSetupToken = null,
  onExitAdmin,
  onAdminLoginSuccess,
}) => {
  const [mode, setMode] = useState<AdminAuthMode>(initialSetupToken ? 'setup' : initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupToken, setSetupToken] = useState(initialSetupToken || '');
  const [setupTargetInfo, setSetupTargetInfo] = useState<{ email?: string; platformRole?: string } | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isResendingSetup, setIsResendingSetup] = useState(false);
  const [setupRequiredBanner, setSetupRequiredBanner] = useState(false);
  const [setupResentDone, setSetupResentDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [forgotSent, setForgotSent] = useState(false);
  const [availableTargets, setAvailableTargets] = useState<AdminTargetDescriptor[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<string>('');

  const pwStrength = evaluatePasswordStrength(password);

  useEffect(() => {
    fetch('/api/v1/system/public-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list: AdminTargetDescriptor[] = Array.isArray(data?.adminTargets)
          ? data.adminTargets
          : [];
        if (list.length > 0) {
          setAvailableTargets(list);
          const current = list.find((t) => t.isCurrent) || list[0];
          setSelectedTarget((prev) => prev || current.id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialSetupToken) {
      setSetupToken(initialSetupToken);
      setMode('setup');
    }
  }, [initialSetupToken]);

  useEffect(() => {
    if (mode !== 'setup' || !setupToken.trim()) return;
    fetch(`/api/v1/auth/setup-token-info?token=${encodeURIComponent(setupToken.trim())}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.valid) {
          setSetupTargetInfo({ email: data.email, platformRole: data.platformRole });
          if (data.email && !email) setEmail(data.email);
        }
      })
      .catch(() => {});
  }, [mode, setupToken]);

  const routeLabel =
    mode === 'setup'
      ? `/?setupToken=${setupToken ? `${setupToken.slice(0, 10)}...` : 'token'}`
      : mode === 'forgot'
        ? '/admin/forgot-password'
        : '/admin/login';

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setSetupRequiredBanner(false);
    setSetupResentDone(false);
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(selectedTarget ? { targetEnv: selectedTarget } : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.code === 'PASSWORD_SETUP_REQUIRED') {
          setSetupRequiredBanner(true);
          return;
        }
        setError(data?.error || 'Invalid email or password.');
        return;
      }

      const activeTarget = data.primaryTarget || selectedTarget || 'dev';
      const scope = data.sessionScope === 'all' ? 'all' : 'scoped';
      setStoredAdminSession(activeTarget, scope);

      const userProfile: UserProfileData = {
        id: data.user.id,
        email: data.user.email,
        displayName: data.user.displayName || data.user.email.split('@')[0],
        role: data.user.role || 'owner',
        platformRole: data.user.platformRole || 'user',
        status: data.user.status || 'active',
        studio: 'OpenScript Platform Admin',
        color: '#1B2A3D',
      };

      onAdminLoginSuccess(userProfile, data.token);
    } catch {
      setError('Unable to reach OpenScript API server.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendSetupLink = async () => {
    if (!email.trim()) {
      setError('Enter your internal staff email above first.');
      return;
    }
    setIsResendingSetup(true);
    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          ...(selectedTarget ? { targetEnv: selectedTarget } : {}),
        }),
      });
      if (res.ok) {
        setSetupResentDone(true);
      } else {
        const d = await res.json().catch(() => ({}));
        setError(d?.error || 'Could not dispatch setup email.');
      }
    } finally {
      setIsResendingSetup(false);
    }
  };

  const handleSetupPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!pwStrength.isValid) {
      setError('Password must be at least 8 characters with letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!setupToken.trim()) {
      setError('Missing setup token. Open the link from your onboarding email.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: setupToken.trim(), newPassword: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Invalid or expired onboarding token.');
        return;
      }

      if (data?.user?.email) {
        setEmail(data.user.email);
      } else if (setupTargetInfo?.email) {
        setEmail(setupTargetInfo.email);
      }
      setPassword('');
      setConfirmPassword('');
      setSetupRequiredBanner(false);
      setSuccessMessage(data?.message || 'Password set! Please sign in manually to enter /admin.');
      setMode('login');
    } catch {
      setError('Failed to save password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotSent(false);
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          ...(selectedTarget ? { targetEnv: selectedTarget } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Unable to process recovery request.');
        return;
      }
      setForgotSent(true);
    } catch {
      setError('Unable to reach OpenScript API server.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-admin-bg text-admin-ink font-sans antialiased flex flex-col justify-between relative overflow-x-hidden">
      {/* Subtle Editorial Cinema/Slate Watermark Accents */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden opacity-35">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full border border-admin-border" />
        <div className="absolute -bottom-32 -left-32 w-[520px] h-[520px] rounded-full border border-admin-border" />
        <div className="hidden sm:block absolute top-20 left-8 font-mono text-[11px] text-admin-muted tracking-widest uppercase">
          SCENE 00 // INTERNAL GATE
        </div>
        <div className="hidden sm:block absolute bottom-12 right-8 font-mono text-[11px] text-admin-muted tracking-widest uppercase">
          OPENSCRIPT ADMIN CONSOLE
        </div>
      </div>

      {/* Top Bar */}
      <header className="relative z-10 w-full px-4 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-light-surface-container-lowest border border-admin-border flex items-center justify-center p-1 shrink-0">
            <AdminNibLogo />
          </div>
          <span className="text-[16px] font-semibold tracking-tight text-admin-ink">OpenScript</span>
          <span className="font-mono text-[11px] text-admin-muted px-2 py-0.5 rounded-lg bg-admin-panel border border-admin-border truncate max-w-[180px] sm:max-w-none">
            {routeLabel}
          </span>
        </div>
      </header>

      {/* Centered Editorial Auth Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
        <section
          className="w-full max-w-md rounded-xl bg-light-surface-container-lowest border border-admin-border p-6 sm:p-8 flex flex-col gap-5"
          style={{ boxShadow: '0 2px 12px rgba(27,42,61,0.05)' }}
        >
          {/* MODE 1A: ADMIN SIGN-IN */}
          {mode === 'login' && (
            <>
              <div className="flex flex-col gap-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-admin-panel border border-admin-border w-fit">
                  <Lock className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                  <span className="font-mono text-[11px] text-admin-ink tracking-wider uppercase font-medium">
                    OPENSCRIPT • INTERNAL PLATFORM ADMINISTRATION
                  </span>
                </div>
                <h1 className="text-[22px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                  Admin Console Sign-In
                </h1>
                <p className="text-[13px] text-admin-muted leading-relaxed">
                  Restricted to provisioned internal staff. Public writer registration and Google SSO are disabled on this portal.
                </p>
              </div>

              {successMessage && (
                <div className="rounded-lg bg-success-container border border-success/25 p-3.5 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <p className="text-[13px] text-success font-medium">{successMessage}</p>
                </div>
              )}

              {setupRequiredBanner && (
                <div role="alert" className="rounded-lg bg-warning-container border border-warning/30 p-3.5 flex flex-col gap-2">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
                    <div className="flex flex-col gap-1">
                      <p className="text-[13px] font-semibold text-warning">
                        Mandatory password setup required before first login
                      </p>
                      <p className="text-[12px] text-admin-ink leading-relaxed">
                        Your internal account was seeded in the database. Complete password setup via the onboarding link sent to your email first.
                      </p>
                    </div>
                  </div>
                  <div className="pl-6">
                    <button
                      type="button"
                      disabled={isResendingSetup}
                      onClick={handleResendSetupLink}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-light-surface-container-lowest border border-warning/40 text-[11px] font-medium text-warning hover:bg-admin-panel transition-colors"
                    >
                      {setupResentDone ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Setup Link Dispatched</span>
                        </>
                      ) : (
                        <>
                          <Mail className="w-3.5 h-3.5" />
                          <span>{isResendingSetup ? 'Sending...' : 'Resend Setup Link'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-lg bg-admin-danger-container border border-admin-danger/25 p-3 text-[13px] text-admin-danger">
                  {error}
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="flex flex-col gap-4">
                {availableTargets.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-admin-ink">Environment Access</span>
                      <span className="font-mono text-[10px] text-admin-muted uppercase">
                        {selectedTarget === 'production' ||
                        availableTargets.find((t) => t.id === selectedTarget)?.kind === 'production'
                          ? 'Prod + Dev Scope'
                          : 'Sandboxed Scope'}
                      </span>
                    </div>
                    <div
                      className={`grid gap-2 ${
                        availableTargets.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {availableTargets.map((target) => {
                        const isSelected = selectedTarget === target.id;
                        const isProd = target.kind === 'production';
                        return (
                          <button
                            key={target.id}
                            type="button"
                            onClick={() => {
                              setSelectedTarget(target.id);
                              setError(null);
                            }}
                            className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                              isSelected
                                ? isProd
                                  ? 'bg-admin-ink text-light-on-primary border-admin-ink'
                                  : 'bg-warning-container text-warning border-warning/40'
                                : 'bg-admin-bg text-admin-muted border-admin-border hover:text-admin-ink'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[12px] font-semibold truncate">{target.label}</span>
                              <span className="font-mono text-[10px] uppercase opacity-80">
                                {isProd ? 'PROD' : target.id}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-email" className="text-[13px] font-medium text-admin-ink">
                    Internal Email
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@openscript.app"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink focus:border-admin-ink"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="admin-password" className="text-[13px] font-medium text-admin-ink">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setForgotSent(false);
                        setMode('forgot');
                      }}
                      className="text-[11px] font-medium text-admin-accent hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink focus:border-admin-ink"
                    />
                    <button
                      type="button"
                      aria-label="Toggle password visibility"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-admin-muted hover:text-admin-ink"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="mt-1 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-50 transition-colors"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                  <span>{isLoading ? 'Signing in...' : 'Sign In to Admin Console'}</span>
                </button>
              </form>

              <div className="pt-4 border-t border-admin-border text-center">
                <button
                  type="button"
                  onClick={onExitAdmin}
                  className="inline-flex items-center gap-1.5 text-[13px] text-admin-muted hover:text-admin-ink transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Not an administrator? Return to OpenScript Studio</span>
                </button>
              </div>
            </>
          )}

          {/* MODE 1B: MANDATORY FIRST-TIME PASSWORD SETUP */}
          {mode === 'setup' && (
            <>
              <div className="flex flex-col gap-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-admin-panel border border-admin-border w-fit">
                  <ShieldCheck className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                  <span className="font-mono text-[11px] text-admin-ink tracking-wider uppercase font-medium">
                    MANDATORY FIRST-TIME ONBOARDING
                  </span>
                </div>
                <h1 className="text-[22px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                  Set Permanent Password
                </h1>
                <p className="text-[13px] text-admin-muted leading-relaxed">
                  Replace your temporary seeded credential with a permanent password to activate admin console access.
                </p>
              </div>

              {setupTargetInfo?.email && (
                <div className="rounded-lg bg-admin-panel border border-admin-border px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] text-admin-ink truncate">{setupTargetInfo.email}</span>
                  <span className="px-2 py-0.5 rounded-lg bg-admin-ink text-light-on-primary font-mono text-[11px] uppercase shrink-0">
                    {setupTargetInfo.platformRole || 'SUPER_ADMIN'}
                  </span>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-lg bg-admin-danger-container border border-admin-danger/25 p-3 text-[13px] text-admin-danger">
                  {error}
                </div>
              )}

              <form onSubmit={handleSetupPasswordSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="setup-new-pw" className="text-[13px] font-medium text-admin-ink">
                    New Password
                  </label>
                  <input
                    id="setup-new-pw"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="setup-confirm-pw" className="text-[13px] font-medium text-admin-ink">
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm-pw"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
                  />
                </div>

                {/* Live Password Strength Meter */}
                <div className="rounded-lg bg-admin-bg border border-admin-border p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-admin-muted">Password Strength</span>
                    <span
                      className={`font-mono text-[11px] font-medium ${
                        pwStrength.isValid ? 'text-success' : 'text-warning'
                      }`}
                    >
                      {pwStrength.label.toUpperCase()}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className={`h-1.5 rounded-full ${pwStrength.hasLength ? 'bg-success' : 'bg-admin-border'}`} />
                    <div className={`h-1.5 rounded-full ${pwStrength.hasLetter ? 'bg-success' : 'bg-admin-border'}`} />
                    <div className={`h-1.5 rounded-full ${pwStrength.hasNumber ? 'bg-success' : 'bg-admin-border'}`} />
                  </div>
                  <ul className="flex flex-col gap-1 pt-1 text-[12px]">
                    <li className={`flex items-center gap-2 ${pwStrength.hasLength ? 'text-success' : 'text-admin-muted'}`}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>8+ characters minimum</span>
                    </li>
                    <li className={`flex items-center gap-2 ${pwStrength.hasLetter ? 'text-success' : 'text-admin-muted'}`}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Contains letters (A–Z / a–z)</span>
                    </li>
                    <li className={`flex items-center gap-2 ${pwStrength.hasNumber ? 'text-success' : 'text-admin-muted'}`}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Contains at least one number (0–9)</span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-lg bg-admin-panel border border-admin-border p-3 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-admin-ink mt-0.5 shrink-0" />
                  <p className="text-[12px] text-admin-ink leading-relaxed">
                    For security, you must sign in manually after setting your permanent password.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || !pwStrength.isValid || password !== confirmPassword}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-50 transition-colors"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  <span>{isLoading ? 'Saving Password...' : 'Set Password & Continue to Sign In'}</span>
                </button>
              </form>
            </>
          )}

          {/* MODE 1C: INTERNAL CREDENTIAL RECOVERY */}
          {mode === 'forgot' && (
            <>
              <div className="flex flex-col gap-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-admin-panel border border-admin-border w-fit">
                  <KeyRound className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                  <span className="font-mono text-[11px] text-admin-ink tracking-wider uppercase font-medium">
                    INTERNAL CREDENTIAL RECOVERY
                  </span>
                </div>
                <h1 className="text-[22px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                  Reset Admin Password
                </h1>
                <p className="text-[13px] text-admin-muted leading-relaxed">
                  Enter your provisioned internal staff email. Recovery links are logged to the immutable audit trail.
                </p>
              </div>

              {error && (
                <div role="alert" className="rounded-lg bg-admin-danger-container border border-admin-danger/25 p-3 text-[13px] text-admin-danger">
                  {error}
                </div>
              )}

              <form onSubmit={handleForgotSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="recovery-email" className="text-[13px] font-medium text-admin-ink">
                    Internal Staff Email
                  </label>
                  <input
                    id="recovery-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@openscript.app"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-50 transition-colors"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{isLoading ? 'Dispatching...' : 'Send Reset Link'}</span>
                </button>
              </form>

              {forgotSent && (
                <div className="rounded-lg bg-success-container border border-success/25 p-4 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
                  <div className="flex flex-col gap-1">
                    <p className="text-[13px] font-semibold text-success">
                      Reset link dispatched to your internal inbox
                    </p>
                    <p className="text-[12px] text-admin-ink leading-relaxed">
                      If <span className="font-mono">{email.trim()}</span> is an active admin account, a single-use setup/reset link has been sent.
                    </p>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-admin-border text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1.5 text-[13px] text-admin-muted hover:text-admin-ink transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Return to Admin Sign-In</span>
                </button>
              </div>
            </>
          )}
        </section>
      </main>

      <footer className="relative z-10 w-full px-4 sm:px-8 py-4 text-center">
        <p className="font-mono text-[11px] text-admin-muted">
          {mode === 'setup'
            ? 'One-time onboarding token expires in 24 hours'
            : mode === 'forgot'
              ? 'Rate-limited: max 3 reset requests per 15 minutes'
              : 'Privacy Boundary Active · All admin authentication attempts are rate-limited and audited'}
        </p>
      </footer>
    </div>
  );
};
