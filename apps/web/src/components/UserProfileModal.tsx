import React, { useEffect, useState } from 'react';
import { BottomSheetModal } from './BottomSheetModal';
import { 
  X, 
  User, 
  Mail, 
  Shield, 
  CheckCircle, 
  LogOut, 
  Edit2, 
  Check, 
  Building2, 
  Lock,
  KeyRound,
  Laptop,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  ShieldCheck,
  Bot
} from 'lucide-react';
import { McpAccessPanel } from './McpAccessPanel';
import { CollaboratorRole, PlanTier, PlatformRole, UserAccountStatus } from '@openscript/screenplay-schema';

export interface UserProfileData {
  id: string;
  email: string;
  displayName: string;
  role: CollaboratorRole;
  platformRole?: PlatformRole;
  planTier?: PlanTier;
  status?: UserAccountStatus;
  studio?: string;
  color?: string;
  isOnline?: boolean;
  earlyAccessWelcome?: boolean;
  acceptedTermsVersion?: string | null;
  acceptedTermsAt?: string | null;
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  color: string;
  hasLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
} {
  const hasLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);

  let score = 0;
  if (hasLength) score += 1;
  if (hasLetter) score += 1;
  if (hasNumber) score += 1;
  if (hasSpecial || password.length >= 12) score += 1;

  const isValid = hasLength && hasLetter && hasNumber;

  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500', hasLength, hasLetter, hasNumber, hasSpecial, isValid };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500', hasLength, hasLetter, hasNumber, hasSpecial, isValid };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-blue-500', hasLength, hasLetter, hasNumber, hasSpecial, isValid };
  return { score: 4, label: 'Strong', color: 'bg-emerald-500', hasLength, hasLetter, hasNumber, hasSpecial, isValid };
}

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfileData;
  authToken?: string | null;
  onUpdateDisplayName?: (newName: string) => Promise<void>;
  onLogout: () => void;
  onOpenLogin: () => void;
  enableMcpPat?: boolean;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  authToken,
  onUpdateDisplayName,
  onLogout,
  onOpenLogin,
  enableMcpPat = true,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'ai-mcp'>('profile');

  useEffect(() => {
    if (!enableMcpPat && activeTab === 'ai-mcp') {
      setActiveTab('profile');
    }
  }, [enableMcpPat, activeTab]);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(user.displayName);
  const [isSaving, setIsSaving] = useState(false);

  // Security & Password Form States
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Session Revocation States
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeSuccess, setRevokeSuccess] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  if (!isOpen) return null;

  const pwStrength = evaluatePasswordStrength(newPassword);

  const handleSaveName = async () => {
    if (!nameInput.trim()) return;
    setIsSaving(true);
    try {
      if (onUpdateDisplayName) {
        await onUpdateDisplayName(nameInput.trim());
      }
      setIsEditingName(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Please enter your current password.');
      return;
    }

    if (!pwStrength.isValid) {
      setPwError('New password must be at least 8 characters long and contain both letters and numbers.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match. Please verify.');
      return;
    }

    setPwLoading(true);

    try {
      const token = authToken || localStorage.getItem('openscript_auth_token');
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to change password. Please check your current password.');
      }

      setPwSuccess('Password updated successfully! All other active sessions have been secured.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPwError(err.message || 'Failed to update password.');
    } finally {
      setPwLoading(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    setRevokeError(null);
    setRevokeSuccess(null);
    setRevokeLoading(true);

    try {
      const token = authToken || localStorage.getItem('openscript_auth_token');
      const res = await fetch('/api/v1/auth/revoke-all-sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to revoke other sessions.');
      }

      setRevokeSuccess('All other device sessions have been signed out successfully.');
    } catch (err: any) {
      setRevokeError(err.message || 'Failed to sign out other devices.');
    } finally {
      setRevokeLoading(false);
    }
  };

  const roleBadgeStyles: Record<CollaboratorRole, { label: string; bg: string; text: string; border: string }> = {
    owner: {
      label: 'Production Owner',
      bg: 'bg-light-secondary-container dark:bg-dark-secondary-container',
      text: 'text-light-primary dark:text-dark-primary',
      border: 'border-light-primary/25 dark:border-dark-primary/25',
    },
    'co-writer': {
      label: 'Co-Writer / Screenwriter',
      bg: 'bg-collab-1/10',
      text: 'text-collab-1',
      border: 'border-collab-1/25',
    },
    guest: {
      label: 'Invited Guest (Comments & Feedback)',
      bg: 'bg-light-secondary-container dark:bg-dark-secondary-container',
      text: 'text-light-secondary dark:text-dark-secondary',
      border: 'border-light-secondary/25 dark:border-dark-secondary/25',
    },
    commenter: {
      label: 'Producer / Commenter',
      bg: 'bg-revision-pink/10',
      text: 'text-revision-pink',
      border: 'border-revision-pink/25',
    },
    reader: {
      label: 'Read-Only Script Reader',
      bg: 'bg-light-surface-container-low dark:bg-dark-surface-container',
      text: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
      border: 'border-light-outline-variant dark:border-dark-outline-variant',
    },
  };

  const currentRoleStyle = roleBadgeStyles[user.role] || roleBadgeStyles.owner;
  const avatarColor = user.color || '#0B57D0';

  return (
    <BottomSheetModal onClose={onClose} sheetClassName="max-w-lg">
        {/* Modal Header */}
        <div className="relative p-6 pb-4 bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant dark:border-dark-outline-variant flex items-start justify-between">
          <div className="flex items-center gap-4">
            <div 
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-bold text-white shadow-sm"
              style={{ backgroundColor: avatarColor }}
            >
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-medium border ${currentRoleStyle.bg} ${currentRoleStyle.text} ${currentRoleStyle.border}`}>
                  {currentRoleStyle.label}
                </span>
                {user.isOnline ? (
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono bg-success/10 text-success border border-success/25" title="Active now">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
                    </span>
                    Active Now
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant" title="Offline">
                    <span className="inline-flex rounded-full h-2 w-2 bg-light-outline dark:bg-dark-outline"></span>
                    Offline
                  </span>
                )}
              </div>
              <h2 className="text-xl font-bold text-light-on-surface dark:text-dark-on-surface mt-1 flex items-center gap-2">
                {user.displayName}
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-6 pt-3 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`pb-2.5 px-3 text-xs font-mono font-semibold transition-all relative flex items-center gap-1.5 cursor-pointer border-b-2 -mb-[1px] ${
              activeTab === 'profile'
                ? 'text-light-primary dark:text-dark-primary border-light-primary dark:border-dark-primary'
                : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Studio Profile</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`pb-2.5 px-3 text-xs font-mono font-semibold transition-all relative flex items-center gap-1.5 cursor-pointer border-b-2 -mb-[1px] ${
              activeTab === 'security'
                ? 'text-light-primary dark:text-dark-primary border-light-primary dark:border-dark-primary'
                : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Security &amp; Password</span>
          </button>

          {enableMcpPat && (
          <button
            type="button"
            onClick={() => setActiveTab('ai-mcp')}
            className={`pb-2.5 px-3 text-xs font-mono font-semibold transition-all relative flex items-center gap-1.5 cursor-pointer border-b-2 -mb-[1px] ${
              activeTab === 'ai-mcp'
                ? 'text-light-primary dark:text-dark-primary border-light-primary dark:border-dark-primary'
                : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI &amp; MCP</span>
          </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {activeTab === 'profile' && (
            <>
              {/* Display Name Section */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-mono uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" /> Screenplay Display Name
                </label>
                <div className="flex items-center justify-between p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                  {isEditingName ? (
                    <div className="flex items-center gap-2 w-full">
                      <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        disabled={isSaving}
                        className="flex-1 px-2.5 py-1 text-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary rounded-lg text-light-on-surface dark:text-dark-on-surface focus:outline-none"
                        autoFocus
                      />
                      <button
                        onClick={handleSaveName}
                        disabled={isSaving}
                        className="p-1.5 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary transition-opacity hover:opacity-90 cursor-pointer"
                        title="Save"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setNameInput(user.displayName);
                          setIsEditingName(false);
                        }}
                        className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer"
                        title="Cancel"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <h3 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
                        {user.displayName}
                      </h3>
                      <button
                        onClick={() => setIsEditingName(true)}
                        className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary rounded transition-colors cursor-pointer"
                        title="Edit display name"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5 font-mono">
                  <Mail className="w-3.5 h-3.5 opacity-60" />
                  <span>{user.email}</span>
                </p>
              </div>

              {/* Basic Info Cards */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                  <span className="text-[10px] font-mono uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-light-primary dark:text-dark-primary" /> Studio Organization
                  </span>
                  <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                    {user.studio || 'SSN Pictures Studio'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                  <span className="text-[10px] font-mono uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1">
                    <Shield className="w-3 h-3 text-success" /> Account Status
                  </span>
                  <span className="text-xs font-semibold text-success flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" /> Verified Screenwriter
                  </span>
                </div>
              </div>
            </>
          )}

          {activeTab === 'security' && (
            <div className="space-y-6">
              {/* Change Password Sub-section */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 pb-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant">
                  <KeyRound className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-light-on-surface dark:text-dark-on-surface">
                    Change Studio Password
                  </h3>
                </div>

                {pwError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5 text-xs text-red-500 font-mono animate-fadeIn">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwError}</span>
                  </div>
                )}

                {pwSuccess && (
                  <div className="p-3 bg-success/10 border border-success/30 rounded-xl flex items-start gap-2.5 text-xs text-success font-mono animate-fadeIn">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwSuccess}</span>
                  </div>
                )}

                <form onSubmit={handleChangePassword} className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">Current Password</label>
                    <div className="relative group">
                      <Lock className="absolute left-3.5 top-3 w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors" />
                      <input
                        type={showCurrentPw ? 'text' : 'password'}
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant focus:border-light-primary dark:focus:border-dark-primary rounded-xl pl-10 pr-10 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/50 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPw(!showCurrentPw)}
                        className="absolute right-3 top-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                      >
                        {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">New Password</label>
                    <div className="relative group">
                      <Lock className="absolute left-3.5 top-3 w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors" />
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant focus:border-light-primary dark:focus:border-dark-primary rounded-xl pl-10 pr-10 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/50 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw(!showNewPw)}
                        className="absolute right-3 top-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                      >
                        {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {/* Live Password Strength Meter */}
                    {newPassword.length > 0 && (
                      <div className="pt-1.5 space-y-1.5 animate-fadeIn">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Security Strength</span>
                          <span className={`font-semibold ${
                            pwStrength.score >= 3 ? 'text-success' : pwStrength.score === 2 ? 'text-warning' : 'text-red-500'
                          }`}>
                            {pwStrength.label}
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-light-surface-container-low dark:bg-dark-surface-container rounded-full overflow-hidden flex gap-1">
                          <div className={`h-full flex-1 transition-all rounded-full ${pwStrength.score >= 1 ? pwStrength.color : 'bg-transparent'}`} />
                          <div className={`h-full flex-1 transition-all rounded-full ${pwStrength.score >= 2 ? pwStrength.color : 'bg-transparent'}`} />
                          <div className={`h-full flex-1 transition-all rounded-full ${pwStrength.score >= 3 ? pwStrength.color : 'bg-transparent'}`} />
                          <div className={`h-full flex-1 transition-all rounded-full ${pwStrength.score >= 4 ? pwStrength.color : 'bg-transparent'}`} />
                        </div>
                        <div className="flex flex-wrap gap-2 text-[10px] font-mono pt-0.5">
                          <span className={pwStrength.hasLength ? 'text-success' : 'text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60'}>
                            {pwStrength.hasLength ? '✓' : '○'} 8+ characters
                          </span>
                          <span className={pwStrength.hasLetter ? 'text-success' : 'text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60'}>
                            {pwStrength.hasLetter ? '✓' : '○'} Letters
                          </span>
                          <span className={pwStrength.hasNumber ? 'text-success' : 'text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60'}>
                            {pwStrength.hasNumber ? '✓' : '○'} Numbers
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">Confirm New Password</label>
                    <div className="relative group">
                      <Lock className="absolute left-3.5 top-3 w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors" />
                      <input
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant focus:border-light-primary dark:focus:border-dark-primary rounded-xl pl-10 pr-3.5 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/50 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={pwLoading || !pwStrength.isValid || newPassword !== confirmPassword}
                    className="w-full mt-2 py-2 px-3 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 active:scale-[0.98] disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs font-mono shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {pwLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Updating Password...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Save New Password</span>
                      </>
                    )}
                  </button>
                </form>
              </div>

              {/* Session Management Sub-section */}
              <div className="space-y-3 pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant">
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-light-on-surface dark:text-dark-on-surface">
                    Active Devices &amp; Sessions
                  </h3>
                </div>

                <div className="p-3 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-success/10 border border-success/25 flex items-center justify-center text-success">
                      <Laptop className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">Current Device / Browser</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-success/15 text-success">
                          Active Now
                        </span>
                      </div>
                      <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                        Authenticated via SSL &amp; Encrypted Session
                      </span>
                    </div>
                  </div>
                </div>

                {revokeError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-500 font-mono">
                    {revokeError}
                  </div>
                )}

                {revokeSuccess && (
                  <div className="p-3 bg-success/10 border border-success/30 rounded-xl text-xs text-success font-mono">
                    {revokeSuccess}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleRevokeAllSessions}
                  disabled={revokeLoading}
                  className="w-full py-2 px-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high active:scale-[0.98] text-xs font-mono text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {revokeLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Terminating other sessions...</span>
                    </>
                  ) : (
                    <>
                      <LogOut className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                      <span>Sign Out of All Other Devices</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {enableMcpPat && activeTab === 'ai-mcp' && <McpAccessPanel authToken={authToken} />}

          {/* Action Buttons */}
          <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
            <button
              onClick={() => {
                onClose();
                onOpenLogin();
              }}
              className="min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-xs font-mono text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer"
            >
              Switch Account
            </button>

            <button
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="min-h-[44px] sm:min-h-0 flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-xs font-mono text-red-500 border border-red-500/30 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
    </BottomSheetModal>
  );
};
