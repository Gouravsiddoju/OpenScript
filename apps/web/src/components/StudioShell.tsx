import React, { useEffect, useRef, useState } from 'react';
import {
  CollaboratorRole,
  DEFAULT_SYSTEM_SETTINGS,
  LivePresence,
  PRODUCTION_REVISION_SEQUENCE,
  RevisionDraftInfo,
  canAccessWorkspaceViews,
  canAddNotes,
  canEditTitlePage,
  canExportScript,
  canImportScript,
  canManageDraftRevisions,
  canShareProject,
} from '@openscript/screenplay-schema';
import { StudioTheme } from '../hooks/useTheme';
import { useDismissibleMenu } from '../hooks/useDismissibleMenu';
import { UserProfileData } from './UserProfileModal';
import { ShowRevisionMarksToggle } from './ShowRevisionMarksToggle';

export type WorkspaceMode = 'screenplay' | 'beats' | 'fountain' | 'reports' | 'writers-room';

export interface WorkspaceSystemFlags {
  enable_production_reports?: boolean;
  enable_fountain_source_view?: boolean;
  enable_cloud_storage_modal?: boolean;
  enable_production_revisions?: boolean;
  enable_beat_board?: boolean;
  enable_writers_room?: boolean;
  enable_realtime_collab?: boolean;
}

interface StudioHeaderProps {
  projectTitle: string;
  currentRevDraft: RevisionDraftInfo;
  activeRevisionColor: string;
  onSelectRevision: (rev: RevisionDraftInfo) => void;
  showRevisionMarks: boolean;
  onToggleShowRevisionMarks: (visible: boolean) => void;
  onOpenTitleModal: () => void;
  onBackToProjects: () => void;
  presencePeers: LivePresence[];
  currentUserRole: CollaboratorRole;
  isProjectRoleVerified?: boolean;
  currentUser?: UserProfileData | null;
  onSelectPeerProfile?: (peer: LivePresence) => void;
  onOpenShareModal: () => void;
  onOpenNotes: () => void;
  notesCount?: number;
  onOpenRevisionsDrawer?: () => void;
  hasExistingTakes?: boolean;
  hasCollaborators?: boolean;
  onOpenExportModal: () => void;
  onSaveToLocalDisk: () => void;
  onOpenImportModal: () => void;
  onOpenCloudStorageModal: () => void;
  onOpenProfileModal: () => void;
  onLogout: () => void;
  theme: StudioTheme;
  onToggleTheme: () => void;
  breadcrumbTitleSlot?: React.ReactNode;
  exportButtonSlot?: React.ReactNode;
  isOutlineOpen: boolean;
  onToggleOutline: () => void;
  activeMode: WorkspaceMode;
  onSwitchMode: (mode: WorkspaceMode) => void;
  syncStatus: 'synced' | 'saving' | 'local-only';
  isSaved: boolean;
  // Studio Controls state (exposed cleanly in mobile menu too)
  isTypewriterMode: boolean;
  onToggleTypewriterMode: () => void;
  isolatedCharacter: string | null;
  onChangeIsolatedCharacter: (char: string | null) => void;
  allScriptCharacters: string[];
  isScriptLocked: boolean;
  onToggleScriptLocked: () => void;
  isTrackingRevisions: boolean;
  onToggleTrackingRevisions: () => void;
  isSprintWidgetOpen: boolean;
  onToggleSprintWidget: () => void;
  onOpenShortcutsModal: () => void;
  onEnterFocusMode: () => void;
  onMobileSheetOpenChange?: (isOpen: boolean) => void;
  systemFlags?: WorkspaceSystemFlags;
}

const MODE_NAV_ITEMS: Array<{ id: WorkspaceMode; label: string; icon: string }> = [
  { id: 'screenplay', label: 'Script', icon: 'description' },
  { id: 'beats', label: 'Beat Board', icon: 'view_kanban' },
  { id: 'writers-room', label: "Writers' Room", icon: 'menu_book' },
  { id: 'reports', label: 'Production Reports', icon: 'analytics' },
  { id: 'fountain', label: 'Fountain Source', icon: 'code' },
];

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  projectTitle,
  currentRevDraft,
  activeRevisionColor,
  onSelectRevision,
  showRevisionMarks,
  onToggleShowRevisionMarks,
  onOpenTitleModal,
  onBackToProjects,
  presencePeers,
  currentUserRole,
  isProjectRoleVerified = true,
  currentUser,
  onSelectPeerProfile,
  onOpenShareModal,
  onOpenNotes,
  notesCount = 0,
  onOpenRevisionsDrawer,
  hasExistingTakes = false,
  hasCollaborators = true,
  onOpenExportModal,
  onSaveToLocalDisk,
  onOpenImportModal,
  onOpenCloudStorageModal,
  onOpenProfileModal,
  onLogout,
  theme,
  onToggleTheme,
  breadcrumbTitleSlot,
  exportButtonSlot,
  isOutlineOpen,
  onToggleOutline,
  activeMode,
  onSwitchMode,
  syncStatus,
  isSaved,
  isTypewriterMode,
  onToggleTypewriterMode,
  isolatedCharacter,
  onChangeIsolatedCharacter,
  allScriptCharacters,
  isScriptLocked,
  onToggleScriptLocked,
  isTrackingRevisions,
  onToggleTrackingRevisions,
  isSprintWidgetOpen,
  onToggleSprintWidget,
  onOpenShortcutsModal,
  onEnterFocusMode,
  onMobileSheetOpenChange,
  systemFlags,
}) => {
  const enableProductionRevisions =
    systemFlags?.enable_production_revisions ?? DEFAULT_SYSTEM_SETTINGS.enable_production_revisions;
  const enableCloudStorageModal =
    systemFlags?.enable_cloud_storage_modal ?? DEFAULT_SYSTEM_SETTINGS.enable_cloud_storage_modal;
  const enableRealtimeCollab =
    systemFlags?.enable_realtime_collab ?? DEFAULT_SYSTEM_SETTINGS.enable_realtime_collab;
  const [isRevisionMenuOpen, setIsRevisionMenuOpen] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const revisionMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useDismissibleMenu(isRevisionMenuOpen, () => setIsRevisionMenuOpen(false), [revisionMenuRef]);
  useDismissibleMenu(isExportMenuOpen, () => setIsExportMenuOpen(false), [exportMenuRef]);
  useDismissibleMenu(isUserMenuOpen, () => setIsUserMenuOpen(false), [userMenuRef]);

  const userInitials = (currentUser?.displayName || 'Screenwriter')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('') || 'U';

  const shortDraftName = currentRevDraft.name.split(' (')[0];
  const isOwner = currentUserRole === 'owner';
  const allowNotes = canAddNotes(currentUserRole);
  const allowExport = canExportScript(currentUserRole);
  const allowImport = canImportScript(currentUserRole);
  const allowTitlePage = canEditTitlePage(currentUserRole);
  const allowViews = canAccessWorkspaceViews(currentUserRole);
  const allowRevisions = canManageDraftRevisions(currentUserRole);
  const allowShare = canShareProject(currentUserRole);
  const roleBadgeLabel =
    currentUserRole === 'reader'
      ? 'Read only'
      : currentUserRole === 'commenter' || currentUserRole === 'guest'
        ? 'Comment'
        : currentUserRole === 'co-writer'
          ? 'My copy'
          : null;

  return (
    <>
      <header
        id="studio-header"
        className={`no-print sticky top-0 ${isRevisionMenuOpen || isExportMenuOpen || isUserMenuOpen ? 'z-50' : 'z-40'} h-11 shrink-0 overflow-visible bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant px-3 sm:px-4 flex items-center justify-between gap-3`}
      >
        {/* Left: Outline Toggle (Mobile) + Projects Back + Title + Draft Color Pill */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <button
            type="button"
            data-testid="mobile-outline-button"
            onClick={onToggleOutline}
            aria-label="Story outline"
            aria-expanded={isOutlineOpen}
            className={`md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md shrink-0 transition-colors duration-state-change ${
              isOutlineOpen
                ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
              dock_to_right
            </span>
          </button>

          <button
            type="button"
            onClick={onBackToProjects}
            aria-label="Projects"
            className="inline-flex items-center justify-center gap-1 max-md:w-8 max-md:h-9 px-1.5 sm:px-2 py-1 rounded shrink-0 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-sm transition-colors duration-state-change"
            title="Open Project Dashboard (switch or create scripts)"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
              arrow_back
            </span>
            <span className="hidden sm:inline">Projects</span>
          </button>

          <span className="hidden sm:inline text-light-outline-variant dark:text-dark-outline-variant font-label text-label-sm" aria-hidden="true">
            /
          </span>

          {breadcrumbTitleSlot ?? (
            <span
              data-testid="header-breadcrumb-title"
              className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate max-w-[120px] sm:max-w-[200px] lg:max-w-[260px] select-none"
              title={projectTitle}
            >
              {projectTitle}
            </span>
          )}

          {/* Clickable Draft Color Pill -> Revision Sequence & Title Page Popover (Owner only) */}
          {allowRevisions && enableProductionRevisions && (
          <div className="relative hidden md:block shrink-0" ref={revisionMenuRef}>
            <button
              type="button"
              data-testid="revision-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={isRevisionMenuOpen}
              onClick={() => {
                setIsRevisionMenuOpen((p) => !p);
                setIsExportMenuOpen(false);
                setIsUserMenuOpen(false);
              }}
              title="Revision draft color & title page settings"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary dark:hover:border-dark-primary font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change"
            >
              <span
                className="w-2 h-2 rounded-full border border-black/20 shrink-0"
                style={{ backgroundColor: currentRevDraft.hex }}
                aria-hidden="true"
              />
              <span>{shortDraftName}</span>
            </button>

            {isRevisionMenuOpen && (
              <div
                role="menu"
                data-testid="revision-draft-menu"
                className="absolute left-0 top-full mt-2 w-60 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-1.5 z-[60] shadow-lg"
              >
                <div className="px-2 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                  Revision Color Sequence
                </div>
                <ShowRevisionMarksToggle
                  menuItem
                  visible={showRevisionMarks}
                  onChange={onToggleShowRevisionMarks}
                />
                <div className="h-px bg-light-outline-variant dark:bg-dark-outline-variant my-1" />
                <div className="max-h-56 overflow-y-auto">
                  {PRODUCTION_REVISION_SEQUENCE.map((rev) => (
                    <button
                      key={rev.color}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectRevision(rev);
                        setIsRevisionMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-sm font-label text-label-sm text-left transition-colors ${
                        activeRevisionColor === rev.color
                          ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                          : 'text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                        style={{ backgroundColor: rev.hex }}
                      />
                      <span className="truncate">{rev.name}</span>
                    </button>
                  ))}
                </div>
                <div className="h-px bg-light-outline-variant dark:bg-dark-outline-variant my-1" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsRevisionMenuOpen(false);
                    onOpenTitleModal();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-sm font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                >
                  <span>Title Page &amp; Watermark…</span>
                  <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                    edit_note
                  </span>
                </button>
              </div>
            )}
          </div>
          )}

          {allowTitlePage && !enableProductionRevisions && (
            <button
              type="button"
              data-testid="header-title-page-button"
              onClick={onOpenTitleModal}
              title="Title Page & Watermark"
              className="hidden md:inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:border-light-primary dark:hover:border-dark-primary font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:text-light-primary dark:hover:text-dark-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                edit_note
              </span>
              <span className="hidden md:inline">Title Page</span>
            </button>
          )}
          {roleBadgeLabel && (
            <span
              data-testid="header-role-badge"
              className="inline-flex items-center px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
            >
              {roleBadgeLabel}
            </span>
          )}
        </div>

        {/* Right: Role-tailored actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 relative shrink-0">
          {/* Scene Revisions (Review changes) Trigger — Owner only */}
          {onOpenRevisionsDrawer && isOwner && (hasCollaborators || hasExistingTakes) && (
            <button
              type="button"
              data-testid="header-takes-button"
              onClick={onOpenRevisionsDrawer}
              title="Review changes and restore previous versions"
              className="hidden md:inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:border-light-primary dark:hover:border-dark-primary font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:text-light-primary dark:hover:text-dark-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                call_split
              </span>
              <span className="hidden md:inline">Review changes</span>
            </button>
          )}

          {/* Collaborator Avatars + Share Pill (Owner only) */}
          {allowShare && enableRealtimeCollab && (presencePeers.length > 0 ? (
            <div className="hidden md:inline-flex items-center justify-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
              <div className="flex items-center -space-x-1.5" aria-label="Active collaborators">
                {presencePeers.slice(0, 4).map((peer, index) => {
                  const initials = (peer.displayName || 'C')
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((s) => s.charAt(0).toUpperCase())
                    .join('');
                  const isLive = Boolean((peer as any).isOnline || peer.isTyping);
                  return (
                    <button
                      key={peer.userId}
                      type="button"
                      onClick={() => onSelectPeerProfile?.(peer)}
                      title={`${peer.displayName} (${peer.role})${peer.activeSceneHeading ? ` · ${peer.activeSceneHeading}` : isLive ? ' · Active now' : ''}`}
                      className="relative inline-flex items-center justify-center w-6 h-6 rounded-full text-white font-label text-[10px] font-semibold leading-none ring-2 ring-light-surface-container-low dark:ring-dark-surface-container-low hover:z-20 hover:scale-110 transition-transform cursor-pointer"
                      style={{ backgroundColor: peer.color || '#2B6CB0', zIndex: 4 - index }}
                    >
                      {initials}
                    </button>
                  );
                })}
                {presencePeers.length > 4 && (
                  <span
                    title={presencePeers.slice(4).map((p) => p.displayName).join(', ')}
                    className="relative inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-[10px] font-semibold leading-none ring-2 ring-light-surface-container-low dark:ring-dark-surface-container-low"
                  >
                    +{presencePeers.length - 4}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenShareModal}
                className="inline-flex items-center justify-center gap-1 pl-2 border-l border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:text-light-primary dark:hover:text-dark-primary transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                  share
                </span>
                <span>Share</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenShareModal}
              className="hidden md:inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:border-light-primary dark:hover:border-dark-primary font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:text-light-primary dark:hover:text-dark-primary transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                share
              </span>
              <span>Share</span>
            </button>
          ))}

          {/* Primary Export Button + Secondary File Dropdown (Owner only) */}
          {allowExport && (
          <div className="relative inline-flex items-center rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary" ref={exportMenuRef}>
            {exportButtonSlot ?? (
              <div data-tour="header-actions" className="inline-flex">
                <button
                  type="button"
                  data-testid="header-export-button"
                  onClick={onOpenExportModal}
                  className="px-2.5 py-1 rounded-l font-label text-label-sm hover:bg-light-primary-container dark:hover:bg-dark-primary-container transition-colors duration-state-change"
                  title="Export screenplay (PDF, OpenScript, Final Draft .fdx, Fountain .fountain)"
                >
                  <span>Export</span>
                </button>
              </div>
            )}
            <button
              type="button"
              aria-label="More file actions"
              aria-haspopup="true"
              aria-expanded={isExportMenuOpen}
              onClick={() => {
                setIsExportMenuOpen((p) => !p);
                setIsRevisionMenuOpen(false);
                setIsUserMenuOpen(false);
              }}
              className="inline-flex px-1 md:px-1.5 py-1 rounded-r border-l border-light-on-primary/20 dark:border-dark-on-primary/20 hover:bg-light-primary-container dark:hover:bg-dark-primary-container transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                expand_more
              </span>
            </button>

            {isExportMenuOpen && (
              <div
                className="absolute right-0 top-full mt-2 w-52 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-1.5 z-50"
                style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.08)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsExportMenuOpen(false);
                    onSaveToLocalDisk();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-sm text-left hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Save to Disk
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    ⌘S
                  </span>
                </button>
                {allowImport && (
                <button
                  type="button"
                  onClick={() => {
                    setIsExportMenuOpen(false);
                    onOpenImportModal();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-sm text-left hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Import…
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    .fdx
                  </span>
                </button>
                )}
                {enableCloudStorageModal && (
                <button
                  type="button"
                  onClick={() => {
                    setIsExportMenuOpen(false);
                    onOpenCloudStorageModal();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-sm text-left hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Cloud Backups
                  </span>
                  <span className="font-label text-label-sm text-success">
                    {isSaved && syncStatus === 'synced' ? 'Synced' : 'Backup'}
                  </span>
                </button>
                )}
              </div>
            )}
          </div>
          )}

          {/* Role-specific quick actions for non-owners on mobile */}
          {currentUserRole === 'reader' && (
            <button
              type="button"
              data-testid="mobile-focus-button"
              onClick={onEnterFocusMode}
              aria-label="Reading mode"
              className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                menu_book
              </span>
            </button>
          )}

          {!isOwner && allowNotes && (
            <button
              type="button"
              data-testid="mobile-notes-button"
              onClick={onOpenNotes}
              aria-label={`Script notes (${notesCount})`}
              className="md:hidden inline-flex items-center justify-center gap-1 min-h-[32px] px-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 15 }} aria-hidden="true">
                comment
              </span>
              {currentUserRole !== 'co-writer' && <span>Notes</span>}
              {notesCount > 0 && <span className="tabular-nums">{notesCount}</span>}
            </button>
          )}

          {/* User Avatar / Role Menu */}
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={isUserMenuOpen}
              aria-label="User menu and preferences"
              onClick={() => {
                setIsUserMenuOpen((p) => !p);
                setIsRevisionMenuOpen(false);
                setIsExportMenuOpen(false);
              }}
              className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
            >
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm">
                {userInitials}
              </span>
              <span className="hidden md:inline font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                    {isProjectRoleVerified ? currentUserRole : 'Access unverified'}
              </span>
              <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant" style={{ fontSize: 16 }} aria-hidden="true">
                expand_more
              </span>
            </button>

            {isUserMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-60 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 z-50 flex flex-col gap-2.5"
                style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.08)' }}
              >
                <div className="pb-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
                  <p className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
                    {currentUser?.displayName || 'Screenwriter'}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
{isProjectRoleVerified ? currentUserRole : 'Access unverified'}
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Studio theme
                  </span>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary"
                  >
                    {theme === 'dark' ? 'Light studio' : 'Dark studio'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onOpenProfileModal();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest font-label text-label-lg text-light-on-surface dark:text-dark-on-surface transition-colors duration-state-change"
                >
                  <span>Profile &amp; Account</span>
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                    person
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded hover:bg-light-error-container dark:hover:bg-dark-error-container text-light-error dark:text-dark-error font-label text-label-lg transition-colors duration-state-change"
                >
                  <span>Log Out</span>
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                    logout
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  );
};

interface LeftIconRailProps {
  activeMode: WorkspaceMode;
  onSwitchMode: (mode: WorkspaceMode) => void;
  currentUserRole?: CollaboratorRole;
  isOutlineOpen: boolean;
  onToggleOutline: () => void;
  currentUserDisplayName: string;
  isTypewriterMode: boolean;
  onToggleTypewriterMode: () => void;
  isolatedCharacter: string | null;
  onChangeIsolatedCharacter: (char: string | null) => void;
  allScriptCharacters: string[];
  isScriptLocked: boolean;
  onToggleScriptLocked: () => void;
  isTrackingRevisions: boolean;
  onToggleTrackingRevisions: () => void;
  showRevisionMarks: boolean;
  onToggleShowRevisionMarks: (visible: boolean) => void;
  isSprintWidgetOpen: boolean;
  onToggleSprintWidget: () => void;
  onOpenShortcutsModal: () => void;
  onOpenTour: () => void;
  theme: StudioTheme;
  onToggleTheme: () => void;
  allowShare?: boolean;
  onOpenShareModal?: () => void;
  collaboratorsCount?: number;
  onOpenNotes?: () => void;
  notesCount?: number;
  onOpenTitleModal?: () => void;
  onOpenRevisionsDrawer?: () => void;
  hasExistingTakes?: boolean;
  hasCollaborators?: boolean;
  onEnterFocusMode?: () => void;
  syncStatus?: 'synced' | 'saving' | 'local-only';
  isSaved?: boolean;
  systemFlags?: WorkspaceSystemFlags;
}

export const LeftIconRail: React.FC<LeftIconRailProps> = ({
  activeMode,
  onSwitchMode,
  currentUserRole = 'owner',
  isOutlineOpen,
  onToggleOutline,
  currentUserDisplayName,
  isTypewriterMode,
  onToggleTypewriterMode,
  isolatedCharacter,
  onChangeIsolatedCharacter,
  allScriptCharacters,
  isScriptLocked,
  onToggleScriptLocked,
  isTrackingRevisions,
  onToggleTrackingRevisions,
  showRevisionMarks,
  onToggleShowRevisionMarks,
  isSprintWidgetOpen,
  onToggleSprintWidget,
  onOpenShortcutsModal,
  onOpenTour,
  theme,
  onToggleTheme,
  allowShare = false,
  onOpenShareModal,
  collaboratorsCount = 0,
  onOpenNotes,
  notesCount = 0,
  onOpenTitleModal,
  onOpenRevisionsDrawer,
  hasExistingTakes = false,
  hasCollaborators = false,
  onEnterFocusMode,
  syncStatus = 'synced',
  isSaved = true,
  systemFlags,
}) => {
  const enableBeatBoard = systemFlags?.enable_beat_board ?? DEFAULT_SYSTEM_SETTINGS.enable_beat_board;
  const enableWritersRoom = systemFlags?.enable_writers_room ?? DEFAULT_SYSTEM_SETTINGS.enable_writers_room;
  const enableProductionReports =
    systemFlags?.enable_production_reports ?? DEFAULT_SYSTEM_SETTINGS.enable_production_reports;
  const enableFountainSourceView =
    systemFlags?.enable_fountain_source_view ?? DEFAULT_SYSTEM_SETTINGS.enable_fountain_source_view;
  const enableProductionRevisions =
    systemFlags?.enable_production_revisions ?? DEFAULT_SYSTEM_SETTINGS.enable_production_revisions;
  const visibleModeItems = MODE_NAV_ITEMS.filter((item) => {
    if (!canAccessWorkspaceViews(currentUserRole) && item.id !== 'screenplay') return false;
    if (item.id === 'beats') return enableBeatBoard;
    if (item.id === 'writers-room') return enableWritersRoom;
    if (item.id === 'reports') return enableProductionReports;
    if (item.id === 'fountain') return enableFountainSourceView;
    return true;
  });
  const [isStudioControlsOpen, setIsStudioControlsOpen] = useState(false);
  const studioPopoverRef = useRef<HTMLDivElement>(null);
  const mobileStudioPopoverRef = useRef<HTMLDivElement>(null);

  useDismissibleMenu(isStudioControlsOpen, () => setIsStudioControlsOpen(false), [studioPopoverRef, mobileStudioPopoverRef]);

  const studioControlsMenu = (
    <>
      <div className="pb-2 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
        <span className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">
          Studio Controls
        </span>
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[120px]">
          {currentUserDisplayName}
        </span>
      </div>

      <button
        type="button"
        onClick={onToggleTypewriterMode}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Typewriter Mode
        </span>
        <span
          className={`font-label text-label-sm ${
            isTypewriterMode
              ? 'text-light-primary dark:text-dark-primary font-semibold'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }`}
        >
          {isTypewriterMode ? 'On' : 'Off'}
        </span>
      </button>

      <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest">
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Voice Isolator
        </span>
        {allScriptCharacters.length > 0 ? (
          <select
            aria-label="Dialogue Voice Isolator"
            value={isolatedCharacter || ''}
            onChange={(e) => onChangeIsolatedCharacter(e.target.value || null)}
            className="max-w-[130px] px-1.5 py-0.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          >
            <option value="">Off</option>
            {allScriptCharacters.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        ) : (
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Off
          </span>
        )}
      </div>

      {enableProductionRevisions && (
      <>
      <button
        type="button"
        onClick={onToggleScriptLocked}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Lock Script
        </span>
        <span
          className={`font-label text-label-sm ${
            isScriptLocked
              ? 'text-light-primary dark:text-dark-primary font-semibold'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }`}
        >
          {isScriptLocked ? 'Locked' : 'Unlocked'}
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleTrackingRevisions}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Track Revisions *
        </span>
        <span
          className={`font-label text-label-sm ${
            isTrackingRevisions
              ? 'text-light-primary dark:text-dark-primary font-semibold'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }`}
        >
          {isTrackingRevisions ? 'On' : 'Off'}
        </span>
      </button>

      <ShowRevisionMarksToggle
        menuItem
        visible={showRevisionMarks}
        onChange={onToggleShowRevisionMarks}
      />
      </>
      )}

      <button
        type="button"
        onClick={onToggleSprintWidget}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Sprint Timer
        </span>
        <span
          className={`font-label text-label-sm tabular-nums ${
            isSprintWidgetOpen
              ? 'text-light-primary dark:text-dark-primary font-semibold'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }`}
        >
          {isSprintWidgetOpen ? 'Open' : 'Alt+W'}
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsStudioControlsOpen(false);
          onOpenShortcutsModal();
        }}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Keyboard Shortcuts
        </span>
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          ?
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsStudioControlsOpen(false);
          onOpenTour();
        }}
        className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
      >
        <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          Interactive Tour
        </span>
        <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant" style={{ fontSize: 15 }}>
          help
        </span>
      </button>
    </>
  );

  return (
    <>
    <aside
      id="left-icon-rail"
      aria-label="Workspace rail"
      className={`no-print hidden md:flex w-12 shrink-0 bg-light-surface dark:bg-dark-surface border-r border-light-outline-variant dark:border-dark-outline-variant flex-col items-center justify-between py-2 sm:py-2.5 ${
        isStudioControlsOpen ? 'z-50 relative' : 'z-30 relative'
      }`}
    >
      {/* Top: Story Outline Toggle + 5 Workspace Mode Icons */}
      <div className="flex flex-col items-center gap-1 sm:gap-1.5 w-full">
        <button
          id="toggle-left-sidebar"
          type="button"
          aria-label="Story Outline"
          aria-expanded={isOutlineOpen}
          onClick={onToggleOutline}
          className={`group relative w-7 h-7 sm:w-9 sm:h-9 rounded-md inline-flex items-center justify-center transition-colors duration-state-change ${
            isOutlineOpen
              ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[16px] sm:text-[19px]" aria-hidden="true">
            dock_to_right
          </span>
          <span className="hidden sm:block pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute left-11 top-1/2 -translate-y-1/2 z-50 whitespace-nowrap px-2.5 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm shadow-md">
            Story Outline
          </span>
        </button>

        <span className="w-4 sm:w-6 h-px bg-light-outline-variant dark:bg-dark-outline-variant my-0.5 sm:my-1" aria-hidden="true" />

        {visibleModeItems.map((item) => {
          const isActive = activeMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={item.label}
              onClick={() => onSwitchMode(item.id)}
              className={`group relative w-7 h-7 sm:w-9 sm:h-9 rounded-md inline-flex items-center justify-center transition-colors duration-state-change ${
                isActive
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px] sm:text-[19px]" aria-hidden="true">
                {item.icon}
              </span>
              <span className="hidden sm:block pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute left-11 top-1/2 -translate-y-1/2 z-50 whitespace-nowrap px-2.5 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm shadow-md">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom: Studio Controls Popover Trigger */}
      <div className="flex flex-col items-center gap-2 w-full relative" ref={studioPopoverRef}>
        <button
          id="studio-more-btn"
          type="button"
          aria-label="Studio Controls"
          aria-haspopup="true"
          aria-expanded={isStudioControlsOpen}
          onClick={() => setIsStudioControlsOpen((p) => !p)}
          className={`group relative w-7 h-7 sm:w-9 sm:h-9 rounded-md inline-flex items-center justify-center transition-colors duration-state-change ${
            isStudioControlsOpen
              ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[16px] sm:text-[19px]" aria-hidden="true">
            tune
          </span>
          <span className="hidden sm:block pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute left-11 top-1/2 -translate-y-1/2 z-50 whitespace-nowrap px-2.5 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm shadow-md">
            Studio Controls
          </span>
        </button>

        {isStudioControlsOpen && (
          <div
            id="studio-popover"
            className="absolute left-10 sm:left-14 bottom-0 w-72 max-w-[calc(100vw-3rem)] max-h-[75vh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 z-50 flex flex-col gap-1.5"
            style={{ boxShadow: '0 10px 28px rgba(0,0,0,0.08)' }}
          >
            {studioControlsMenu}
          </div>
        )}
      </div>
    </aside>

    {/* Mobile Bottom Navigation Bar (Left rail items moved to bottom on < 768px) */}
    <nav
      id="mobile-bottom-rail"
      aria-label="Workspace navigation"
      className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-light-surface/75 dark:bg-dark-surface/75 backdrop-blur-xl backdrop-saturate-150 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_24px_rgba(0,0,0,0.35)] flex items-center justify-around px-2 pb-[env(safe-area-inset-bottom,0px)]"
    >
      {visibleModeItems.map((item) => {
        const isActive = activeMode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={item.label}
            onClick={() => onSwitchMode(item.id)}
            className={`w-11 h-11 rounded-xl inline-flex items-center justify-center transition-colors duration-state-change ${
              isActive
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {item.icon}
            </span>
          </button>
        );
      })}

      {allowShare && onOpenShareModal && (
        <button
          type="button"
          data-testid="mobile-bottom-share-button"
          aria-label="Collaborators & Share"
          onClick={onOpenShareModal}
          className="relative w-11 h-11 rounded-xl inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            group
          </span>
          {collaboratorsCount > 0 && (
            <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-[9px] font-bold leading-4 text-center">
              {collaboratorsCount}
            </span>
          )}
        </button>
      )}

      <div className="relative" ref={mobileStudioPopoverRef}>
        <button
          type="button"
          aria-label="Studio Controls"
          aria-haspopup="true"
          aria-expanded={isStudioControlsOpen}
          onClick={() => setIsStudioControlsOpen((p) => !p)}
          className={`w-11 h-11 rounded-xl inline-flex items-center justify-center transition-colors duration-state-change ${
            isStudioControlsOpen
              ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:text-light-on-surface dark:hover:text-dark-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            tune
          </span>
        </button>

        {isStudioControlsOpen && (
          <div
            className="fixed right-3 bottom-16 w-72 max-w-[calc(100vw-1.5rem)] max-h-[70vh] overflow-y-auto rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 z-50 flex flex-col gap-1.5"
            style={{ boxShadow: '0 10px 28px rgba(0,0,0,0.14)' }}
          >
            {studioControlsMenu}

            <div className="pt-1.5 mt-1 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
              {onOpenNotes && canAddNotes(currentUserRole) && (
                <button
                  type="button"
                  onClick={() => {
                    setIsStudioControlsOpen(false);
                    onOpenNotes();
                  }}
                  className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Script Notes
                  </span>
                  {notesCount > 0 && (
                    <span className="font-label text-label-sm text-light-primary dark:text-dark-primary font-semibold tabular-nums">
                      {notesCount}
                    </span>
                  )}
                </button>
              )}

              {currentUserRole === 'owner' && onOpenTitleModal && (
                <button
                  type="button"
                  onClick={() => {
                    setIsStudioControlsOpen(false);
                    onOpenTitleModal();
                  }}
                  className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Title Page &amp; Watermark
                  </span>
                </button>
              )}

              {currentUserRole === 'owner' && onOpenRevisionsDrawer && (hasCollaborators || hasExistingTakes) && (
                <button
                  type="button"
                  onClick={() => {
                    setIsStudioControlsOpen(false);
                    onOpenRevisionsDrawer();
                  }}
                  className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Review Changes
                  </span>
                </button>
              )}

              {onEnterFocusMode && (
                <button
                  type="button"
                  onClick={() => {
                    setIsStudioControlsOpen(false);
                    onEnterFocusMode();
                  }}
                  className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest text-left"
                >
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Focus Mode
                  </span>
                </button>
              )}

              <div className="px-2 pt-1 flex items-center justify-between text-[11px] font-label text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span>Status</span>
                <span>{syncStatus === 'saving' ? 'Saving…' : syncStatus === 'local-only' ? 'Local only' : isSaved ? 'Synced' : 'Saving…'}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </nav>
    </>
  );
};

interface StudioFooterProps {
  activeMode: WorkspaceMode;
  setZoomHost: (el: HTMLDivElement | null) => void;
  currentPage: number;
  totalPages: number;
  scenesCount: number;
  wordCount: number;
  estimatedMinutes: number;
  isTypewriterMode: boolean;
  onDisableTypewriterMode: () => void;
  isolatedCharacter: string | null;
  onClearIsolatedCharacter: () => void;
  isScriptLocked: boolean;
  onUnlockScript: () => void;
  localSaveNotification: string | null;
  syncStatus: 'synced' | 'saving' | 'local-only';
  isSaved: boolean;
  authToken: string | null;
  onEnterFocusMode: () => void;
  focusToggleSlot?: React.ReactNode;
}

export const StudioFooter: React.FC<StudioFooterProps> = ({
  activeMode,
  setZoomHost,
  currentPage,
  totalPages,
  scenesCount,
  wordCount,
  estimatedMinutes,
  isTypewriterMode,
  onDisableTypewriterMode,
  isolatedCharacter,
  onClearIsolatedCharacter,
  isScriptLocked,
  onUnlockScript,
  localSaveNotification,
  syncStatus,
  isSaved,
  authToken,
  onEnterFocusMode,
  focusToggleSlot,
}) => {
  return (
    <footer
      id="studio-footer"
      className="no-print hidden md:flex h-7 shrink-0 items-center justify-between gap-4 px-4 bg-light-surface dark:bg-dark-surface border-t border-light-outline-variant dark:border-dark-outline-variant select-none"
    >
      <div className="flex items-center gap-3 min-w-0">
        {activeMode === 'screenplay' && <div className="shrink-0" ref={setZoomHost} />}
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums truncate">
          Page {currentPage} of {totalPages} · {scenesCount} {scenesCount === 1 ? 'scene' : 'scenes'} · {wordCount.toLocaleString()} words · ~{estimatedMinutes} min
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isTypewriterMode && (
          <button
            type="button"
            onClick={onDisableTypewriterMode}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-80"
          >
            <span>Typewriter ×</span>
          </button>
        )}

        {isolatedCharacter && (
          <button
            type="button"
            onClick={onClearIsolatedCharacter}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-80"
          >
            <span>Voice: {isolatedCharacter} ×</span>
          </button>
        )}

        {isScriptLocked && (
          <button
            type="button"
            onClick={onUnlockScript}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm hover:opacity-80"
          >
            <span>Locked ×</span>
          </button>
        )}

        <span className="inline-flex items-center gap-1.5 font-label text-label-sm">
          {localSaveNotification ? (
            <span className="inline-flex items-center gap-1.5 text-success">
              <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
              <span>Saved to {localSaveNotification}</span>
            </span>
          ) : syncStatus === 'local-only' || !authToken ? (
            <span className="inline-flex items-center gap-1.5 text-warning" title="Saved safely in browser storage">
              <span className="w-1.5 h-1.5 rounded-full bg-warning" aria-hidden="true" />
              <span>Local Only</span>
            </span>
          ) : isSaved && syncStatus === 'synced' ? (
            <span className="inline-flex items-center gap-1.5 text-success">
              <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
              <span>Synced</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" aria-hidden="true" />
              <span>Saving…</span>
            </span>
          )}
        </span>

        <span className="text-light-outline-variant dark:text-dark-outline-variant font-label text-label-sm" aria-hidden="true">
          ·
        </span>

        {focusToggleSlot ?? (
          <button
            type="button"
            data-testid="focus-mode-toggle"
            onClick={onEnterFocusMode}
            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            title="Distraction-Free Fullscreen Mode (Alt+F or double-click outside paper)"
          >
            <span>Focus</span>
          </button>
        )}
      </div>
    </footer>
  );
};
