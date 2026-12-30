import React, { useState } from 'react';
import {
  X,
  Users,
  Check,
  Trash2,
  Mail,
  CheckCircle2,
  AlertCircle,
  RotateCw,
  Send,
  Link,
  ChevronDown,
} from 'lucide-react';
import { CollaboratorRole, CollaboratorProfile } from '@openscript/screenplay-schema';

export interface LiveAwarenessPeer {
  clientId: number;
  userId: string;
  displayName: string;
  color: string;
  role: string;
  isTyping?: boolean;
  activeScene?: string;
}

interface WordShareSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  collaborators: CollaboratorProfile[];
  awarenessPeers?: LiveAwarenessPeer[];
  onInviteCollaborator: (email: string, role: CollaboratorRole) => Promise<{ success: boolean; isDuplicate?: boolean; message?: string; inviteUrl?: string } | void> | void;
  onResendInvite?: (userId: string) => Promise<boolean> | void;
  onUpdateRole: (userId: string, role: CollaboratorRole) => void;
  onRemoveCollaborator: (userId: string) => void;
  currentUserRole: CollaboratorRole;
  documentTitle: string;
  documentId?: string;
  collabMode?: 'revisions' | 'live';
  onChangeCollabMode?: (nextMode: 'revisions' | 'live') => Promise<void> | void;
}

const ROLE_OPTIONS: { role: CollaboratorRole; label: string }[] = [
  { role: 'co-writer', label: 'Co-Writer' },
  { role: 'commenter', label: 'Commenter' },
  { role: 'reader', label: 'Reader' },
];

interface RoleSelectProps {
  value: CollaboratorRole;
  onChange: (role: CollaboratorRole) => void;
  compact?: boolean;
  ariaLabel?: string;
}

const RoleSelect: React.FC<RoleSelectProps> = ({ value, onChange, compact = false, ariaLabel }) => (
  <div className={`relative ${compact ? 'shrink-0' : 'flex-1'}`}>
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value as CollaboratorRole)}
      className={`w-full appearance-none bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-outline dark:hover:border-dark-outline focus:outline-none focus:border-light-primary dark:focus:border-dark-primary transition-colors cursor-pointer ${
        compact ? 'pl-2.5 pr-7 py-1 text-[11px]' : 'pl-3 pr-8 py-1.5 text-xs'
      }`}
    >
      {ROLE_OPTIONS.map((opt) => (
        <option key={opt.role} value={opt.role}>
          {opt.label}
        </option>
      ))}
    </select>
    <ChevronDown
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant ${
        compact ? 'right-2 w-3 h-3' : 'right-2.5 w-3.5 h-3.5'
      }`}
    />
  </div>
);

export const WordShareSidebar: React.FC<WordShareSidebarProps> = ({
  isOpen,
  onClose,
  collaborators,
  awarenessPeers = [],
  onInviteCollaborator,
  onResendInvite,
  onUpdateRole,
  onRemoveCollaborator,
  currentUserRole,
  documentId,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('co-writer');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isInviting, setIsInviting] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);

  const isOwner = currentUserRole === 'owner';

  // Deduplicate collaborators by email or userId
  const uniqueCollaborators = React.useMemo(() => {
    const seenEmails = new Set<string>();
    const seenUserIds = new Set<string>();
    let seenOwner = false;
    const list: CollaboratorProfile[] = [];

    for (const collab of collaborators) {
      if (!collab) continue;
      const email = (collab.email || '').trim().toLowerCase();
      const userId = collab.userId || '';
      const isOwnerRole = collab.role === 'owner';

      if (isOwnerRole) {
        if (!seenOwner) {
          seenOwner = true;
          if (email) seenEmails.add(email);
          if (userId) seenUserIds.add(userId);
          list.push(collab);
        }
        continue;
      }

      if (email && seenEmails.has(email)) continue;
      if (userId && seenUserIds.has(userId)) continue;

      if (email) seenEmails.add(email);
      if (userId) seenUserIds.add(userId);
      list.push(collab);
    }
    return list;
  }, [collaborators]);

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFeedback({ type: 'error', message: 'Please enter a valid email address.' });
      return;
    }

    setIsInviting(true);
    setFeedback(null);
    try {
      const result = await onInviteCollaborator(cleanEmail, inviteRole);
      if (result && typeof result === 'object' && result.isDuplicate) {
        setFeedback({
          type: 'info',
          message: result.message || `${cleanEmail} is already a collaborator.`,
        });
      } else {
        setInviteEmail('');
        setFeedback({
          type: 'success',
          message: `Invitation sent to ${cleanEmail}`,
        });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Failed to send invite. Please check server connection.' });
    } finally {
      setIsInviting(false);
    }
  };

  const handleCopyLink = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?doc=${documentId || ''}&join=true`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleResend = async (userId: string, email: string) => {
    if (!onResendInvite) return;
    setResendingId(userId);
    try {
      const ok = await onResendInvite(userId);
      if (ok) {
        setFeedback({ type: 'success', message: `Invitation resent to ${email}!` });
      } else {
        setFeedback({ type: 'error', message: `Could not resend email. Please try again.` });
      }
    } catch {
      setFeedback({ type: 'error', message: `Error contacting email server.` });
    } finally {
      setResendingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 md:inset-auto md:top-[calc(var(--studio-banner-height,0px)+3.25rem)] md:right-4 z-50 flex justify-end pointer-events-none">
      {/* Backdrop for mobile */}
      <div 
        className="fixed inset-0 bg-black/45 dark:bg-black/60 backdrop-blur-xs transition-opacity md:hidden pointer-events-auto"
        onClick={onClose}
      />

      {/* Compact Share Panel */}
      <aside className="pointer-events-auto relative w-full md:w-[340px] max-h-[85vh] md:max-h-[calc(100vh-5.5rem)] bg-light-surface-container-low dark:bg-dark-surface-container-low border-t md:border border-light-outline-variant dark:border-dark-outline-variant rounded-t-2xl md:rounded-2xl studio-dialog-shadow flex flex-col pb-[env(safe-area-inset-bottom,0px)] text-light-on-surface dark:text-dark-on-surface z-10 animate-fadeIn overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">Share &amp; Collaborators</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close share panel"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
            title="Close Share Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-4 py-3 space-y-3">
          
          {/* Invite Section (Owner Only) */}
          {isOwner && (
            <div className="space-y-2 pb-3 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <form onSubmit={handleSendInvite} className="space-y-2">
                <div className="relative">
                  <Mail className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant" />
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="Invite by email..."
                    className="w-full pl-8 pr-3 py-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary transition-colors"
                  />
                </div>

                <div className="flex gap-2">
                  <RoleSelect
                    value={inviteRole}
                    onChange={setInviteRole}
                    ariaLabel="Invite role"
                  />

                  <button
                    type="submit"
                    disabled={isInviting || !inviteEmail}
                    className="px-3.5 py-1.5 bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold rounded-lg transition-opacity flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    {isInviting ? (
                      <RotateCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Share
                  </button>
                </div>
              </form>

              {/* Feedback toast banner */}
              {feedback && (
                <div
                  className={`p-2 rounded-lg text-xs flex items-center gap-2 border ${
                    feedback.type === 'success'
                      ? 'bg-success/10 border-success/30 text-success'
                      : feedback.type === 'info'
                      ? 'bg-collab-1/10 border-collab-1/30 text-collab-1'
                      : 'bg-red-500/10 border-red-500/30 text-red-500'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Collaborators List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Collaborators ({uniqueCollaborators.length})
              </span>
              <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                {awarenessPeers.length} online
              </span>
            </div>

            <div className="space-y-1.5">
              {uniqueCollaborators.map((collab) => {
                const isSelf = currentUserRole === 'owner' && collab.role === 'owner';
                const displayName = collab.displayName || (collab.role === 'owner' ? 'Owner' : 'Co-Writer');
                const initial = displayName.charAt(0).toUpperCase();
                const isOnline = awarenessPeers.some((p) => 
                  p.userId === collab.userId || 
                  (collab.displayName && p.displayName?.toLowerCase() === collab.displayName.toLowerCase()) || 
                  (isSelf && p.role === 'owner')
                );
                const isActivelyWriting = awarenessPeers.some((p) => 
                  (p.userId === collab.userId || (collab.displayName && p.displayName?.toLowerCase() === collab.displayName.toLowerCase()) || (isSelf && p.role === 'owner')) && 
                  p.isTyping
                );
                const isInvited = collab.status === 'pending';

                return (
                  <div
                    key={collab.userId || collab.email}
                    className="px-2.5 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-xl studio-card-shadow flex items-center justify-between gap-2.5 group"
                  >
                    {/* User Info with Avatar & Real-time Indicator */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold text-white shadow-sm"
                          style={{ backgroundColor: collab.color || '#0B57D0' }}
                        >
                          {initial}
                        </span>
                        {isOnline ? (
                          <span 
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container animate-pulse" 
                            title="Editing in real time" 
                          />
                        ) : isInvited ? (
                          <span 
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-warning ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" 
                            title="Invitation pending" 
                          />
                        ) : (
                          <span 
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-light-outline dark:bg-dark-outline ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" 
                            title="Offline" 
                          />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate max-w-[145px]">
                          {displayName}
                        </div>

                        <div className="text-[11px] truncate">
                          {isActivelyWriting ? (
                            <span className="text-light-primary dark:text-dark-primary font-medium">Typing now...</span>
                          ) : isOnline ? (
                            <span className="text-success font-medium">Online</span>
                          ) : isInvited ? (
                            <span className="text-warning">Pending</span>
                          ) : (
                            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{collab.email || 'Registered writer'}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions: Resend / Role Selector / Delete */}
                    <div className="flex items-center gap-1 shrink-0">
                      {isInvited && isOwner && onResendInvite && (
                        <button
                          type="button"
                          onClick={() => handleResend(collab.userId, collab.email)}
                          disabled={resendingId === collab.userId}
                          title="Resend invitation email"
                          className="px-2 py-1 bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary text-[10px] font-semibold rounded transition-opacity hover:opacity-80 flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCw className={`w-3 h-3 ${resendingId === collab.userId ? 'animate-spin' : ''}`} />
                          Resend
                        </button>
                      )}

                      {isOwner && collab.role !== 'owner' ? (
                        <div className="flex items-center gap-1.5">
                          <RoleSelect
                            compact
                            value={collab.role}
                            onChange={(role) => onUpdateRole(collab.userId, role)}
                            ariaLabel={`Role for ${displayName}`}
                          />
                          <button
                            type="button"
                            onClick={() => onRemoveCollaborator(collab.userId)}
                            className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                            title="Remove collaborator"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : collab.role === 'owner' ? (
                        <span className="text-[10px] px-1.5 py-0.5 bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary rounded font-mono font-semibold">
                          Owner
                        </span>
                      ) : (
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize px-2 py-1 font-mono">
                          {collab.role}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex items-center gap-1.5 text-xs font-semibold text-light-primary dark:text-dark-primary hover:underline transition-colors cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-success" /> : <Link className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Link copied!' : 'Copy link'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
};
