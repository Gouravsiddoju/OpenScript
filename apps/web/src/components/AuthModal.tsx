import React, { useState, useEffect, useRef } from 'react';
import { useBottomSheetSwipe, MobileSheetHandle } from './BottomSheetModal';
import { useTheme } from '../hooks/useTheme';
import { OpenScriptLogo } from './OpenScriptLogo';
import { CLIENT_APP_VERSION } from '../utils/appVersion';
import { LoginFlowBackdrop } from './LoginFlowBackdrop';
import {
  X,
  AlertCircle,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { UserProfileData, evaluatePasswordStrength } from './UserProfileModal';
import {
  authenticateWithApi,
  isLocalDemoModeEnabled,
  LOCAL_TOKEN_PREFIX,
} from '../utils/authSession';

export type AuthMode = 'login' | 'register' | 'forgot-password' | 'reset-password' | 'beta-request';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (user: UserProfileData, token: string, isNewUser?: boolean) => void;
  defaultMode?: AuthMode;
  initialResetToken?: string | null;
  isCompulsory?: boolean;
  allowPublicSignups?: boolean;
  enableGoogleOauth?: boolean;
  comingSoonMode?: boolean;
}

function handleLocalStudioAuth(
  mode: 'login' | 'register',
  email: string,
  _password: string,
  displayName?: string
): { user: any; token: string } {
  const cleanEmail = email.trim().toLowerCase();
  const existingUsersRaw = localStorage.getItem('openscript_local_users');
  let existingUsers: Record<string, any> = {};
  try {
    if (existingUsersRaw) existingUsers = JSON.parse(existingUsersRaw);
  } catch {}

  if (mode === 'register') {
    const name = displayName?.trim() || cleanEmail.split('@')[0];
    const newUser = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `user-${Date.now()}`,
      email: cleanEmail,
      displayName: name,
      role: 'owner',
      studio: `${name}'s Studio`,
      color: '#f59e0b',
    };
    existingUsers[cleanEmail] = newUser;
    localStorage.setItem('openscript_local_users', JSON.stringify(existingUsers));
    return { user: newUser, token: `${LOCAL_TOKEN_PREFIX}${Date.now()}` };
  } else {
    let found = existingUsers[cleanEmail];
    if (!found) {
      const name = cleanEmail.split('@')[0];
      found = {
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `user-${Date.now()}`,
        email: cleanEmail,
        displayName: name,
        role: 'owner',
        studio: `${name}'s Studio`,
        color: '#f59e0b',
      };
      existingUsers[cleanEmail] = found;
      localStorage.setItem('openscript_local_users', JSON.stringify(existingUsers));
    }
    return { user: found, token: `${LOCAL_TOKEN_PREFIX}${Date.now()}` };
  }
}

function buildUserProfile(user: any, fallbackEmail = ''): UserProfileData {
  const resolvedEmail = user?.email || fallbackEmail;
  const displayName = user?.displayName || resolvedEmail.split('@')[0] || 'Screenwriter';
  const role = user?.role || 'owner';
  return {
    id: user.id,
    email: resolvedEmail,
    displayName,
    role,
    earlyAccessWelcome: Boolean(user?.earlyAccessWelcome),
    acceptedTermsVersion: user?.acceptedTermsVersion ?? null,
    acceptedTermsAt: user?.acceptedTermsAt ?? null,
    studio: user?.studio || `${displayName}'s Studio`,
    color: user?.color || (role === 'co-writer' ? '#3b82f6' : role === 'commenter' ? '#ec4899' : '#f59e0b'),
  };
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSuccess,
  defaultMode = 'register',
  initialResetToken = null,
  isCompulsory = false,
  allowPublicSignups = true,
  enableGoogleOauth = true,
  comingSoonMode = false,
}) => {
  const resolvedDefaultMode: AuthMode = comingSoonMode
    ? 'beta-request'
    : !allowPublicSignups && defaultMode === 'register'
    ? 'login'
    : defaultMode;
  const [mode, setMode] = useState<AuthMode>(initialResetToken ? 'reset-password' : resolvedDefaultMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [betaNote, setBetaNote] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [serverGoogleClientId, setServerGoogleClientId] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isWritingAnim, setIsWritingAnim] = useState(false);
  const [isClapSnapping, setIsClapSnapping] = useState(false);
  const writingTimeoutRef = useRef<number | null>(null);
  const backdropParallaxRef = useRef<HTMLDivElement | null>(null);
  const { theme, toggleTheme } = useTheme();
  const pwStrength = evaluatePasswordStrength(password);

  const triggerPenAnimation = () => {
    setIsWritingAnim(true);
    if (writingTimeoutRef.current) window.clearTimeout(writingTimeoutRef.current);
    writingTimeoutRef.current = window.setTimeout(() => setIsWritingAnim(false), 900);
  };

  const triggerClapSnap = () => {
    setIsClapSnapping(true);
    window.setTimeout(() => setIsClapSnapping(false), 320);
    triggerPenAnimation();
  };

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset-password');
    }
  }, [initialResetToken]);

  // Fetch server public auth config (e.g. Google Client ID configured in Render / server environment)
  useEffect(() => {
    fetch('/api/v1/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.googleClientId) {
          setServerGoogleClientId(data.googleClientId);
        }
      })
      .catch(() => {});
  }, [enableGoogleOauth]);

  // Enforce invite-only / coming-soon mode when public signups are disabled
  useEffect(() => {
    if (comingSoonMode && !initialResetToken && mode === 'register') {
      setMode('beta-request');
      return;
    }
    if (!allowPublicSignups && mode === 'register') {
      setMode('login');
    }
  }, [allowPublicSignups, comingSoonMode, initialResetToken, mode]);

  useEffect(() => {
    if (comingSoonMode && !initialResetToken) {
      setMode((prev) => (prev === 'register' || prev === defaultMode ? 'beta-request' : prev));
    }
  }, [comingSoonMode, initialResetToken, defaultMode]);

  // Dynamically load Google Identity Services (GIS) SDK client script
  useEffect(() => {
    if (!enableGoogleOauth) return;
    if (typeof document === 'undefined') return;
    if (document.getElementById('google-gsi-client')) return;
    const script = document.createElement('script');
    script.id = 'google-gsi-client';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.body.appendChild(script);
  }, [enableGoogleOauth]);

  const exchangeGoogleCredential = async (credential: string) => {
    setError(null);
    setIsLoading(true);
    setIsGoogleLoading(true);

    try {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData.code === 'COMING_SOON_EARLY_ACCESS') {
          setMode('beta-request');
          throw new Error('This Google account does not have early access yet. Submit a request below for review.');
        }
        throw new Error(errData.error || 'Failed to authenticate with Google');
      }

      const data = await res.json().catch(() => null);
      if (!data?.user || !data?.token) {
        throw new Error('Google sign-in returned an incomplete session response. Please try again.');
      }

      onAuthSuccess(buildUserProfile(data.user), data.token, data.isNewUser);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Google sign-in failed');
    } finally {
      setIsLoading(false);
      setIsGoogleLoading(false);
    }
  };

  const exchangeGoogleAccessToken = async (accessToken: string) => {
    setError(null);
    setIsLoading(true);
    setIsGoogleLoading(true);

    try {
      const res = await fetch('/api/v1/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData.code === 'COMING_SOON_EARLY_ACCESS') {
          setMode('beta-request');
          throw new Error('This Google account does not have early access yet. Submit a request below for review.');
        }
        throw new Error(errData.error || 'Failed to authenticate with Google');
      }

      const data = await res.json().catch(() => null);
      if (!data?.user || !data?.token) {
        throw new Error('Google sign-in returned an incomplete session response. Please try again.');
      }

      onAuthSuccess(buildUserProfile(data.user), data.token, data.isNewUser);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Google sign-in failed');
    } finally {
      setIsLoading(false);
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleSignIn = () => {
    setError(null);
    setIsGoogleLoading(true);

    const googleClientId =
      serverGoogleClientId ||
      (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ||
      (import.meta as any).env?.GOOGLE_CLIENT_ID;

    if (!googleClientId) {
      setIsGoogleLoading(false);
      setError(
        'Google OAuth Client ID is not configured on this server. Please set GOOGLE_CLIENT_ID in your Render environment variables or sign in with your email and password.'
      );
      return;
    }

    // 1. Google OAuth 2.0 Token Client popup (Bypasses third-party cookie restrictions and opens real Google account chooser)
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      try {
        const tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
          client_id: googleClientId,
          scope: 'email profile openid',
          callback: (resp: any) => {
            if (resp?.access_token) {
              exchangeGoogleAccessToken(resp.access_token);
            } else {
              setIsGoogleLoading(false);
            }
          },
          error_callback: (err: any) => {
            console.warn('Google OAuth popup error:', err);
            setIsGoogleLoading(false);
            setError('Google sign-in was closed or canceled.');
          },
        });
        tokenClient.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch (err) {
        console.warn('OAuth2 token client error:', err);
      }
    }

    // 2. Fallback: Google Identity Services (GIS) ID Token prompt
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.id) {
      try {
        (window as any).google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (response: any) => {
            if (response?.credential) {
              exchangeGoogleCredential(response.credential);
            } else {
              setIsGoogleLoading(false);
            }
          },
        });
        (window as any).google.accounts.id.prompt();
        return;
      } catch (err) {
        console.warn('GIS ID token prompt error:', err);
      }
    }

    setIsGoogleLoading(false);
    setError('Google Identity Services SDK is loading. Please try again in a moment.');
  };

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset-password');
    } else {
      setMode(defaultMode);
    }
  }, [defaultMode, initialResetToken]);

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to request password reset');
      }

      setSuccessMessage(`Password reset link sent to ${email.trim()}! Please check your inbox (and spam folder).`);
    } catch (err: any) {
      setError(err.message || 'Failed to send password reset link.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const strength = evaluatePasswordStrength(password);
    if (!strength.isValid) {
      setError('Password must be at least 8 characters long and contain at least one letter and one number.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter.');
      return;
    }

    if (!resetToken.trim()) {
      setError('Missing or invalid reset token. Please click the link in your email.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken.trim(), newPassword: password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to reset password');
      }

      if (data?.user && data?.token && !data?.requireLogin) {
        const userProfile: UserProfileData = {
          id: data.user.id,
          email: data.user.email,
          displayName: data.user.displayName || data.user.email.split('@')[0],
          role: data.user.role || 'owner',
          studio: data.user.studio || 'SSN Pictures Studio',
          color: '#f59e0b',
        };
        onAuthSuccess(userProfile, data.token, false);
        onClose();
      } else {
        if (data?.user?.email) {
          setEmail(data.user.email);
        }
        setPassword('');
        setConfirmPassword('');
        setSuccessMessage(data?.message || 'Password set successfully! Please sign in with your new password.');
        setMode('login');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to reset password. Link may have expired.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'forgot-password') return handleForgotPassword(e);
    if (mode === 'reset-password') return handleResetPassword(e);

    if (mode === 'beta-request') {
      setError(null);
      setSuccessMessage(null);
      if (!displayName.trim() || !email.trim()) {
        setError('Please enter your name and a valid email address.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please agree to the Terms of Service and Privacy Policy to continue.');
        return;
      }
      setIsLoading(true);
      try {
        const res = await fetch('/api/v1/system/beta-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: displayName.trim(),
            email: email.trim().toLowerCase(),
            note: betaNote.trim() || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Could not submit beta access request.');
        }
        if (data?.status === 'already_approved') {
          setSuccessMessage(`${email.trim().toLowerCase()} is already approved! Use Early Access Sign In or Continue with Google.`);
        } else {
          setSuccessMessage(`Beta request submitted for ${email.trim().toLowerCase()}. Once approved, you can sign in with Google or email.`);
        }
      } catch (err: any) {
        setError(err?.message || 'Could not submit beta access request.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    setError(null);

    if (mode === 'register') {
      const strength = evaluatePasswordStrength(password);
      if (!strength.isValid) {
        setError('Password must be at least 8 characters long and contain at least one letter and one number.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please agree to the Terms of Service and Privacy Policy to create an account.');
        return;
      }
    }

    setIsLoading(true);

    try {
      const data = await authenticateWithApi({
        mode,
        email,
        password,
        displayName,
        acceptedTerms: mode === 'register' ? acceptedTerms : undefined,
      });

      const userProfile = buildUserProfile(data.user, email.trim());
      onAuthSuccess(userProfile, data.token, mode === 'register');
      onClose();
    } catch (err: any) {
      setError(err.message || 'An unexpected authentication error occurred.');
    } finally {
      setIsLoading(false);
    }
  };

  const localDemoMode = isLocalDemoModeEnabled();

  const handleLocalDemoSignIn = () => {
    setError(null);
    const demoEmail = email.trim() || 'demo@openscript.local';
    const data = handleLocalStudioAuth(
      mode === 'register' ? 'register' : 'login',
      demoEmail,
      password,
      displayName || 'Demo Writer'
    );
    onAuthSuccess(buildUserProfile(data.user, demoEmail), data.token, false);
    onClose();
  };

  const {
    sheetRef,
    handleTouchHandlers,
    sheetTouchHandlers,
    sheetStyle,
  } = useBottomSheetSwipe({
    enabled: !isCompulsory,
    onClose,
  });

  if (!isOpen) return null;

  const headingText =
    mode === 'login'
      ? 'Sign In to OpenScript'
      : mode === 'register'
      ? 'Create your studio'
      : mode === 'beta-request'
      ? 'Request Early Access'
      : mode === 'forgot-password'
      ? 'Reset your password'
      : 'Set a new password';

  const submitLabelText =
    mode === 'login'
      ? 'Sign in to Studio'
      : mode === 'register'
      ? 'Create Studio Account'
      : mode === 'beta-request'
      ? 'Request Beta Access'
      : mode === 'forgot-password'
      ? 'Send reset link'
      : 'Set New Password & Sign In';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setSuccessMessage(null);
    triggerClapSnap();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface px-4 sm:px-6 py-4 sm:py-6 overflow-hidden select-none"
      onClick={!isCompulsory ? onClose : undefined}
    >
      {/* Interactive Particle Flow Canvas */}
      <LoginFlowBackdrop theme={theme} parallaxTargetRef={backdropParallaxRef} />

      {/* Editorial Background Pictorial Layer: Clapperboard, Script Sheets & Fountain Pen */}
      <div
        ref={backdropParallaxRef}
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden text-light-on-surface dark:text-dark-on-surface opacity-30 md:opacity-25 transition-transform duration-300 ease-out"
        style={{
          transform: 'translate3d(var(--flow-px, 0px), var(--flow-py, 0px), 0)',
        }}
      >
        {/* Top-Left: Director's Clapperboard */}
        <svg
          className="absolute -left-5 top-12 w-44 h-44 md:-left-4 md:top-20 md:w-72 md:h-72 -rotate-12 animate-studio-float"
          viewBox="0 0 240 240"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <g
            style={{
              transformOrigin: '36px 74px',
              transform: isClapSnapping ? 'rotate(0deg)' : isEmailFocused ? 'rotate(-4deg)' : 'rotate(-14deg)',
              transition: 'transform 220ms cubic-bezier(0.2, 0, 0, 1)',
            }}
          >
            <rect x="34" y="48" width="168" height="26" rx="3" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
            <polygon points="34,48 58,48 72,74 34,74" fill="currentColor" />
            <polygon points="88,48 118,48 132,74 102,74" fill="currentColor" />
            <polygon points="148,48 178,48 192,74 162,74" fill="currentColor" />
          </g>
          <rect x="34" y="74" width="168" height="118" rx="4" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <rect x="34" y="74" width="168" height="22" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <polygon points="34,96 58,96 72,74 34,74" fill="currentColor" />
          <polygon points="88,96 118,96 132,74 102,74" fill="currentColor" />
          <polygon points="148,96 178,96 192,74 162,74" fill="currentColor" />
          <line x1="48" y1="120" x2="188" y2="120" />
          <line x1="48" y1="144" x2="188" y2="144" />
          <line x1="48" y1="168" x2="188" y2="168" />
          <line x1="102" y1="120" x2="102" y2="168" />
          <line x1="148" y1="120" x2="148" y2="168" />
          <circle cx="44" cy="85" r="2.5" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <circle cx="52" cy="85" r="2.5" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
        </svg>

        {/* Bottom-Right: Script Pages & Fountain Pen */}
        <svg
          className="absolute -right-5 bottom-8 w-48 h-48 md:-right-4 md:bottom-12 md:w-80 md:h-80 rotate-6 animate-studio-float-reverse"
          viewBox="0 0 260 260"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="58" y="34" width="136" height="176" rx="3" transform="rotate(4 126 122)" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <rect x="50" y="42" width="136" height="176" rx="3" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <circle cx="66" cy="70" r="4" fill="currentColor" />
          <circle cx="66" cy="130" r="2" fill="currentColor" />
          <circle cx="66" cy="190" r="4" fill="currentColor" />
          <line x1="84" y1="72" x2="156" y2="72" strokeWidth="2.5" />
          <line x1="84" y1="88" x2="168" y2="88" />
          <line x1="84" y1="98" x2="160" y2="98" />
          <line x1="110" y1="118" x2="142" y2="118" strokeWidth="2.5" />
          <line x1="96" y1="130" x2="154" y2="130" />
          <line x1="96" y1="140" x2="148" y2="140" />
          <line x1="84" y1="162" x2="166" y2="162" />
          <line x1="84" y1="172" x2="138" y2="172" />
          <path
            d="M84 188 Q 104 182, 118 188 T 154 186"
            strokeWidth="2"
            style={{
              transformBox: 'fill-box',
              transformOrigin: 'left center',
              transform: isWritingAnim ? 'scaleX(1)' : 'scaleX(0)',
              opacity: isWritingAnim ? 1 : 0,
              transition: 'transform 360ms cubic-bezier(0.2, 0, 0, 1), opacity 180ms ease-out',
            }}
          />
          <g
            style={{
              transformBox: 'fill-box',
              transformOrigin: 'center',
              transform: isWritingAnim ? 'translate(-44px, -20px) rotate(-20deg)' : 'translate(0px, 0px) rotate(-32deg)',
              transition: 'transform 360ms cubic-bezier(0.2, 0, 0, 1)',
            }}
          >
            <rect x="188" y="88" width="12" height="106" rx="2" fill="currentColor" />
            <path d="M188 194 L194 214 L200 194 Z" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
            <line x1="194" y1="201" x2="194" y2="214" />
            <circle cx="194" cy="200" r="1.5" fill="currentColor" />
            <line x1="200" y1="94" x2="205" y2="94" />
            <line x1="205" y1="94" x2="205" y2="132" />
          </g>
        </svg>

        {/* Bottom-Left: Index Beat Card */}
        <svg
          className="hidden lg:block absolute left-14 bottom-16 w-48 h-36 -rotate-6 animate-studio-float"
          viewBox="0 0 180 120"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="12" y="16" width="156" height="92" rx="4" className="fill-light-surface-container-lowest dark:fill-dark-surface-container-low" />
          <line x1="12" y1="36" x2="168" y2="36" />
          <line x1="24" y1="54" x2="152" y2="54" />
          <line x1="24" y1="70" x2="152" y2="70" />
          <line x1="24" y1="86" x2="120" y2="86" />
        </svg>
      </div>

      {/* Minimal Top Utility Bar */}
      <header
        className="relative z-10 w-full max-w-5xl mx-auto flex items-center justify-between gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <OpenScriptLogo />

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle studio theme"
          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-sm transition-colors duration-state-change ease-state-change"
        >
          <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
            {theme === 'dark' ? 'light_mode' : 'dark_mode'}
          </span>
          <span>{theme === 'dark' ? 'Light studio' : 'Dark studio'}</span>
        </button>
      </header>

      {/* Centered Auth Card (Slide-up bottom sheet on mobile < 640px) */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto flex items-end sm:items-center justify-center py-2 sm:py-6">
        <div
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-heading"
          data-testid="responsive-bottom-sheet"
          style={sheetStyle}
          onClick={(e) => e.stopPropagation()}
          {...sheetTouchHandlers}
          className="fixed inset-x-0 bottom-0 sm:relative sm:inset-auto sm:bottom-auto w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t sm:border border-light-outline-variant dark:border-dark-outline-variant studio-dialog-shadow p-6 sm:p-8 flex flex-col gap-5 pb-[max(env(safe-area-inset-bottom,16px),24px)] sm:pb-8"
        >
          <MobileSheetHandle touchHandlers={!isCompulsory ? handleTouchHandlers : undefined} />

          <header className="flex items-start justify-between gap-4">
            <h1 id="login-heading" className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
              {headingText}
            </h1>
            {!isCompulsory && (
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] sm:min-w-8 sm:min-h-8 flex items-center justify-center rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors"
                title="Close"
                aria-label="Close authentication modal"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </header>

          {error && (
            <div className="px-3 py-2.5 rounded bg-light-error-container dark:bg-dark-error-container border border-light-error/30 dark:border-dark-error/30 flex flex-col gap-2 font-body text-body-sm text-light-on-error-container dark:text-dark-on-error-container">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {error.toLowerCase().includes('already exists') && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="self-start px-3 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm"
                >
                  Switch to Sign In →
                </button>
              )}
              {(error.toLowerCase().includes('invited') || error.toLowerCase().includes('switch to "create')) && (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="self-start px-3 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm"
                >
                  Activate Account &amp; Set Password →
                </button>
              )}
            </div>
          )}

          {successMessage && (
            <div className="px-3 py-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-success/40 flex items-start gap-2 font-body text-body-sm text-success">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === 'forgot-password' && (
              <>
                <p className="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Enter your account email and we will send a 60-minute single-use password reset link.
                </p>
                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Email address
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onFocus={() => setIsEmailFocused(true)}
                    onBlur={() => setIsEmailFocused(false)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      triggerPenAnimation();
                    }}
                    placeholder="elena@mercerfilm.org"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[44px] mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container disabled:opacity-50 transition-colors duration-state-change"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending reset link…</span>
                    </>
                  ) : (
                    <span>{submitLabelText}</span>
                  )}
                </button>
              </>
            )}

            {mode === 'reset-password' && (
              <>
                <label className="flex flex-col gap-1.5 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      New password
                    </span>
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      8+ chars, letters &amp; numbers
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        triggerPenAnimation();
                      }}
                      placeholder="Enter new password"
                      className="w-full min-h-[44px] sm:min-h-0 pl-3 pr-10 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </label>

                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Confirm password
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={isLoading || !pwStrength.isValid || password !== confirmPassword}
                  className="w-full min-h-[44px] mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container disabled:opacity-50 transition-colors duration-state-change"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving new password…</span>
                    </>
                  ) : (
                    <span>{submitLabelText}</span>
                  )}
                </button>
              </>
            )}

            {mode === 'beta-request' && (
              <>
                <p className="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Request access to OpenScript Studio. Enter your details for review and we&rsquo;ll email you once approved.
                </p>

                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Full name
                  </span>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      triggerPenAnimation();
                    }}
                    placeholder="Your name"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Email address
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onFocus={() => setIsEmailFocused(true)}
                    onBlur={() => setIsEmailFocused(false)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      triggerPenAnimation();
                    }}
                    placeholder="you@studio.com"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Role / Project note <span className="font-normal opacity-60">(optional)</span>
                  </span>
                  <input
                    type="text"
                    value={betaNote}
                    onChange={(e) => {
                      setBetaNote(e.target.value);
                      triggerPenAnimation();
                    }}
                    placeholder="Screenwriter / Director — Feature film"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  />
                </label>

                <label className="flex items-start gap-2.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-light-outline-variant dark:border-dark-outline-variant accent-light-primary dark:accent-dark-primary shrink-0"
                  />
                  <span>
                    I agree to the{' '}
                    <a href="/terms" className="underline text-light-primary dark:text-dark-primary">
                      Terms of Service
                    </a>{' '}
                    and{' '}
                    <a href="/privacy" className="underline text-light-primary dark:text-dark-primary">
                      Privacy Policy
                    </a>
                    .
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isLoading || isGoogleLoading || !acceptedTerms}
                  className="w-full min-h-[44px] mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container disabled:opacity-50 transition-colors duration-state-change"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting request…</span>
                    </>
                  ) : (
                    <span>{submitLabelText}</span>
                  )}
                </button>
              </>
            )}

            {(mode === 'login' || mode === 'register') && (
              <>
                {mode === 'register' && (
                  <label className="flex flex-col gap-1.5 w-full">
                    <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Display name
                    </span>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value);
                        triggerPenAnimation();
                      }}
                      placeholder="Elena Mercer"
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1.5 w-full">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Email address
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onFocus={() => setIsEmailFocused(true)}
                    onBlur={() => setIsEmailFocused(false)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      triggerPenAnimation();
                    }}
                    placeholder="elena@mercerfilm.org"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  />
                </label>

                <div className="flex flex-col gap-1.5 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-password-input" className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot-password')}
                        className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="auth-password-input"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'register' ? 8 : 6}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        triggerPenAnimation();
                      }}
                      placeholder="Enter your password"
                      className="w-full min-h-[44px] sm:min-h-0 pl-3 pr-10 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute right-2 inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>

                  {mode === 'register' && password.length > 0 && (
                    <div className="pt-1 flex flex-col gap-1">
                      <div className="flex items-center justify-between font-label text-label-sm">
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Strength
                        </span>
                        <span className={pwStrength.score >= 3 ? 'text-success' : 'text-warning'}>
                          {pwStrength.label}
                        </span>
                      </div>
                      <div className="h-1 w-full bg-light-surface-container-high dark:bg-dark-surface-container-highest rounded-full overflow-hidden flex gap-1">
                        <div className={`h-full flex-1 rounded-full ${pwStrength.score >= 1 ? pwStrength.color : 'bg-transparent'}`} />
                        <div className={`h-full flex-1 rounded-full ${pwStrength.score >= 2 ? pwStrength.color : 'bg-transparent'}`} />
                        <div className={`h-full flex-1 rounded-full ${pwStrength.score >= 3 ? pwStrength.color : 'bg-transparent'}`} />
                        <div className={`h-full flex-1 rounded-full ${pwStrength.score >= 4 ? pwStrength.color : 'bg-transparent'}`} />
                      </div>
                    </div>
                  )}
                </div>

                {mode === 'register' && (
                  <label className="flex items-start gap-2.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-light-outline-variant dark:border-dark-outline-variant accent-light-primary dark:accent-dark-primary shrink-0"
                    />
                    <span>
                      I agree to the{' '}
                      <a href="/terms" className="underline text-light-primary dark:text-dark-primary">
                        Terms of Service
                      </a>{' '}
                      and{' '}
                      <a href="/privacy" className="underline text-light-primary dark:text-dark-primary">
                        Privacy Policy
                      </a>
                      .
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={isLoading || (mode === 'register' && (!pwStrength.isValid || !acceptedTerms))}
                  className="w-full min-h-[44px] mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container disabled:opacity-50 transition-colors duration-state-change"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Opening studio…</span>
                    </>
                  ) : (
                    <span>{submitLabelText}</span>
                  )}
                </button>

                {localDemoMode && (
                  <button
                    type="button"
                    data-testid="local-demo-auth-button"
                    onClick={handleLocalDemoSignIn}
                    disabled={isLoading || isGoogleLoading}
                    className="w-full min-h-[44px] px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors disabled:opacity-50"
                  >
                    Continue in Local Demo Mode
                  </button>
                )}
              </>
            )}

            {(mode === 'login' || mode === 'register') && enableGoogleOauth && (
              <>
                <div className="flex items-center gap-3 my-0.5">
                  <div className="flex-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    or
                  </span>
                  <div className="flex-1 border-t border-light-outline-variant dark:border-dark-outline-variant" />
                </div>

                <button
                  type="button"
                  data-testid="google-sso-button"
                  onClick={handleGoogleSignIn}
                  disabled={isLoading || isGoogleLoading}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50 transition-colors duration-state-change"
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
          </form>

          <footer className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center gap-1.5">
            {mode === 'beta-request' ? (
              <>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Already approved?
                </span>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                >
                  Early Access Sign In &rarr;
                </button>
              </>
            ) : mode === 'login' ? (
              comingSoonMode ? (
                <>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Need closed beta access?
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode('beta-request')}
                    className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Request Early Access
                  </button>
                </>
              ) : allowPublicSignups ? (
                <>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    New to OpenScript Studio?
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Create account
                  </button>
                </>
              ) : (
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Invite-only studio access. Contact an admin for an invite.
                </span>
              )
            ) : mode === 'register' ? (
              <>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Already have an account?
                </span>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                >
                  Sign in
                </button>
              </>
            ) : (
              <>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Remembered your password?
                </span>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                >
                  Back to sign in
                </button>
              </>
            )}
          </footer>

          <p className="sm:hidden text-center font-label text-label-sm text-light-on-surface-variant/80 dark:text-dark-on-surface-variant/80 -mt-1 flex items-center justify-center gap-2 flex-wrap">
            <span>By continuing, you agree to our</span>
            <a href="/terms" className="underline hover:text-light-primary dark:hover:text-dark-primary">
              Terms of Service
            </a>
            <span>&amp;</span>
            <a href="/privacy" className="underline hover:text-light-primary dark:hover:text-dark-primary">
              Privacy Policy
            </a>
          </p>
        </div>
      </main>

      {/* Quiet Studio Footer (desktop/tablet; moved inside sheet on mobile so it never occludes bottom CTA) */}
      <footer className="hidden sm:flex relative z-10 w-full max-w-5xl mx-auto items-center justify-center gap-4 py-2 text-center">
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          SSN Pictures · v{CLIENT_APP_VERSION} · Offline-ready PWA · Fountain &amp; FDX
        </span>
        <span className="text-light-outline-variant dark:text-dark-outline-variant">·</span>
        <a
          href="/terms"
          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary underline underline-offset-4"
        >
          Terms of Service
        </a>
        <a
          href="/privacy"
          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary underline underline-offset-4"
        >
          Privacy Policy
        </a>
      </footer>
    </div>
  );
};
