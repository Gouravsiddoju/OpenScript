import React, { useState } from 'react';
import { BottomSheetModal } from './BottomSheetModal';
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
  Send
} from 'lucide-react';
import { CollaboratorRole, CollaboratorProfile } from '@openscript/screenplay-schema';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  collaborators: CollaboratorProfile[];
  onInviteCollaborator: (email: string, role: CollaboratorRole) => Promise<{ success: boolean; isDuplicate?: boolean; message?: string; inviteUrl?: string } | void> | void;
  onResendInvite?: (userId: string) => Promise<boolean> | void;
  onUpdateRole: (userId: string, role: CollaboratorRole) => void;
  onRemoveCollaborator: (userId: string) => void;
  currentUserRole: CollaboratorRole;
  documentTitle: string;
  documentId?: string;
}

const ROLE_DESCRIPTIONS: Record<CollaboratorRole, { label: string; icon: any; desc: string }> = {
  owner: { label: 'Owner', icon: Shield, desc: 'Full administrative rights and script control' },
  'co-writer': { label: 'Co-Writer', icon: Edit3, desc: 'Can write, edit scenes, format, and propose takes' },
  guest: { label: 'Guest', icon: MessageSquare, desc: 'Can read final script, leave inline Comments and feedback' },
  commenter: { label: 'Commenter / Producer', icon: MessageSquare, desc: 'Can leave margin Comments and reply to feedback' },
  reader: { label: 'Reader / Viewer', icon: Eye, desc: 'Read-only access with watermarked view' },
};

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  collaborators,
  onInviteCollaborator,
  onResendInvite,
  onUpdateRole,
  onRemoveCollaborator,
  currentUserRole,
  documentTitle,
  documentId,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('co-writer');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isInviting, setIsInviting] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);

  const isOwner = currentUserRole === 'owner';

  // Deduplicate collaborators by email or userId to prevent duplicate rows & ensure exactly one owner row
  const uniqueCollaborators = React.useMemo(() => {
    const seenEmails = new Set<string>();
    const seenUserIds = new Set<string>();
    let seenOwner = false;
    const list: CollaboratorProfile[] = [];

    for (const c of (collaborators || [])) {
      if (!c) continue;
      const isOwnerRole = c.role === 'owner';
      if (isOwnerRole) {
        if (seenOwner) continue; // Strictly only one owner row ever
        seenOwner = true;
      }
      const email = (c.email || '').trim().toLowerCase();
      const userId = (c.userId || '').trim();
      if (email && seenEmails.has(email)) continue;
      if (userId && seenUserIds.has(userId)) continue;
      if (email) seenEmails.add(email);
      if (userId) seenUserIds.add(userId);
      list.push(c);
    }
    return list;
  }, [collaborators]);

  // Check if typed email already exists
  const existingCollab = uniqueCollaborators.find(
    (c) => (c.email || '').toLowerCase().trim() === inviteEmail.toLowerCase().trim()
  );

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    setIsInviting(true);
    setFeedback(null);

    try {
      const result = await onInviteCollaborator(cleanEmail, inviteRole);
      if (result && typeof result === 'object') {
        if (result.isDuplicate) {
          setFeedback({
            type: 'info',
            message: `ℹ️ ${cleanEmail} was already invited. Their role was updated to ${inviteRole} and invitation refreshed.`,
          });
        } else {
          setFeedback({
            type: 'success',
            message: `✉️ Invitation dispatched to ${cleanEmail}! A confirmation copy was sent to your email.`,
          });
        }
      } else {
        setFeedback({
          type: 'success',
          message: `✉️ Invitation dispatched to ${cleanEmail}!`,
        });
      }
      setInviteEmail('');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Failed to dispatch invitation',
      });
    } finally {
      setIsInviting(false);
    }
  };

  const handleResend = async (collab: CollaboratorProfile) => {
    if (!onResendInvite) return;
    setResendingId(collab.userId);
    try {
      await onResendInvite(collab.userId);
      setFeedback({
        type: 'success',
        message: `✉️ Invitation resent to ${collab.email}!`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: `Failed to resend invitation to ${collab.email}`,
      });
    } finally {
      setResendingId(null);
    }
  };

  const shareableUrl = documentId ? `${window.location.origin}/?doc=${documentId}&join=true` : window.location.origin;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareableUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <BottomSheetModal onClose={onClose} sheetClassName="max-w-xl">
        {/* Header */}
        <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between bg-light-surface-container-low dark:bg-dark-surface-container">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-light-primary dark:text-dark-primary" />
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface">Share Screenplay &amp; Team Access</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">Manage real-time co-writers, team status, and permissions</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs font-mono animate-fadeIn ${
                feedback.type === 'success'
                  ? 'bg-success/10 border-success/30 text-success'
                  : feedback.type === 'info'
                  ? 'bg-collab-1/10 border-collab-1/30 text-collab-1'
                  : 'bg-red-500/10 border-red-500/30 text-red-500'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{feedback.message}</span>
            </div>
          )}

          {/* Quick Invite Form (Strictly Owner Only) */}
          {isOwner ? (
            <form onSubmit={handleInvite} className="bg-light-surface-container-low dark:bg-dark-surface-container p-4 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                  <span>Invite Collaborator by Email</span>
                </label>
                <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">Two-way email notification</span>
              </div>

              {existingCollab && (
                <div className="text-[11px] text-warning bg-warning/10 border border-warning/25 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Already on team as <strong>{existingCollab.role}</strong>. Submitting will update their role and resend an invite.</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  placeholder="collaborator@studio.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="flex-1 px-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  required
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as CollaboratorRole)}
                  className="px-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface font-mono focus:outline-none cursor-pointer"
                >
                  <option value="co-writer">Co-Writer</option>
                  <option value="guest">Guest (Comments only)</option>
                  <option value="commenter">Commenter</option>
                  <option value="reader">Reader (View only)</option>
                </select>
                <button
                  type="submit"
                  disabled={!inviteEmail.trim() || isInviting}
                  className="px-4 py-2 bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold rounded-lg transition-opacity flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                >
                  {isInviting ? (
                    <>
                      <RotateCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Invite</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-3 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Only the Project Owner can invite members or change role permissions.</span>
            </div>
          )}

          {/* Shareable Link Box */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
            <div className="space-y-0.5 min-w-0 pr-3">
              <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">Shareable Room Link</span>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono truncate max-w-xs">
                {shareableUrl}
              </p>
            </div>
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container text-xs font-mono text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer shrink-0"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
            </button>
          </div>

          {/* Collaborators List with Invitation Status */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider font-mono">
                Project Members ({uniqueCollaborators.length})
              </h3>
              <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">Real-time status tracking</span>
            </div>

            <div className="space-y-2.5">
              {uniqueCollaborators.map((collab) => {
                const RoleIcon = ROLE_DESCRIPTIONS[collab.role]?.icon || Edit3;
                const isSelf = currentUserRole === 'owner' && collab.role === 'owner';
                const isPending = (collab as any).status === 'pending' && !(collab as any).lastSeenAt && !(collab as any).isOnline;
                const displayName = collab.displayName || (collab.email ? collab.email.split('@')[0] : 'Collaborator');
                const initial = (displayName || 'C').charAt(0).toUpperCase();

                return (
                  <div
                    key={collab.userId || collab.email}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shadow shrink-0"
                        style={{ backgroundColor: collab.color || '#0B57D0' }}
                      >
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate max-w-[140px] sm:max-w-none">
                            {displayName}
                          </span>
                          
                          {isSelf ? (
                            <span className="text-[10px] bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary px-1.5 py-0.5 rounded font-mono font-semibold">
                              Owner
                            </span>
                          ) : isPending ? (
                            <span className="text-[10px] bg-warning/15 text-warning px-2 py-0.5 rounded-full font-mono font-medium flex items-center gap-1 border border-warning/30">
                              <Clock className="w-2.5 h-2.5" />
                              <span>Pending Invite</span>
                            </span>
                          ) : (
                            <span className="text-[10px] bg-success/15 text-success px-2 py-0.5 rounded-full font-mono font-medium flex items-center gap-1 border border-success/30">
                              <Check className="w-2.5 h-2.5" />
                              <span>Active</span>
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono truncate block max-w-[200px] sm:max-w-none">
                          {collab.email || 'No email provided'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center">
                      {/* Resend invite button for pending invites */}
                      {isPending && !isSelf && onResendInvite && (
                        <button
                          type="button"
                          onClick={() => handleResend(collab)}
                          disabled={resendingId === collab.userId}
                          title="Resend invitation email"
                          className="px-2 py-1 text-[11px] font-mono rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          {resendingId === collab.userId ? (
                            <RotateCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Mail className="w-3 h-3" />
                          )}
                          <span>Resend</span>
                        </button>
                      )}

                      {isSelf || !isOwner ? (
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant text-xs font-mono">
                          <RoleIcon className="w-3.5 h-3.5" />
                          <span className="capitalize">{collab.role}</span>
                        </div>
                      ) : (
                        <>
                          <select
                            value={collab.role}
                            onChange={(e) => onUpdateRole(collab.userId, e.target.value as CollaboratorRole)}
                            className="px-2 py-1 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded text-xs text-light-on-surface dark:text-dark-on-surface font-mono focus:outline-none cursor-pointer"
                          >
                            <option value="co-writer">Co-Writer</option>
                            <option value="guest">Guest</option>
                            <option value="commenter">Commenter</option>
                            <option value="reader">Reader</option>
                          </select>
                          <button
                            onClick={() => onRemoveCollaborator(collab.userId)}
                            className="p-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                            title="Remove collaborator"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container flex justify-end">
          <button
            onClick={onClose}
            className="min-h-[44px] sm:min-h-0 px-5 sm:px-4 py-2 bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold rounded-lg transition-opacity cursor-pointer"
          >
            Done
          </button>
        </div>
    </BottomSheetModal>
  );
};
