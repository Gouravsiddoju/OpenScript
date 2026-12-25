import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Mail, User as UserIcon, Sparkles } from 'lucide-react';
import { UserProfileData } from './UserProfileModal';

interface EarlyAccessScreenProps {
  enableGoogleOauth?: boolean;
  onAuthSuccess: (user: UserProfileData, token: string, isNewUser?: boolean) => void;
  onOpenSignIn: () => void;
  maintenanceBanner?: React.ReactNode;
}

export const EarlyAccessScreen: React.FC<EarlyAccessScreenProps> = ({
  enableGoogleOauth = true,
  onAuthSuccess,
  onOpenSignIn,
  maintenanceBanner,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [serverGoogleClientId, setServerGoogleClientId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState<'idle' | 'pending' | 'already_approved'>('idle');
  const [submittedEmail, setSubmittedEmail] = useState('');

  useEffect(() => {
    if (!enableGoogleOauth) return;
    fetch('/api/v1/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.googleClientId) {
          setServerGoogleClientId(data.googleClientId);
        }
      })
      .catch(() => {});
  }, [enableGoogleOauth]);

  useEffect(() => {
    if (!enableGoogleOauth || typeof document === 'undefined') return;
    if (document.getElementById('google-gsi-client')) return;
    const script = document.createElement('script');
    script.id = 'google-gsi-client';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, [enableGoogleOauth]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !email.trim()) {
      setError('Please enter your name and email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/system/beta-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          note: note.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not submit beta access request. Please try again.');
        return;
      }
      setSubmittedEmail(email.trim().toLowerCase());
      setRequestStatus(data?.status === 'already_approved' ? 'already_approved' : 'pending');
    } catch {
      setError('Network error while submitting request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const exchangeGoogleToken = async (payload: { credential?: string; accessToken?: string }) => {
    setError(null);
    setIsGoogleLoading(true);
    try {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error ||
            'Your Google account is not on the Early Access allowlist yet. Submit a Beta Access request above.'
        );
      }
      if (!data?.token || !data?.user?.id) {
        throw new Error('Google sign-in returned an incomplete session response.');
      }
      const resolvedEmail = data.user.email || '';
      const displayName = data.user.displayName || resolvedEmail.split('@')[0] || 'Screenwriter';
      const role = data.user.role || 'owner';
      onAuthSuccess(
        {
          id: data.user.id,
          email: resolvedEmail,
          displayName,
          role,
          studio: data.user.studio || `${displayName}'s Studio`,
          color: data.user.color || '#f59e0b',
        },
        data.token,
        false
      );
    } catch (err: any) {
      setError(err?.message || 'Google sign-in failed');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleSignIn = () => {
    setError(null);
    setIsGoogleLoading(true);
    const googleClientId =
      serverGoogleClientId ||
      (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ||
      '';

    if (!googleClientId) {
      setIsGoogleLoading(false);
      setError('Google OAuth Client ID is not configured on this server.');
      return;
    }

    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      try {
        const tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
          client_id: googleClientId,
          scope: 'email profile',
          callback: (resp: any) => {
            if (resp?.access_token) {
              exchangeGoogleToken({ accessToken: resp.access_token });
            } else {
              setIsGoogleLoading(false);
            }
          },
          error_callback: () => {
            setIsGoogleLoading(false);
            setError('Google sign-in was closed or canceled.');
          },
        });
        tokenClient.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch {
        // Fall through
      }
    }

    setIsGoogleLoading(false);
    setError('Google Identity Services SDK is loading. Please try again in a moment.');
  };

  return (
    <div className="min-h-screen bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
      {maintenanceBanner}

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant shadow-2xl overflow-hidden">
          <div className="h-1 bg-gradient-to-r from-[#1B2A3D] to-[#B45309]" />

          <div className="p-6 sm:p-7 flex flex-col gap-5">
            {/* Header matching AuthModal */}
            <header className="flex flex-col items-center text-center gap-2">
              <img
                src="/openscript-app-icon-128.png"
                alt="OpenScript"
                className="w-12 h-12 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant mb-1"
              />
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[10px] font-semibold tracking-wider uppercase text-[#B45309]">
                <Sparkles className="w-3 h-3" />
                Private Early Access
              </span>
              <h1 className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface">
                OpenScript is Coming Soon
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Request beta access below. Once approved by SSN Pictures, sign in with Google or your email.
              </p>
            </header>

            {error && (
              <div className="px-3 py-2.5 rounded bg-light-error-container dark:bg-dark-error-container border border-light-error/30 dark:border-dark-error/30 flex items-start gap-2 font-body text-body-sm text-light-on-error-container dark:text-dark-on-error-container">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {requestStatus !== 'idle' ? (
              <div className="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-success/40 space-y-2.5">
                <div className="flex items-start gap-2 text-success">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="font-body text-body-sm font-medium">
                    {requestStatus === 'already_approved'
                      ? `${submittedEmail} is already approved for Early Access!`
                      : `Beta request submitted for ${submittedEmail}.`}
                  </p>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {requestStatus === 'already_approved'
                    ? 'You can sign in immediately using Google or Early Access Sign In below.'
                    : 'Once an admin approves your request, you can sign in using Google or Early Access Sign In.'}
                </p>
                {requestStatus === 'already_approved' && (
                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="w-full min-h-[42px] px-4 py-2 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg"
                  >
                    Early Access Sign In &rarr;
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleRequestSubmit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <label className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="w-full min-h-[42px] bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded pl-9 pr-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@studio.com"
                      className="w-full min-h-[42px] bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded pl-9 pr-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Role / Project Note <span className="opacity-60">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Screenwriter / Director — Feature film"
                    className="w-full min-h-[42px] bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || isGoogleLoading}
                  className="w-full min-h-[44px] mt-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container disabled:opacity-50 transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting request…</span>
                    </>
                  ) : (
                    <span>Request Beta Access</span>
                  )}
                </button>
              </form>
            )}

            {enableGoogleOauth && (
              <>
                <div className="flex items-center gap-3">
                  <div className="flex-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    or
                  </span>
                  <div className="flex-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />
                </div>

                <button
                  type="button"
                  data-testid="early-access-google-sso"
                  onClick={handleGoogleSignIn}
                  disabled={isSubmitting || isGoogleLoading}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50 transition-colors"
                >
                  {isGoogleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                  )}
                  <span>Continue with Google</span>
                </button>
              </>
            )}

            <footer className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center gap-1.5">
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Already approved?
              </span>
              <button
                type="button"
                onClick={onOpenSignIn}
                className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
              >
                Early Access Sign In &rarr;
              </button>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
};
