import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ScreenplayProject,
  ScreenplayProjectTemplate,
  listProjects,
  deleteProject,
  createProject,
  removeProjectFromLocalCache,
  isProjectDeleted,
  reconcileAuthenticatedProjects,
  normalizeAuthorName,
} from '../utils/projectStore';
import {
  computeProjectCardMetrics,
  inferProjectCategory,
  ProjectCardMetrics,
} from '../utils/projectCardMetrics';
import { provisionProjectAndDocumentOnServer } from '../utils/projectSync';
import { CollaboratorRole, PlatformRole, StructureTemplateType, isPlatformAdminRole } from '@openscript/screenplay-schema';
import { ShieldCheck, FileText, Clapperboard } from 'lucide-react';
import { ProjectCardCollaborators } from './ProjectCardCollaborators';
import { useTheme } from '../hooks/useTheme';
import { useDismissibleMenu } from '../hooks/useDismissibleMenu';
import { OpenScriptLogo } from './OpenScriptLogo';
import { BottomSheetModal } from './BottomSheetModal';

export interface ProjectDashboardProps {
  onOpenProject: (projectId: string, projectData?: ScreenplayProject) => void;
  onOpenImportModal: () => void;
  currentUser: { id?: string; displayName: string; role: CollaboratorRole; platformRole?: PlatformRole };
  isAuthenticated?: boolean;
  onLogout?: () => void;
  onOpenAuthModal?: (mode: 'login' | 'register') => void;
  onOpenProfileModal?: () => void;
  onOpenAdmin?: () => void;
  enableProductionRevisions?: boolean;
}

type CategoryFilter = 'ALL' | 'Feature' | 'TV' | 'Short';

function draftFadeClass(draftColor?: string): string {
  switch ((draftColor || 'white').toLowerCase()) {
    case 'blue':
      return 'from-revision-blue/15';
    case 'pink':
      return 'from-revision-pink/15';
    case 'yellow':
      return 'from-revision-yellow/15';
    case 'green':
      return 'from-revision-green/15';
    case 'goldenrod':
    case 'buff':
      return 'from-amber-500/15';
    case 'salmon':
      return 'from-orange-500/15';
    case 'cherry':
      return 'from-red-500/15';
    default:
      return 'from-light-outline-variant/20 dark:from-dark-outline-variant/20';
  }
}

export const ProjectDashboard: React.FC<ProjectDashboardProps> = ({
  onOpenProject,
  onOpenImportModal,
  currentUser,
  isAuthenticated = true,
  onLogout,
  onOpenAuthModal,
  onOpenProfileModal,
  onOpenAdmin,
  enableProductionRevisions = false,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [projects, setProjects] = useState<ScreenplayProject[]>(() => listProjects());
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState(currentUser.displayName || '');
  const [selectedTemplate, setSelectedTemplate] = useState<ScreenplayProjectTemplate>('feature');
  const [selectedStructure, setSelectedStructure] = useState<StructureTemplateType>('three-act');
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useDismissibleMenu(isUserMenuOpen, () => setIsUserMenuOpen(false), [userMenuRef]);

  const refreshProjects = () => {
    setProjects(listProjects());
  };

  useEffect(() => {
    refreshProjects();

    const handleReconciled = (evt: Event) => {
      const detail = (evt as CustomEvent<{ projects?: ScreenplayProject[] }>)?.detail;
      if (detail?.projects && Array.isArray(detail.projects)) {
        setProjects(detail.projects);
      } else {
        refreshProjects();
      }
    };
    window.addEventListener('openscript:projects-reconciled', handleReconciled);

    const token = localStorage.getItem('openscript_auth_token');
    if (!token) {
      return () => {
        window.removeEventListener('openscript:projects-reconciled', handleReconciled);
      };
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    fetch('/api/v1/projects', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.projects && Array.isArray(data.projects)) {
          const validServerProjects = data.projects.filter(
            (srvProj: any) =>
              srvProj.id &&
              srvProj.id !== '00000000-0000-0000-0000-000000000000' &&
              srvProj.description !== 'Default Studio Project' &&
              !isProjectDeleted(srvProj.id)
          );
          const sessionUserId =
            (currentUser.id && currentUser.id !== 'default-owner' ? currentUser.id : '') ||
            localStorage.getItem('openscript_session_user_id') ||
            '';
          const reconciled = reconcileAuthenticatedProjects(sessionUserId, validServerProjects);
          setProjects(reconciled);

          // Sync any offline-created local projects up to the server, then remove them from local cache
          const unsynced = reconciled.filter((p) => !p.syncedToServer && !isProjectDeleted(p.id));
          if (unsynced.length > 0) {
            Promise.all(
              unsynced.map(async (localProj) => {
                try {
                  await provisionProjectAndDocumentOnServer(
                    localProj,
                    token,
                    normalizeAuthorName(localProj.author) || ''
                  );
                  removeProjectFromLocalCache(localProj.id);
                  return { ...localProj, syncedToServer: true };
                } catch {
                  return localProj;
                }
              })
            ).then((updatedUnsynced) => {
              const serverOnly = reconciled.filter((p) => p.syncedToServer);
              setProjects([...serverOnly, ...updatedUnsynced]);
            });
          }
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('openscript:projects-reconciled', handleReconciled);
    };
  }, [currentUser.id, currentUser.displayName, isAuthenticated]);

  const sortedProjects = [...projects].sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
  const latestProject = sortedProjects[0] || null;

  const metricsByProjectId = useMemo(() => {
    const map = new Map<string, ProjectCardMetrics>();
    for (const proj of projects) {
      map.set(proj.id, computeProjectCardMetrics(proj));
    }
    return map;
  }, [projects]);

  const latestMetrics = latestProject ? metricsByProjectId.get(latestProject.id) : undefined;

  const filteredProjects = sortedProjects.filter((p) => {
    const matchesCategory = categoryFilter === 'ALL' || inferProjectCategory(p) === categoryFilter;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return matchesCategory;
    const logline = p.metadata?.writersRoom?.pitch?.logline || '';
    const matchesQuery =
      p.title.toLowerCase().includes(q) ||
      p.author.toLowerCase().includes(q) ||
      p.draftLabel.toLowerCase().includes(q) ||
      logline.toLowerCase().includes(q);
    return matchesCategory && matchesQuery;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim() || 'Untitled Screenplay';
    const author = newAuthor.trim() || currentUser.displayName || 'Screenwriter';
    const created = createProject(title, author, selectedTemplate, selectedStructure);
    setProjects((prev) => [...prev.filter((p) => p.id !== created.id), created]);
    setIsNewProjectModalOpen(false);
    setNewTitle('');
    setSelectedTemplate('feature');
    setSelectedStructure('three-act');

    const token = localStorage.getItem('openscript_auth_token');
    if (token) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;
      try {
        await provisionProjectAndDocumentOnServer(
          created,
          token,
          author,
          controller?.signal
        );
        removeProjectFromLocalCache(created.id);
      } catch (err) {
        console.warn('Server project/document registration skipped/offline:', err);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    onOpenProject(created.id, created);
  };

  const handleDelete = (id: string, title: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm(`Are you sure you want to delete "${title}"? This cannot be undone.`)) {
      deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));

      const token = localStorage.getItem('openscript_auth_token');
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

      fetch(`/api/v1/projects/${id}`, {
        method: 'DELETE',
        headers,
      }).catch((err) => console.warn('Server project delete:', err));

      fetch(`/api/v1/documents/${id}`, {
        method: 'DELETE',
        headers,
      }).catch((err) => console.warn('Server document delete:', err));
    }
  };

  const formatRelativeTime = (isoString: string) => {
    try {
      const diffMs = Date.now() - new Date(isoString).getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays === 1) return 'Yesterday';
      return `${diffDays}d ago`;
    } catch {
      return 'Recently';
    }
  };

  const userInitials = (currentUser.displayName || 'Screenwriter')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s.charAt(0).toUpperCase())
    .join('') || 'U';

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant px-4 sm:px-6 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          {/* Brand: OpenScript Nib Logo + Wordmark */}
          <OpenScriptLogo />

          {/* Header Actions */}
          <div className="flex items-center gap-2 sm:gap-3 relative shrink-0">
            <button
              type="button"
              onClick={onOpenImportModal}
              className="group shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change"
              title="Import existing screenplay (.fdx, .fountain, .txt, .rtf)"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 17 }} aria-hidden="true">
                upload_file
              </span>
              <span className="hidden sm:inline">Import Script</span>
            </button>

            {isAuthenticated && isPlatformAdminRole(currentUser.platformRole) && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-warning-container/60 dark:bg-amber-500/15 border border-warning/30 dark:border-amber-500/30 font-label text-label-lg text-warning dark:text-amber-300 hover:bg-warning-container dark:hover:bg-amber-500/25 transition-colors duration-state-change"
                title="Open Platform Admin Console"
              >
                <ShieldCheck className="w-4 h-4" />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsNewProjectModalOpen(true)}
              className="group hidden sm:inline-flex shrink-0 items-center justify-center gap-1.5 px-3.5 py-1.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container transition-colors duration-state-change"
              style={{ boxShadow: '0 2px 6px rgba(38, 59, 78, 0.18)' }}
            >
              <span className="material-symbols-outlined transition-transform duration-surface-enter group-hover:rotate-90" style={{ fontSize: 18 }} aria-hidden="true">
                add
              </span>
              <span>New Screenplay</span>
            </button>

            {isAuthenticated ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  aria-haspopup="true"
                  aria-expanded={isUserMenuOpen}
                  aria-label="User menu and preferences"
                  onClick={() => setIsUserMenuOpen((p) => !p)}
                  className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                >
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm">
                    {userInitials}
                  </span>
                  <span className="hidden md:inline font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                    {currentUser.role}
                  </span>
                  <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant" style={{ fontSize: 16 }} aria-hidden="true">
                    expand_more
                  </span>
                </button>

                {isUserMenuOpen && (
                  <div
                    className="absolute right-0 mt-2 w-64 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 z-40 flex flex-col gap-2.5"
                    style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.08)' }}
                  >
                    <div className="pb-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
                      <p className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
                        {currentUser.displayName || 'Screenwriter'}
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize">
                        {currentUser.role} · Studio Pro
                      </p>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                        Studio theme
                      </span>
                      <button
                        type="button"
                        onClick={toggleTheme}
                        className="px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary"
                      >
                        {theme === 'dark' ? 'Light studio' : 'Dark studio'}
                      </button>
                    </div>

                    {onOpenProfileModal && (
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
                    )}

                    {onLogout && (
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
                    )}
                  </div>
                )}
              </div>
            ) : onOpenAuthModal ? (
              <button
                type="button"
                onClick={() => onOpenAuthModal('login')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg"
              >
                <span>Sign In</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Dashboard Container */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-5 pb-24 sm:pb-10 flex flex-col gap-4 sm:gap-6">
        {/* "Continue Writing" Active Studio Banner */}
        {latestProject && latestMetrics && (
          <section
            aria-label="Resume active draft"
            className="relative overflow-hidden studio-card-shadow rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2.5 sm:p-5 flex flex-row sm:flex-col lg:flex-row items-center sm:items-stretch lg:items-center justify-between gap-2.5 sm:gap-5"
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-12 sm:h-20 bg-gradient-to-b ${draftFadeClass(enableProductionRevisions ? latestProject.draftColor : 'white')} to-transparent`}
            />
            <div className="relative z-10 flex flex-col gap-1 sm:gap-2 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                {enableProductionRevisions ? (
                <span className="inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-0.5 rounded-sm bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-[10px] sm:text-label-sm max-w-full truncate">
                  <span
                    className="w-2 h-2 rounded-full border border-black/25 shrink-0"
                    style={{ backgroundColor: latestMetrics.draftInfo.hex }}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    <span className="sm:hidden">{latestProject.draftLabel || latestMetrics.draftInfo.name}</span>
                    <span className="hidden sm:inline">Active Draft · {latestProject.draftLabel || latestMetrics.draftInfo.name}</span>
                  </span>
                </span>
                ) : (
                <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-sm bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-[10px] sm:text-label-sm">
                  Active Script
                </span>
                )}
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {latestMetrics.formatCategory}
                </span>
                {enableProductionRevisions && latestMetrics.isLocked && (
                  <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-sm bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-label text-[10px] sm:text-label-sm">
                    <span className="material-symbols-outlined" style={{ fontSize: 12 }} aria-hidden="true">
                      lock
                    </span>
                    <span>Locked</span>
                  </span>
                )}
                <span className="font-label text-[11px] sm:text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {latestMetrics.pageRuntimeLabel}
                  <span className="hidden sm:inline">
                    {' '}· {latestMetrics.sceneCount} {latestMetrics.sceneCount === 1 ? 'scene' : 'scenes'}
                  </span>
                </span>
                {latestMetrics.openNotesCount > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-label text-label-sm tabular-nums">
                    <span className="material-symbols-outlined" style={{ fontSize: 12 }} aria-hidden="true">
                      comment
                    </span>
                    <span>
                      {latestMetrics.openNotesCount} open {latestMetrics.openNotesCount === 1 ? 'note' : 'notes'}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-3 flex-wrap min-w-0">
                <h2 className="font-script text-base sm:text-script-heading leading-tight text-light-on-surface dark:text-dark-on-surface uppercase truncate max-w-full">
                  {latestProject.title.toUpperCase()}
                </h2>
                <span className="hidden sm:inline font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Updated {formatRelativeTime(latestProject.updatedAt)} · by {normalizeAuthorName(latestProject.author) || 'Screenwriter'}
                </span>
              </div>
              {latestMetrics.logline && (
                <p className="hidden sm:line-clamp-1 font-body text-body-sm italic text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-3xl">
                  &ldquo;{latestMetrics.logline}&rdquo;
                </p>
              )}
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-4 shrink-0">
              <button
                type="button"
                aria-label="Resume Script"
                onClick={() => onOpenProject(latestProject.id, latestProject)}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-xs sm:text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                  edit
                </span>
                <span className="sm:hidden">Resume</span>
                <span className="hidden sm:inline">Resume Script</span>
              </button>
            </div>
          </section>
        )}

        {/* Controls Row & Projects */}
        <section aria-labelledby="projects-heading" className="flex flex-col gap-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 id="projects-heading" className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                Your Screenplay Projects
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {filteredProjects.length} {filteredProjects.length === 1 ? 'script' : 'scripts'}
              </span>

              {/* Category Filter Pills */}
              <div
                role="group"
                aria-label="Filter by format"
                className="inline-flex items-center p-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
              >
                {(['ALL', 'Feature', 'TV', 'Short'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-sm font-label text-label-sm transition-colors ${
                      categoryFilter === cat
                        ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-sm'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                    }`}
                  >
                    {cat === 'ALL' ? 'All' : cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full lg:w-auto">
              {/* Search Input with Clear X */}
              <div className="relative flex-1 lg:w-72 flex items-center">
                <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 pointer-events-none" style={{ fontSize: 18 }} aria-hidden="true">
                  search
                </span>
                <input
                  type="text"
                  enterKeyHint="search"
                  placeholder="Search title, author, or draft..."
                  aria-label="Search screenplay projects"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant font-body text-body-sm focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 inline-flex items-center justify-center w-5 h-5 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }} aria-hidden="true">
                      close
                    </span>
                  </button>
                )}
              </div>

              {/* Grid / Compact List Toggle */}
              <div
                role="group"
                aria-label="Layout view"
                className="inline-flex items-center p-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Grid view"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-sm transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                    grid_view
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'list'}
                  aria-label="Compact list view"
                  onClick={() => setViewMode('list')}
                  className={`p-1.5 rounded-sm transition-colors ${
                    viewMode === 'list'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                    view_list
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Projects Grid / Compact List or Empty State */}
          {filteredProjects.length === 0 ? (
            <div className="rounded-md border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-10 flex flex-col items-center justify-center text-center gap-3">
              <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant" style={{ fontSize: 32 }} aria-hidden="true">
                menu_book
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                  No matching scripts
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {searchQuery || categoryFilter !== 'ALL'
                    ? 'Try clearing your search or category filter.'
                    : 'Create your first screenplay or import an existing script.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(searchQuery || categoryFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                    }}
                    className="px-3.5 py-1.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg text-light-on-surface dark:text-dark-on-surface"
                  >
                    Reset view
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsNewProjectModalOpen(true)}
                  className="px-3.5 py-1.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg"
                >
                  Create Screenplay
                </button>
              </div>
            </div>
          ) : viewMode === 'list' ? (
            <div className="flex flex-col gap-2.5">
              {filteredProjects.map((project) => {
                const genres = project.metadata?.writersRoom?.pitch?.genreTags?.slice(0, 3) || [];
                const metrics = metricsByProjectId.get(project.id) || computeProjectCardMetrics(project);
                return (
                  <div
                    key={project.id}
                    onClick={() => onOpenProject(project.id, project)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProject(project.id, project);
                      }
                    }}
                    className="group relative studio-card-shadow overflow-hidden rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change flex items-center justify-between gap-4 px-5 py-4 cursor-pointer"
                  >
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 w-40 bg-gradient-to-r ${draftFadeClass(enableProductionRevisions ? project.draftColor : 'white')} to-transparent`}
                    />
                    <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <h3 className="font-editorial text-headline-lg-mobile text-light-on-surface dark:text-dark-on-surface truncate uppercase">
                            {project.title.toUpperCase()}
                          </h3>
                          {enableProductionRevisions && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                            <span
                              className="w-2 h-2 rounded-full border border-black/25 shrink-0"
                              style={{ backgroundColor: metrics.draftInfo.hex }}
                              aria-hidden="true"
                            />
                            <span>{project.draftLabel || 'First Draft'}</span>
                          </span>
                          )}
                          {enableProductionRevisions && metrics.isLocked && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-label text-label-sm shrink-0">
                              <span className="material-symbols-outlined" style={{ fontSize: 12 }} aria-hidden="true">
                                lock
                              </span>
                              <span>Locked</span>
                            </span>
                          )}
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate tabular-nums">
                          {normalizeAuthorName(project.author) || 'Screenwriter'} · {metrics.formatCategory} · {metrics.pageRuntimeLabel} · {metrics.sceneCount} {metrics.sceneCount === 1 ? 'scene' : 'scenes'} · {formatRelativeTime(project.updatedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="relative z-10 flex items-center gap-2 shrink-0">
                      {metrics.openNotesCount > 0 && (
                        <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-label text-label-sm tabular-nums whitespace-nowrap">
                          <span className="material-symbols-outlined" style={{ fontSize: 12 }} aria-hidden="true">
                            comment
                          </span>
                          <span>
                            {metrics.openNotesCount} {metrics.openNotesCount === 1 ? 'note' : 'notes'}
                          </span>
                        </span>
                      )}
                      {genres.length > 0 && (
                        <div className="hidden md:flex items-center gap-1.5">
                          {genres.map((g: string) => (
                            <span
                              key={g}
                              className="px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm whitespace-nowrap"
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleDelete(project.id, project.title, e)}
                        title="Delete Project"
                        aria-label={`Delete ${project.title}`}
                        className="p-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-error-container dark:hover:bg-dark-error-container hover:text-light-error dark:hover:text-dark-error"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                          delete
                        </span>
                      </button>
                      <span className="material-symbols-outlined text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" style={{ fontSize: 18 }} aria-hidden="true">
                        arrow_forward
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
              {filteredProjects.map((project) => {
                const genres = project.metadata?.writersRoom?.pitch?.genreTags?.slice(0, 3) || [];
                const metrics = metricsByProjectId.get(project.id) || computeProjectCardMetrics(project);
                return (
                  <div
                    key={project.id}
                    onClick={() => onOpenProject(project.id, project)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProject(project.id, project);
                      }
                    }}
                    className="group relative studio-card-shadow overflow-hidden h-full min-h-[13rem] rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary dark:hover:border-dark-primary hover:-translate-y-0.5 transition-all duration-state-change flex flex-col justify-between cursor-pointer"
                  >
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b ${draftFadeClass(enableProductionRevisions ? project.draftColor : 'white')} to-transparent`}
                    />

                    {/* Top Header: Draft Revision Color, Format, Lock Status & Delete Action */}
                    <div className="relative z-10 flex items-center justify-between gap-2 px-4 pt-3">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        {enableProductionRevisions && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <span
                            className="w-2 h-2 rounded-full border border-black/25 shrink-0"
                            style={{ backgroundColor: metrics.draftInfo.hex }}
                            aria-hidden="true"
                          />
                          <span>{project.draftLabel || 'First Draft'}</span>
                        </span>
                        )}
                        <span className="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {metrics.formatCategory}
                        </span>
                        {enableProductionRevisions && metrics.isLocked && (
                          <span
                            title="Production script pages & scene numbers locked"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-label text-label-sm"
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 12 }} aria-hidden="true">
                              lock
                            </span>
                            <span>Locked</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleDelete(project.id, project.title, e)}
                          title="Delete Project"
                          aria-label={`Delete ${project.title}`}
                          className="p-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-error-container dark:hover:bg-dark-error-container hover:text-light-error dark:hover:text-dark-error sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }} aria-hidden="true">
                            delete
                          </span>
                        </button>
                        <ProjectCardCollaborators people={project.cardCollaborators || (
                          !project.syncedToServer && currentUser.id
                            ? [{ id: currentUser.id, displayName: currentUser.displayName }]
                            : []
                        )} />
                      </div>
                    </div>

                    {/* Centered Editorial Cover Content */}
                    <div className="relative z-10 px-6 py-5 flex-1 flex flex-col items-center justify-center text-center gap-2">
                      <h3 className="font-editorial text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance uppercase">
                        {project.title.toUpperCase()}
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Screenplay by {normalizeAuthorName(project.author) || 'Screenwriter'}
                      </p>
                      {metrics.logline && (
                        <p className="font-body text-body-sm italic text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2 max-w-md">
                          &ldquo;{metrics.logline}&rdquo;
                        </p>
                      )}
                      {genres.length > 0 && (
                        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                          {genres.map((g: string) => (
                            <span
                              key={g}
                              className="px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm whitespace-nowrap"
                            >
                              {g}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Card Footer Metadata: Page Count + Runtime, Scenes, Open Notes, Updated */}
                    <div className="relative z-10 px-4 pb-3 pt-2 flex items-center justify-between gap-2 flex-wrap font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-light-on-surface dark:text-dark-on-surface font-medium" title={metrics.runtimeLabel ? `Estimated runtime ${metrics.runtimeLabel}` : undefined}>
                          <FileText size={15} aria-hidden="true" />
                          {metrics.pageCount} {metrics.pageCount === 1 ? 'page' : 'pages'}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clapperboard size={15} aria-hidden="true" />
                          {metrics.sceneCount} {metrics.sceneCount === 1 ? 'scene' : 'scenes'}
                        </span>
                        {metrics.openNotesCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-medium">
                              <span className="material-symbols-outlined" style={{ fontSize: 13 }} aria-hidden="true">
                                comment
                              </span>
                              <span>
                                {metrics.openNotesCount} open {metrics.openNotesCount === 1 ? 'note' : 'notes'}
                              </span>
                            </span>
                          </>
                        )}
                      </div>
                      <span>Updated {formatRelativeTime(project.updatedAt).replace(/^Just now$/, 'just now')}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Mobile Floating Action Button (< 640px) */}
      <button
        type="button"
        onClick={() => setIsNewProjectModalOpen(true)}
        className="sm:hidden fixed bottom-6 right-5 z-30 inline-flex items-center gap-1.5 px-4 py-3 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg"
        style={{ boxShadow: '0 6px 20px rgba(0,0,0,0.18)' }}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
          add
        </span>
        <span>New Script</span>
      </button>

      {/* Create New Screenplay Modal (Bottom Sheet on Mobile, Centered Dialog on Desktop) */}
      {isNewProjectModalOpen && (
        <BottomSheetModal
          onClose={() => setIsNewProjectModalOpen(false)}
          backdropClassName="bg-light-on-surface/40 dark:bg-dark-surface-container-lowest/70"
          sheetClassName="sm:max-w-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface"
        >
          <div className="p-6 flex flex-col gap-5">
            <header className="flex items-center justify-between gap-4">
              <h2 className="font-headline text-headline-lg-mobile text-light-on-surface dark:text-dark-on-surface">
                New Screenplay
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsNewProjectModalOpen(false)}
                className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 inline-flex items-center justify-center rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                  close
                </span>
              </button>
            </header>

            <form onSubmit={handleCreate} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Script title
                </span>
                <input
                  type="text"
                  placeholder="e.g., THE WINTER HARBOR"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  autoFocus
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-script text-script-body uppercase focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Author
                </span>
                <input
                  type="text"
                  placeholder="Elena Mercer"
                  value={newAuthor}
                  onChange={(e) => setNewAuthor(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-md focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Structure template
                  </span>
                  <select
                    value={selectedTemplate}
                    onChange={(e) => setSelectedTemplate(e.target.value as ScreenplayProjectTemplate)}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-sm focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  >
                    <option value="blank">Blank Spec</option>
                    <option value="feature">Feature Spec (3-Act)</option>
                    <option value="tv_drama">TV 1-Hour Drama</option>
                    <option value="sitcom">30-Min Sitcom</option>
                    <option value="short">Dramatic Short</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Beat sheet
                  </span>
                  <select
                    value={selectedStructure}
                    onChange={(e) => setSelectedStructure(e.target.value as StructureTemplateType)}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-body text-body-sm focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none"
                  >
                    <option value="blank">None</option>
                    <option value="three-act">3-Act Classic</option>
                    <option value="save-the-cat">Save the Cat</option>
                    <option value="tv-episodic">TV Episodic</option>
                  </select>
                </label>
              </div>

              <footer className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewProjectModalOpen(false)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container dark:hover:bg-dark-primary-container"
                >
                  Create &amp; Write
                </button>
              </footer>
            </form>
          </div>
        </BottomSheetModal>
      )}
    </div>
  );
};
