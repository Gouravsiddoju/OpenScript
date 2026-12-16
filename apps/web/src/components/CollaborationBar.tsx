import React from 'react';
import { Users, MessageSquare, Shield, Edit3, Eye, User, GitBranch } from 'lucide-react';
import { CollaboratorRole, LivePresence } from '@openscript/screenplay-schema';
import { UserProfileData } from './UserProfileModal';

interface CollaborationBarProps {
  presencePeers: LivePresence[];
  currentUserRole: CollaboratorRole;
  currentUser?: UserProfileData | null;
  unresolvedNotesCount: number;
  isNotesPanelOpen: boolean;
  onToggleNotesPanel: () => void;
  onOpenShareModal: () => void;
  onOpenRevisionsDrawer?: () => void;
  onOpenProfileModal?: () => void;
  onSelectPeerProfile?: (peer: LivePresence) => void;
}

export const CollaborationBar: React.FC<CollaborationBarProps> = ({
  presencePeers,
  currentUserRole,
  currentUser,
  unresolvedNotesCount,
  isNotesPanelOpen,
  onToggleNotesPanel,
  onOpenShareModal,
  onOpenRevisionsDrawer,
  onOpenProfileModal,
  onSelectPeerProfile,
}) => {
  return (
    <div className="flex items-center gap-2">
      {/* Active & Invited Team Presence Roster */}
      <div className="flex items-center -space-x-1.5 overflow-hidden pl-1" title="Project team & active collaborators (Click avatar to view profile)">
        {presencePeers.map((peer) => {
          const isLive = Boolean((peer as any).isOnline || peer.isTyping);
          return (
            <button
              key={peer.userId}
              type="button"
              onClick={() => onSelectPeerProfile && onSelectPeerProfile(peer)}
              className="relative group cursor-pointer focus:outline-none"
              title={`${peer.displayName} (${peer.role})${peer.isTyping ? ' • ✍️ Typing' : ''}${peer.activeSceneHeading ? ` in ${peer.activeSceneHeading}` : isLive ? ' • Active now' : ' • Offline'}`}
            >
              <span
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-[10px] font-bold text-white ring-2 ring-[#0c0d0e] transition-transform group-hover:scale-110 shadow-sm"
                style={{ backgroundColor: peer.color || '#ec4899' }}
              >
                {peer.displayName.charAt(0).toUpperCase()}
              </span>
              {/* Live presence status dot */}
              {isLive ? (
                <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-black animate-pulse" title="Active now" />
              ) : (
                <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-gray-500 ring-1 ring-black" title="Offline / Invited" />
              )}
            </button>
          );
        })}
      </div>

      {/* Comments Toggle Button */}
      <button
        onClick={onToggleNotesPanel}
        className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
          isNotesPanelOpen
            ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary border-light-primary/40 dark:border-dark-primary/40 shadow-sm'
            : 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border-light-outline-variant dark:border-dark-outline-variant'
        }`}
        title="Toggle Comments & Production Feedback (Alt+N)"
      >
        <MessageSquare className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary shrink-0" />
        <span className="hidden xl:inline">Comments</span>
        {unresolvedNotesCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-bold text-[10px] leading-none shrink-0">
            {unresolvedNotesCount}
          </span>
        )}
      </button>

      {/* Scene Revisions (Takes) Button */}
      {onOpenRevisionsDrawer && (
        <button
          onClick={onOpenRevisionsDrawer}
          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#181a1f] hover:bg-[#22252c] text-xs font-mono text-gray-300 hover:text-white border border-[#2b2e36] transition-colors shrink-0"
          title="Scene Revisions (Takes) & Rollback"
        >
          <GitBranch className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="hidden xl:inline">Takes</span>
        </button>
      )}

      {/* Team / Share Button */}
      <button
        onClick={onOpenShareModal}
        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container text-xs font-mono text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant transition-colors shrink-0 cursor-pointer"
        title="Share screenplay & manage co-writers"
      >
        <Users className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary shrink-0" />
        <span className="hidden lg:inline">Share</span>
      </button>

      {/* Role Pill */}
      {currentUserRole === 'reader' && (
        <span className="flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 text-red-500 border border-red-500/30 text-[11px] font-mono">
          <Eye className="w-3 h-3" />
          <span className="hidden lg:inline">Read Only</span>
        </span>
      )}
      {(currentUserRole === 'guest' || currentUserRole === 'commenter') && (
        <span className="flex items-center gap-1 px-2 py-1 rounded bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary border border-light-secondary/25 dark:border-dark-secondary/25 text-[11px] font-mono">
          <MessageSquare className="w-3 h-3" />
          <span className="hidden lg:inline">Guest (Commenter)</span>
        </span>
      )}

      {/* Current User Profile Pill (Clickable to view basic info) */}
      <button
        type="button"
        onClick={onOpenProfileModal}
        className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container hover:border-light-primary/50 dark:hover:border-dark-primary/50 border border-light-outline-variant dark:border-dark-outline-variant transition-all text-left group shadow-sm cursor-pointer"
        title="Click to view basic info & profile settings"
      >
        <span
          className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold text-white shadow-sm group-hover:scale-105 transition-transform"
          style={{ backgroundColor: currentUser?.color || '#0B57D0' }}
        >
          {currentUser?.displayName?.charAt(0).toUpperCase() || 'S'}
        </span>
        <div className="flex flex-col leading-tight hidden 2xl:flex">
          <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface group-hover:text-light-primary dark:group-hover:text-dark-primary transition-colors truncate max-w-[120px]">
            {currentUser?.displayName || 'Screenwriter'}
          </span>
          <span className="text-[9px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
            {currentUser?.role || currentUserRole}
          </span>
        </div>
      </button>
    </div>
  );
};
