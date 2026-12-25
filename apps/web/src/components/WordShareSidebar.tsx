import React, { useState } from 'react';
import { 
  X, 
  Users, 
  UserPlus, 
  Copy, 
  Check, 
  Shield, 
  Eye, 
  MessageSquare, 
  Edit3, 
  Trash2,
  Lock,
  Mail,
  Clock,
  CheckCircle2,
  AlertCircle,
  RotateCw,
  Send,
  Link,
  ChevronDown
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

const ROLE_OPTIONS: { role: CollaboratorRole; label: string; desc: string }[] = [
  { role: 'co-writer', label: 'Can edit', desc: 'Can write, edit scenes, format, and edit in real time' },
  { role: 'commenter', label: 'Can comment', desc: 'Can leave margin Comments and feedback' },
  { role: 'reader', label: 'Can view', desc: 'Read-only access with watermarked screenplay view' },
];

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
  documentTitle,
  documentId,
  collabMode = 'revisions',
  onChangeCollabMode,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('co-writer');
  const [inviteMessage, setInviteMessage] = useState('');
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
    if (!inviteEmail || !inviteEmail.includes('@')) {
      setFeedback({ type: 'error', message: 'Please enter a valid email address.' });
      return;
    }

    setIsInviting(true);
    setFeedback(null);
    try {
      const result = await onInviteCollaborator(inviteEmail.trim(), inviteRole);
      if (result && typeof result === 'object' && result.isDuplicate) {
        setFeedback({
          type: 'info',
          message: result.message || `${inviteEmail.trim()} is already a collaborator on this screenplay.`,
        });
      } else {
        setInviteEmail('');
        setInviteMessage('');
        setFeedback({
          type: 'success',
          message: `Invitation successfully sent to ${inviteEmail.trim()}!`,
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
    <div className="fixed inset-y-0 sm:top-[calc(var(--studio-banner-height,0px)+2.75rem)] sm:bottom-7 right-0 z-50 flex">
      {/* Backdrop for mobile */}
      <div 
        className="fixed inset-0 bg-black/45 dark:bg-black/60 backdrop-blur-xs transition-opacity md:hidden"
        onClick={onClose}
      />

      {/* Right Collaboration Drawer */}
      <aside className="relative w-full max-w-sm md:w-96 bg-light-surface-container-low dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant studio-dialog-shadow flex flex-col h-full text-light-on-surface dark:text-dark-on-surface z-10 animate-fadeIn">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">Share &amp; Collaborators</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
            title="Close Share Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          
          {/* Invite Section (Owner Only or Co-Writers with permission) */}
          {isOwner && (
            <div className="space-y-3 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <label className="block text-[11px] font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Invite people
              </label>

              <form onSubmit={handleSendInvite} className="space-y-3">
                {/* Email Input & Role Dropdown */}
                <div className="space-y-2">
                  <div className="relative">
                    <Mail className="absolute left-3 top-2.5 w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" />
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="Enter an email address..."
                      className="w-full pl-9 pr-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-sm text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary transition-colors"
                    />
                  </div>

                  <div className="flex gap-2">
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CollaboratorRole)}
                      className="flex-1 px-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs font-medium text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary cursor-pointer"
                    >
                      {ROLE_OPTIONS.map((opt) => (
                        <option key={opt.role} value={opt.role}>
                          {opt.label} ({opt.role})
                        </option>
                      ))}
                    </select>

                    <button
                      type="submit"
                      disabled={isInviting || !inviteEmail}
                      className="px-4 py-2 bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold rounded-lg transition-opacity flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      {isInviting ? (
                        <RotateCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Share
                    </button>
                  </div>

                  {/* Optional Message */}
                  <textarea
                    value={inviteMessage}
                    onChange={(e) => setInviteMessage(e.target.value)}
                    placeholder="Include a message (optional)"
                    rows={2}
                    className="w-full px-3 py-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary transition-colors resize-none"
                  />
                </div>
              </form>

              {/* Feedback toast banner */}
              {feedback && (
                <div
                  className={`p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                    feedback.type === 'success'
                      ? 'bg-success/10 border-success/30 text-success'
                      : feedback.type === 'info'
                      ? 'bg-collab-1/10 border-collab-1/30 text-collab-1'
                      : 'bg-red-500/10 border-red-500/30 text-red-500'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Collaboration Mode Selector (Owner-controlled) */}
          <div className="space-y-1.5 py-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center justify-between text-xs">
              <span className="text-light-on-surface dark:text-dark-on-surface font-medium">Collaboration Mode</span>
              <span
                className={`font-semibold flex items-center gap-1.5 ${
                  collabMode === 'live' ? 'text-success' : 'text-warning'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    collabMode === 'live' ? 'bg-success animate-pulse' : 'bg-warning'
                  }`}
                />
                {collabMode === 'live' ? 'Live Co-Writing' : 'Revisions (Takes)'}
              </span>
            </div>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant leading-snug">
              {collabMode === 'live'
                ? 'Co-writers can edit unlocked scenes live on the main paper.'
                : 'Co-writers submit Scene Takes for Owner approval; main script stays protected.'}
            </p>
            {isOwner && onChangeCollabMode && (
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => collabMode !== 'revisions' && onChangeCollabMode('revisions')}
                  className={`flex-1 py-1 px-2 rounded text-[11px] font-medium border transition-colors ${
                    collabMode === 'revisions'
                      ? 'bg-warning-container/60 dark:bg-amber-500/20 text-warning dark:text-amber-300 border-warning/50 dark:border-amber-500/50'
                      : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  Revisions (Safe)
                </button>
                <button
                  type="button"
                  onClick={() => collabMode !== 'live' && onChangeCollabMode('live')}
                  className={`flex-1 py-1 px-2 rounded text-[11px] font-medium border transition-colors ${
                    collabMode === 'live'
                      ? 'bg-success-container/60 dark:bg-emerald-500/20 text-success dark:text-emerald-300 border-success/50 dark:border-emerald-500/50'
                      : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  Live Co-Writing
                </button>
              </div>
            )}
          </div>

          {/* Collaborators List (Word-Style Real-Time Presence) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Collaborators ({uniqueCollaborators.length})
              </span>
              <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                {awarenessPeers.length} online
              </span>
            </div>

            <div className="space-y-2">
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
                    className="p-3 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-xl studio-card-shadow flex items-center justify-between gap-3 group"
                  >
                    {/* User Info with Avatar & Real-time Indicator */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative">
                        <span
                          className="inline-flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold text-white shadow-sm"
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
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate max-w-[140px]">
                            {displayName}
                          </span>
                          {collab.role === 'owner' && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary rounded font-mono font-semibold">
                              Owner
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] truncate">
                          {isActivelyWriting ? (
                            <span className="text-light-primary dark:text-dark-primary font-medium">Typing now...</span>
                          ) : isOnline ? (
                            <span className="text-success font-medium">Editing in real time</span>
                          ) : isInvited ? (
                            <span className="text-warning">Invitation pending</span>
                          ) : (
                            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{collab.email || 'Registered writer'}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions: Resend / Role Selector / Delete */}
                    <div className="flex items-center gap-1.5 shrink-0">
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
                        <div className="flex items-center gap-1">
                          <select
                            value={collab.role}
                            onChange={(e) => onUpdateRole(collab.userId, e.target.value as CollaboratorRole)}
                            className="px-2 py-1 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded text-[11px] text-light-on-surface dark:text-dark-on-surface font-mono focus:outline-none cursor-pointer"
                          >
                            <option value="co-writer">Co-Writer</option>
                            <option value="commenter">Commenter</option>
                            <option value="reader">Reader</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => onRemoveCollaborator(collab.userId)}
                            className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                            title="Remove collaborator"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
        <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-between">
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex items-center gap-2 text-xs font-semibold text-light-primary dark:text-dark-primary hover:underline transition-colors cursor-pointer"
          >
            {copiedLink ? <Check className="w-4 h-4 text-success" /> : <Link className="w-4 h-4" />}
            <span>{copiedLink ? 'Link copied to clipboard!' : 'Get a sharing link'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
};
