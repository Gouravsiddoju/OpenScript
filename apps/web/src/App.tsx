import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  FileText, 
  Code, 
  BarChart2, 
  Download, 
  Printer, 
  Save,
  CheckCircle2, 
  Clock, 
  ChevronRight, 
  Menu, 
  X, 
  Plus, 
  LayoutGrid, 
  Maximize2, 
  Minimize2, 
  Edit3,
  Upload,
  FileCode,
  Lock,
  Unlock,
  Layers,
  ChevronDown,
  AlertCircle,
  Zap,
  Radio,
  Keyboard,
  Cloud,
  BookOpen,
  SlidersHorizontal,
  Loader2,
} from 'lucide-react';
import { isNonCharacterCue, isSceneHeadingCandidate } from '@openscript/screenplay-schema';
import { InteractiveTour } from './components/InteractiveTour';
import { ScreenplayEditor } from './components/ScreenplayEditor';
import { StudioHeader, LeftIconRail, StudioFooter } from './components/StudioShell';
import { useTheme } from './hooks/useTheme';
import { shouldMountScreenplayEditor } from './utils/screenplayEditorMount';
import { FountainView } from './components/FountainView';
import { ProductionReports } from './components/ProductionReports';
import { SceneNavigator, SceneItem, SceneFolder } from './components/SceneNavigator';
import { BeatBoard, updateBeatSummaryMap } from './components/BeatBoard';
import { WritersRoom, WritersRoomTabId } from './components/writersRoom/WritersRoom';
import { normalizeWritersRoomData } from './utils/writersRoomSync';
import { shouldToggleFocusModeOnDoubleClick, shouldExitFocusModeOnEscape } from './utils/focusMode';
import { useDismissibleMenu } from './hooks/useDismissibleMenu';
import { canApplyRestContentToEditor, resolveCollabWsUrl } from './utils/collabHydration';
import { resolveProjectRevision } from './utils/projectOpenRevision';
import { readRevisionMarksVisibility, writeRevisionMarksVisibility } from './utils/revisionMarksVisibility';
import { TitlePageModal, TitlePageMetadata } from './components/TitlePageModal';
import { ConflictModal } from './components/ConflictModal';
import { SprintWidget } from './components/SprintWidget';
import { ScriptNotesPanel } from './components/ScriptNotesPanel';
import { ShareModal } from './components/ShareModal';
import { WordShareSidebar, LiveAwarenessPeer } from './components/WordShareSidebar';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { UserProfileModal, UserProfileData } from './components/UserProfileModal';
import { AuthModal, AuthMode } from './components/AuthModal';
import { getInitialAuthToken, shouldVerifySessionWithServer } from './utils/authSession';
import { parseProjectRole, resolveProjectRole, VerifiedProjectRole } from './utils/projectRole';
import { SceneTakesModal } from './components/SceneTakesModal';
import { SceneRevisionsDrawer } from './components/SceneRevisionsDrawer';
import { CollaboratorWorkingCopy } from './components/CollaboratorWorkingCopy';
import { WorkingCopyReview } from './components/WorkingCopyReview';
import { workingCopyHtml } from './utils/workingCopyEditor';
import {
  applySceneBlocksAtomically,
  findSceneRangeInDoc,
  extractSceneBlocksFromDoc,
  findSceneIdAtPos,
  listScenesFromDoc,
} from './utils/sceneRevisionSync';
import { ImportModal } from './components/ImportModal';
import { ExportModal } from './components/ExportModal';
import { CloudStorageModal } from './components/CloudStorageModal';
import { ProjectDashboard } from './components/ProjectDashboard';
import {
  LegalDocumentView,
  LegalDocType,
  TermsAcceptanceGate,
  resolveLegalPathname,
} from './components/LegalDocumentView';
import {
  ClientVersionStatus,
  evaluateClientVersionStatus,
} from '@openscript/screenplay-schema';
import { CLIENT_APP_VERSION } from './utils/appVersion';
import { isAdminPathname, isAdminLoginPathname, isAdminForgotPathname } from './utils/adminRouting';

const LazyAdminDashboard = React.lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const LazyAdminAuthScreen = React.lazy(() =>
  import('./components/admin/AdminAuthScreen').then((m) => ({ default: m.AdminAuthScreen }))
);
import {
  listProjects,
  getProject,
  saveProject,
  removeProjectFromLocalCache,
  createProject,
  clearActiveWorkspaceSelection,
  getActiveProjectId,
  setActiveProjectId,
  isProjectDeleted,
  reconcileAuthenticatedProjects,
  clearSessionWorkspaceCache,
  ScreenplayProject,
  LEGACY_UNTITLED_PLACEHOLDER_LINE,
  isLegacyUntitledPlaceholder,
  isPlaceholderTitle,
  resolveCanonicalTitle,
  normalizeAuthorName,
} from './utils/projectStore';
import {
  CURRENT_VIEW_STORAGE_KEY,
  canAutosaveDocument,
  getExplicitDocumentTarget,
  isDashboardLocation,
  hasExplicitEditorTarget,
  resolveInitialView,
  buildDashboardUrl,
  buildEditorUrl,
} from './utils/viewNavigation';
import { htmlToBlocks, saveScreenplayToLocalDisk } from './utils/exporter';
import { persistImportedProjectBeforeActivation } from './utils/importedProjectActivation';
import { ImportedScreenplayResult } from './utils/importer';
import { fountainToHtml, parseFountain, blocksToHtml, serializeFountain } from '@openscript/fountain';
import { createSafetyBackup, isFountainContentIdentical, smartMergeFountain, stripConflictMarkers } from './utils/conflictResolver';
import { parseFdx, serializeFdx } from '@openscript/fdx';
import { 
  PRODUCTION_REVISION_SEQUENCE, 
  RevisionDraftInfo, 
  RevisionColor, 
  normalizeRevisionColor,
  calculateLockedSceneNumber,
  createScreenplayBlock,
  ScriptNote,
  ScriptNoteCategory,
  CollaboratorRole,
  CollaboratorProfile,
  LivePresence,
  SceneTake,
  canFinalizeSceneTake,
  canAccessWorkspaceViews,
  canAddNotes,
  canEditTitlePage,
  canExportScript,
  WritersRoomData,
  createDefaultWritersRoomData,
  BeatGraphPosition,
  BeatGraphEdge,
  DEFAULT_SYSTEM_SETTINGS,
  CURRENT_TERMS_VERSION,
  isPlatformAdminRole,
} from '@openscript/screenplay-schema';

const INITIAL_SCRIPT_HTML = '';

function computeEighths(lineCount: number): string {
  const eighths = Math.max(1, Math.round((lineCount / 54) * 8));
  const pages = Math.floor(eighths / 8);
  const rem = eighths % 8;
  if (pages === 0) return `${rem}/8`;
  if (rem === 0) return `${pages}`;
  return `${pages} ${rem}/8`;
}

function extractScenes(html: string): SceneItem[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const children = Array.from(doc.body.children);
  
  const scenes: SceneItem[] = [];
  let currentScene: SceneItem | null = null;
  let currentFountainPieces: string[] = [];
  let currentHtmlPieces: string[] = [];
  let sceneIndex = 0;
  let lineCount = 0;

  for (const el of children) {
    const text = el.textContent?.trim() || '';
    if (!text && !el.classList.contains('script-dual-dialogue')) continue;

    if (el.classList.contains('script-scene-heading')) {
      if (currentScene) {
        currentScene.fountainText = currentFountainPieces.join('').trim();
        currentScene.sceneHtml = currentHtmlPieces.join('');
        currentScene.eighths = computeEighths(lineCount);
        scenes.push(currentScene);
      }
      sceneIndex++;
      const upper = text.toUpperCase();
      const isIntExt = /^(INT\/EXT|INT\.\/EXT\.|I\/E)(\.|\s|$)/i.test(upper);
      const isInt = !isIntExt && /^INT(\.|\s|$)/i.test(upper);
      const isExt = !isIntExt && /^EXT(\.|\s|$)/i.test(upper);
      const setting: 'INT' | 'EXT' | 'INT/EXT' = isIntExt ? 'INT/EXT' : isInt ? 'INT' : isExt ? 'EXT' : 'INT';
      
      const withoutPrefix = upper
        .replace(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.|EST\.|SUPER\s*TITLE:\s*|SUPER:\s*|TITLE\s*CARD:\s*|TITLE:\s*)\s*/i, '')
        .replace(/["']/g, '');
      const parts = withoutPrefix.split(/\s*-\s*/);
      const location = parts[0]?.trim() || upper;
      const timeOfDay = parts[1]?.trim() || 'DAY';

      currentScene = {
        id: sceneIndex,
        slugline: upper,
        setting,
        location,
        timeOfDay,
        fountainText: '',
        sceneHtml: '',
        characters: [],
        actionSnippet: '',
        hasRevisions: false,
        revisedLines: [],
      };
      currentFountainPieces = [upper + '\n\n'];
      currentHtmlPieces = [el.outerHTML];
      lineCount = 1;
    } else if (currentScene) {
      currentHtmlPieces.push(el.outerHTML);
      lineCount++;

      const isBlockRevised = el.classList.contains('revision-marker') || el.getAttribute('data-revision-mark') === 'true';
      if (isBlockRevised) {
        currentScene.hasRevisions = true;
        if (!currentScene.revisedLines) currentScene.revisedLines = [];
        currentScene.revisedLines.push(text);
      }
      const asteriskSuffix = isBlockRevised ? ' *' : '';

      if (el.classList.contains('script-action')) {
        if (!currentScene.actionSnippet) {
          currentScene.actionSnippet = text;
        }
        currentFountainPieces.push(text + asteriskSuffix + '\n\n');
      } else if (el.classList.contains('script-character')) {
        const charName = text.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
        if (charName && !isNonCharacterCue(charName) && !currentScene.characters.includes(charName)) {
          currentScene.characters.push(charName);
        }
        // In Fountain spec: Character cue MUST be followed immediately by parenthetical or dialogue with \n (single newline)
        currentFountainPieces.push(charName + '\n');
      } else if (el.classList.contains('script-parenthetical')) {
        // Parenthetical must be followed by single \n before dialogue
        currentFountainPieces.push(text + '\n');
      } else if (el.classList.contains('script-dialogue')) {
        // Dialogue terminates character speech block with double newline \n\n
        currentFountainPieces.push(text + asteriskSuffix + '\n\n');
      } else if (el.classList.contains('script-transition')) {
        currentFountainPieces.push(`> ${text}\n\n`);
      } else if (el.classList.contains('script-dual-dialogue')) {
        el.querySelectorAll('.script-character').forEach((c) => {
          const name = c.textContent?.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
          if (name && !isNonCharacterCue(name) && currentScene && !currentScene.characters.includes(name)) {
            currentScene.characters.push(name);
          }
        });
        currentFountainPieces.push(text + '\n\n');
      } else {
        currentFountainPieces.push(text + '\n\n');
      }
    }
  }

  if (currentScene) {
    currentScene.fountainText = currentFountainPieces.join('').trim();
    currentScene.sceneHtml = currentHtmlPieces.join('');
    currentScene.eighths = computeEighths(lineCount);
    scenes.push(currentScene);
  }

  return scenes;
}

/**
 * Records acceptance of the current Terms of Service and Privacy Policy.
 * Sends a bodyless POST with only the Authorization header (no Content-Type)
 * to avoid HTTP 400 on servers that reject content-type headers with empty bodies.
 */
export async function acceptTerms(authToken: string): Promise<Response> {
  return fetch('/api/v1/auth/accept-terms', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  });
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [documentId, setDocumentId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlDocId = params.get('doc') || params.get('documentId') || params.get('id') || params.get('docId');
      if (urlDocId && urlDocId.trim()) {
        const cleanId = urlDocId.trim();
        if (!isProjectDeleted(cleanId)) {
          localStorage.setItem('openscript_doc_id', cleanId);
          return cleanId;
        }
      }
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      if (pathParts.length >= 2 && (pathParts[0] === 'join' || pathParts[0] === 'doc' || pathParts[0] === 'docs')) {
        const pathDocId = pathParts[1].trim();
        if (pathDocId && pathDocId.length > 5 && !isProjectDeleted(pathDocId)) {
          localStorage.setItem('openscript_doc_id', pathDocId);
          return pathDocId;
        }
      }
    } catch {}

    let id = localStorage.getItem('openscript_doc_id');
    if (!id || id === '00000000-0000-0000-0000-000000000000' || isProjectDeleted(id)) {
      id = getActiveProjectId();
      localStorage.setItem('openscript_doc_id', id);
    }
    return id;
  });
  const documentIdRef = useRef<string>(documentId);
  documentIdRef.current = documentId;
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' && isAdminPathname(window.location.pathname)
  );
  const [legalRoute, setLegalRoute] = useState<LegalDocType | null>(() =>
    typeof window !== 'undefined' ? resolveLegalPathname(window.location.pathname) : null
  );

  const [isDashboardOpen, setIsDashboardOpen] = useState<boolean>(() => {
    try {
      const initialView = resolveInitialView({
        pathname: window.location.pathname,
        search: window.location.search,
        storedView: localStorage.getItem(CURRENT_VIEW_STORAGE_KEY),
      });
      return initialView === 'dashboard';
    } catch {
      return false;
    }
  });

  const openDashboardView = () => {
    setIsDashboardOpen(true);
    try {
      localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'dashboard');
      const nextUrl = buildDashboardUrl(window.location.href);
      if (window.location.href !== nextUrl) {
        window.history.pushState({ view: 'dashboard' }, '', nextUrl);
      }
    } catch {}
  };

  const openEditorView = (targetDocId: string, usePushState = true) => {
    setIsDashboardOpen(false);
    try {
      localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'editor');
      const nextUrl = buildEditorUrl(window.location.href, targetDocId);
      if (window.location.href !== nextUrl) {
        if (usePushState) {
          window.history.pushState({ view: 'editor', doc: targetDocId }, '', nextUrl);
        } else {
          window.history.replaceState({ view: 'editor', doc: targetDocId }, '', nextUrl);
        }
      }
    } catch {}
  };

  // Support browser back/forward navigation seamlessly between Dashboard, Editor, and Admin
  useEffect(() => {
    const handlePopState = () => {
      const nextLegal = resolveLegalPathname(window.location.pathname);
      setLegalRoute(nextLegal);
      setIsAdminRoute(isAdminPathname(window.location.pathname));
      if (isAdminPathname(window.location.pathname) || nextLegal) return;
      try {
        const nextView = resolveInitialView({
          pathname: window.location.pathname,
          search: window.location.search,
          storedView: null,
        });
        if (nextView === 'dashboard') {
          setIsDashboardOpen(true);
          localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'dashboard');
        } else {
          setIsDashboardOpen(false);
          localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'editor');
        }
      } catch {}
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const [isInitialDocLoading, setIsInitialDocLoading] = useState(true);
  const [isSaved, setIsSaved] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'saving' | 'local-only'>('synced');
  const [localSaveNotification, setLocalSaveNotification] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<'screenplay' | 'beats' | 'fountain' | 'reports' | 'writers-room'>('screenplay');
  const [writersRoomTab, setWritersRoomTab] = useState<WritersRoomTabId>('pitch');
  const [zoomHost, setZoomHost] = useState<HTMLDivElement | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;
  const enteredFullscreenViaFocusRef = useRef(false);
  const [isTitleModalOpen, setIsTitleModalOpen] = useState(false);
  const [isRevisionMenuOpen, setIsRevisionMenuOpen] = useState(false);
  
  // Phase 2 Ergonomics state
  const [isSprintWidgetOpen, setIsSprintWidgetOpen] = useState(false);
  const [isTypewriterMode, setIsTypewriterMode] = useState(false);
  const [isolatedCharacter, setIsolatedCharacter] = useState<string | null>(null);

  // Phase 3 Realtime Collaboration & ScriptNotes state
  const [isNotesPanelOpen, setIsNotesPanelOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  // Smart Auto-revealing Header on Scroll & Studio Guide State
  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const [isToolbarVisible, setIsToolbarVisible] = useState(true);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [earlyAccessWelcomeName, setEarlyAccessWelcomeName] = useState<string | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const lastScrollTopRef = useRef(0);
  const revisionMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuToggleRef = useRef<HTMLButtonElement>(null);

  useDismissibleMenu(
    isRevisionMenuOpen,
    () => setIsRevisionMenuOpen(false),
    [revisionMenuRef, mobileMenuRef]
  );

  useDismissibleMenu(
    isMobileMenuOpen,
    () => {
      setIsMobileMenuOpen(false);
      setIsRevisionMenuOpen(false);
    },
    [mobileMenuRef, mobileMenuToggleRef]
  );

  const toggleFocusMode = (next?: boolean) => {
    const nextState = typeof next === 'boolean' ? next : !focusModeRef.current;
    if (nextState) {
      setActiveMode((prev) => (prev !== 'screenplay' ? 'screenplay' : prev));
      setIsMobileMenuOpen(false);
      setIsRevisionMenuOpen(false);
      if (typeof document !== 'undefined' && document.documentElement?.requestFullscreen && !document.fullscreenElement) {
        enteredFullscreenViaFocusRef.current = true;
        document.documentElement.requestFullscreen().catch(() => {
          enteredFullscreenViaFocusRef.current = false;
        });
      }
    } else if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
      enteredFullscreenViaFocusRef.current = false;
      document.exitFullscreen().catch(() => {});
    }
    focusModeRef.current = nextState;
    setFocusMode(nextState);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && enteredFullscreenViaFocusRef.current) {
        enteredFullscreenViaFocusRef.current = false;
        focusModeRef.current = false;
        setFocusMode(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleWorkspaceScroll = (_e: React.UIEvent<HTMLDivElement>) => {
    if (focusModeRef.current) return;
    // Top header bar and format toolbar remain constant and pinned at all times while scrolling
    if (!isHeaderVisible) setIsHeaderVisible(true);
    if (!isToolbarVisible) setIsToolbarVisible(true);
  };


  // Auto-detect invited co-writer from URL parameters
  useEffect(() => {
    try {
      // URL parameters are only for the local sandbox. Signed-in roles come from the server.
      if (localStorage.getItem('openscript_auth_token')) return;
      const params = new URLSearchParams(window.location.search);
      const urlRole = params.get('role');
      const urlCollab = params.get('collab') || params.get('email');
      if (urlRole && ['owner', 'co-writer', 'commenter', 'reader'].includes(urlRole)) {
        setCurrentUserRole(urlRole as CollaboratorRole);
        localStorage.setItem('openscript_user_role', urlRole);
      }
      if (urlCollab && urlCollab.trim() && urlCollab.includes('@')) {
        const cleanEmail = urlCollab.trim().toLowerCase();
        const dName = cleanEmail.split('@')[0];
        setCurrentUser((prev) => {
          const updated = {
            ...prev,
            email: cleanEmail,
            displayName: dName,
            color: '#ec4899',
          };
          localStorage.setItem('openscript_current_user', JSON.stringify(updated));
          return updated;
        });
      }
    } catch {}
  }, []);

  // User Profile & Authentication state
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode>(() =>
    new URLSearchParams(window.location.search).get('access') === 'request' ? 'beta-request' : 'login'
  );
  const [authResetToken, setAuthResetToken] = useState<string | null>(null);
  const [adminSetupToken, setAdminSetupToken] = useState<string | null>(null);
  const [selectedPeerProfile, setSelectedPeerProfile] = useState<UserProfileData | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      const normalizedPath = window.location.pathname.replace(/\/+$/, '') || '/';
      const params = new URLSearchParams(window.location.search);
      if (normalizedPath === '/login' || params.get('logout') === '1') {
        localStorage.removeItem('openscript_auth_token');
        localStorage.removeItem('openscript_current_user');
        localStorage.removeItem('openscript_user_role');
        localStorage.removeItem('openscript_session_user_id');
        return null;
      }
    } catch {}
    const stored = localStorage.getItem('openscript_auth_token');
    const resolved = getInitialAuthToken(stored);
    if (stored && !resolved) {
      localStorage.removeItem('openscript_auth_token');
    }
    return resolved;
  });
  // Keep the active view / document ID reflected in the browser URL address bar once authenticated
  useEffect(() => {
    if (isAdminRoute || legalRoute) return;
    try {
      if (!authToken) {
        return;
      }
      if (isDashboardOpen) {
        localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'dashboard');
        if (!isDashboardLocation(window.location.pathname, window.location.search)) {
          window.history.replaceState({ view: 'dashboard' }, '', buildDashboardUrl(window.location.href));
        }
        return;
      }
      if (!documentId) return;
      const url = new URL(window.location.href);
      if (url.searchParams.get('doc') !== documentId || url.searchParams.get('view') === 'dashboard') {
        window.history.replaceState({ view: 'editor', doc: documentId }, '', buildEditorUrl(window.location.href, documentId));
      }
    } catch {}
  }, [authToken, documentId, isDashboardOpen, isAdminRoute]);
  const [isWorkspaceReconciled, setIsWorkspaceReconciled] = useState(!authToken);
  const [isDocumentHydrated, setIsDocumentHydrated] = useState(!authToken);
  const [currentUser, setCurrentUser] = useState<UserProfileData>(() => {
    const saved = localStorage.getItem('openscript_current_user');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return {
      id: 'default-owner',
      email: '',
      displayName: 'Screenwriter',
      role: 'owner',
      studio: 'OpenScript Studio',
      color: '#f59e0b',
    };
  });


  // Scene Takes & Alternate Versions (RBAC: Propose by Co-Writer, Finalize by Owner)
  const [selectedSceneForTakes, setSelectedSceneForTakes] = useState<SceneItem | null>(null);
  const [isSceneTakesModalOpen, setIsSceneTakesModalOpen] = useState(false);
  const [sceneTakes, setSceneTakes] = useState<SceneTake[]>(() => {
    const saved = localStorage.getItem(('openscript_scene_takes_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch {}
    }
    return [];
  });


  const handleOpenSceneTakesForBlockText = (blockText: string) => {
    const textSnippet = blockText.trim();
    const matchingScene = scenes.find((s) => 
      s.fountainText.includes(textSnippet) || 
      (s.revisedLines && s.revisedLines.some(l => textSnippet.includes(l) || l.includes(textSnippet)))
    );
    if (matchingScene) {
      handleOpenSceneTakes(matchingScene);
    } else if (scenes.length > 0) {
      handleOpenSceneTakes(scenes[0]);
    }
  };

  const handleOpenSceneTakes = (scene: SceneItem) => {
    setSelectedSceneForTakes(scene);

    const existingTakesForScene = sceneTakes.filter((t) => t.sceneId === scene.id);

    if (existingTakesForScene.length === 0) {
      const newTakes: SceneTake[] = [];

      if (scene.hasRevisions) {
        // Take 1: Baseline before revisions
        const baselineFountain = scene.fountainText
          .split('\n')
          .map((line) => line.replace(/\s*\*$/, '').trimEnd())
          .join('\n');

        const baselineTake: SceneTake = {
          id: `take-${scene.id}-baseline`,
          sceneId: scene.id,
          takeNumber: 1,
          title: 'Take 1 (Original Baseline)',
          fountainText: baselineFountain,
          authorName: 'Master Script',
          authorRole: 'owner',
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          isFinalized: false,
        };

        // Take 2: Active Revision Draft with asterisks
        const revisionTake: SceneTake = {
          id: `take-${scene.id}-revision`,
          sceneId: scene.id,
          takeNumber: 2,
          title: `Take 2 (${activeRevisionColor.toUpperCase()} Draft Revision) *`,
          fountainText: scene.fountainText,
          authorName: currentUser.displayName,
          authorRole: currentUserRole,
          createdAt: new Date().toISOString(),
          isFinalized: true,
        };

        newTakes.push(baselineTake, revisionTake);
      } else {
        const masterTake: SceneTake = {
          id: `take-${scene.id}-master`,
          sceneId: scene.id,
          takeNumber: 1,
          title: 'Take 1 (Original Master)',
          fountainText: scene.fountainText,
          authorName: currentUser.displayName,
          authorRole: currentUserRole,
          createdAt: new Date().toISOString(),
          isFinalized: true,
        };
        newTakes.push(masterTake);
      }

      const updated = [...sceneTakes, ...newTakes];
      setSceneTakes(updated);
      localStorage.setItem(('openscript_scene_takes_' + documentId), JSON.stringify(updated));
    } else if (scene.hasRevisions) {
      // If takes exist, check if an active revision take with asterisk exists
      const hasRevTake = existingTakesForScene.some((t) => t.title.includes('*'));
      if (!hasRevTake) {
        const nextNum = existingTakesForScene.length + 1;
        const newRevTake: SceneTake = {
          id: `take-${scene.id}-rev-${Date.now()}`,
          sceneId: scene.id,
          takeNumber: nextNum,
          title: `Take ${nextNum} (${activeRevisionColor.toUpperCase()} Draft Revision) *`,
          fountainText: scene.fountainText,
          authorName: currentUser.displayName,
          authorRole: currentUserRole,
          createdAt: new Date().toISOString(),
          isFinalized: true,
        };
        const updated = sceneTakes.map((t) => t.sceneId === scene.id ? { ...t, isFinalized: false } : t);
        updated.push(newRevTake);
        setSceneTakes(updated);
        localStorage.setItem(('openscript_scene_takes_' + documentId), JSON.stringify(updated));
      }
    }

    setIsSceneTakesModalOpen(true);
  };

  const handleProposeSceneTake = (sceneId: number, title: string, content: string) => {
    const nextTakeNumber = sceneTakes.filter((t) => t.sceneId === sceneId).length + 1;
    const newTake: SceneTake = {
      id: `take-${Date.now()}`,
      sceneId,
      takeNumber: nextTakeNumber,
      title,
      fountainText: content,
      authorName: currentUser.displayName,
      authorRole: currentUserRole,
      createdAt: new Date().toISOString(),
      isFinalized: false,
    };
    const updatedTakes = [...sceneTakes, newTake];
    setSceneTakes(updatedTakes);
    localStorage.setItem(('openscript_scene_takes_' + documentId), JSON.stringify(updatedTakes));
  };

  const handleFinalizeSceneTake = (take: SceneTake) => {
    if (!canFinalizeSceneTake(currentUserRole)) {
      alert('Only the Project Owner has authority to finalize winning takes.');
      return;
    }

    const updatedTakes = sceneTakes.map((t) => {
      if (t.sceneId === take.sceneId) {
        return { ...t, isFinalized: t.id === take.id };
      }
      return t;
    });
    setSceneTakes(updatedTakes);
    localStorage.setItem(('openscript_scene_takes_' + documentId), JSON.stringify(updatedTakes));

    // Update active scene in script with winning take's content
    const targetSceneIndex = scenes.findIndex((s) => s.id === take.sceneId);
    if (targetSceneIndex !== -1) {
      const updatedScenes = [...scenes];
      const htmlPiece = fountainToHtml(take.fountainText);
      updatedScenes[targetSceneIndex] = {
        ...updatedScenes[targetSceneIndex],
        fountainText: take.fountainText,
        sceneHtml: htmlPiece,
      };
      const newHtml = updatedScenes.map((s) => s.sceneHtml || fountainToHtml(s.fountainText)).join('');
      const newFountain = updatedScenes.map((s) => s.fountainText).join('\n\n');
      setScriptHtml(newHtml);
      setFountainText(newFountain);
      if (editorInstance) {
        editorInstance.commands.setContent(newHtml);
      }
      setIsSaved(false);
    }
  };


  // Screenplay Project Importer State (Final Draft, Scrivener, Highland, Text)
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCloudStorageModalOpen, setIsCloudStorageModalOpen] = useState(false);
  const [maintenanceBanner, setMaintenanceBanner] = useState<{
    enabled: boolean;
    message: string;
    severity: 'info' | 'warning' | 'critical';
  } | null>(null);
  const [comingSoonMode, setComingSoonMode] = useState(false);
  const [showEarlyAccessAuth, setShowEarlyAccessAuth] = useState(false);
  const [systemFlags, setSystemFlags] = useState({
    enable_production_reports: DEFAULT_SYSTEM_SETTINGS.enable_production_reports,
    enable_fountain_source_view: DEFAULT_SYSTEM_SETTINGS.enable_fountain_source_view,
    enable_cloud_storage_modal: DEFAULT_SYSTEM_SETTINGS.enable_cloud_storage_modal,
    enable_production_revisions: DEFAULT_SYSTEM_SETTINGS.enable_production_revisions,
    enable_beat_board: DEFAULT_SYSTEM_SETTINGS.enable_beat_board,
    enable_writers_room: DEFAULT_SYSTEM_SETTINGS.enable_writers_room,
    enable_realtime_collab: DEFAULT_SYSTEM_SETTINGS.enable_realtime_collab,
    enable_mcp_pat: DEFAULT_SYSTEM_SETTINGS.enable_mcp_pat,
    watermark_free_pdf: DEFAULT_SYSTEM_SETTINGS.watermark_free_pdf,
    enable_tier_gates: DEFAULT_SYSTEM_SETTINGS.enable_tier_gates,
  });
  const [clientVersionStatus, setClientVersionStatus] = useState<ClientVersionStatus>('current');
  const [serverAppVersion, setServerAppVersion] = useState<string | null>(null);
  const [publicRuntimeConfig, setPublicRuntimeConfig] = useState({
    allowPublicSignups: DEFAULT_SYSTEM_SETTINGS.allow_public_signups,
    enableGoogleOauth: DEFAULT_SYSTEM_SETTINGS.enable_google_oauth,
    enableAiCopilot: DEFAULT_SYSTEM_SETTINGS.enable_ai_copilot,
  });

  useEffect(() => {
    let cancelled = false;
    const loadRuntimeFlags = () => {
      fetch('/api/v1/system/public-config')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          if (data.maintenanceBanner) {
            setMaintenanceBanner(data.maintenanceBanner);
          }
          setComingSoonMode(Boolean(data.comingSoonMode));
          setPublicRuntimeConfig({
            allowPublicSignups:
              typeof data.allowPublicSignups === 'boolean'
                ? data.allowPublicSignups
                : DEFAULT_SYSTEM_SETTINGS.allow_public_signups,
            enableGoogleOauth:
              typeof data.enableGoogleOauth === 'boolean'
                ? data.enableGoogleOauth
                : DEFAULT_SYSTEM_SETTINGS.enable_google_oauth,
            enableAiCopilot:
              typeof data.enableAiCopilot === 'boolean'
                ? data.enableAiCopilot
                : DEFAULT_SYSTEM_SETTINGS.enable_ai_copilot,
          });
          if (data.appVersion || data.minSupportedClientVersion) {
            if (data.appVersion) setServerAppVersion(String(data.appVersion));
            setClientVersionStatus(
              evaluateClientVersionStatus(
                CLIENT_APP_VERSION,
                data.appVersion,
                data.minSupportedClientVersion
              )
            );
          }
        })
        .catch(() => {});

      fetch('/api/v1/system/flags')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data?.flags) return;
          setSystemFlags((prev) => ({
            ...prev,
            ...data.flags,
          }));
        })
        .catch(() => {});
    };

    loadRuntimeFlags();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        loadRuntimeFlags();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isAdminRoute]);

  useEffect(() => {
    if (
      (activeMode === 'beats' && !systemFlags.enable_beat_board) ||
      (activeMode === 'writers-room' && !systemFlags.enable_writers_room) ||
      (activeMode === 'reports' && !systemFlags.enable_production_reports) ||
      (activeMode === 'fountain' && !systemFlags.enable_fountain_source_view)
    ) {
      setActiveMode('screenplay');
    }
  }, [activeMode, systemFlags]);

  useEffect(() => {
    if (!systemFlags.enable_cloud_storage_modal && isCloudStorageModalOpen) {
      setIsCloudStorageModalOpen(false);
    }
  }, [systemFlags.enable_cloud_storage_modal, isCloudStorageModalOpen]);

  useEffect(() => {
    if (!systemFlags.enable_realtime_collab && isShareModalOpen) {
      setIsShareModalOpen(false);
    }
  }, [systemFlags.enable_realtime_collab, isShareModalOpen]);

  const navigateToAdmin = () => {
    try {
      window.history.pushState(null, '', '/admin');
    } catch {}
    setIsAdminRoute(true);
  };

  const exitAdminRoute = () => {
    setAdminSetupToken(null);
    try {
      const target = documentId ? `/?doc=${encodeURIComponent(documentId)}` : '/';
      window.history.pushState(null, '', target);
    } catch {}
    setIsAdminRoute(false);
  };
  const [droppedImportFile, setDroppedImportFile] = useState<File | null>(null);
  const [droppedFolderEntry, setDroppedFolderEntry] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [documentTotalPages, setDocumentTotalPages] = useState<number>(1);
  // Act Selection & Organization State
  const [selectedActId, setSelectedActId] = useState<string | null>(null);
  const [sceneFolders, setSceneFolders] = useState<SceneFolder[]>(() => {
    const saved = localStorage.getItem(('openscript_scene_folders_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Purge legacy hardcoded default acts (Act I — Setup, Act II — Confrontation, Act III — Resolution)
        if (
          Array.isArray(parsed) &&
          parsed.length === 3 &&
          parsed.some((p: any) => p.id === 'act-1' && p.name && p.name.includes('Act I')) &&
          parsed.some((p: any) => p.id === 'act-2' && p.name && p.name.includes('Act II')) &&
          parsed.some((p: any) => p.id === 'act-3' && p.name && p.name.includes('Act III'))
        ) {
          localStorage.removeItem(('openscript_scene_folders_' + documentId));
          localStorage.removeItem(('openscript_scene_folder_map_' + documentId));
          return [];
        }
        return parsed;
      } catch {}
    }
    return [];
  });
  const [sceneFolderMap, setSceneFolderMap] = useState<Record<number, string>>(() => {
    const savedFolders = localStorage.getItem(('openscript_scene_folders_' + documentId));
    if (!savedFolders) return {};
    const saved = localStorage.getItem(('openscript_scene_folder_map_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed['1'] === 'act-1' && parsed['2'] === 'act-2' && Object.keys(parsed).length <= 2) {
          localStorage.removeItem(('openscript_scene_folder_map_' + documentId));
          return {};
        }
        return parsed;
      } catch {}
    }
    return {};
  });

  const sceneFoldersRef = useRef<SceneFolder[]>(sceneFolders);
  useEffect(() => {
    sceneFoldersRef.current = sceneFolders;
  }, [sceneFolders]);

  const sceneFolderMapRef = useRef<Record<number, string>>(sceneFolderMap);
  useEffect(() => {
    sceneFolderMapRef.current = sceneFolderMap;
  }, [sceneFolderMap]);

  const handleUpdateSceneFolders = (newFolders: SceneFolder[]) => {
    setSceneFolders(newFolders);
    sceneFoldersRef.current = newFolders;
    try {
      localStorage.setItem(('openscript_scene_folders_' + documentId), JSON.stringify(newFolders));
    } catch {}
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const handleUpdateSceneFolderMap = (newMap: Record<number, string>) => {
    setSceneFolderMap(newMap);
    sceneFolderMapRef.current = newMap;
    try {
      localStorage.setItem(('openscript_scene_folder_map_' + documentId), JSON.stringify(newMap));
    } catch {}
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const [beatSummaries, setBeatSummaries] = useState<Record<string, string>>(() => {
    const saved = localStorage.getItem('openscript_beat_summaries_' + documentId);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {}
    }
    return {};
  });
  const beatSummariesRef = useRef<Record<string, string>>(beatSummaries);
  useEffect(() => {
    beatSummariesRef.current = beatSummaries;
  }, [beatSummaries]);

  const handleUpdateBeatSummary = (sceneKey: string, summary: string) => {
    setBeatSummaries((prev) => {
      const next = updateBeatSummaryMap(prev, sceneKey, summary);
      beatSummariesRef.current = next;
      try {
        localStorage.setItem('openscript_beat_summaries_' + documentId, JSON.stringify(next));
      } catch {}
      return next;
    });
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const [beatGraphPositions, setBeatGraphPositions] = useState<Record<string, BeatGraphPosition>>(() => {
    const saved = localStorage.getItem('openscript_beat_graph_pos_' + documentId);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {}
    }
    return {};
  });
  const beatGraphPositionsRef = useRef<Record<string, BeatGraphPosition>>(beatGraphPositions);
  useEffect(() => {
    beatGraphPositionsRef.current = beatGraphPositions;
  }, [beatGraphPositions]);

  const handleUpdateBeatGraphPositions = (nextPositions: Record<string, BeatGraphPosition>) => {
    setBeatGraphPositions(nextPositions);
    beatGraphPositionsRef.current = nextPositions;
    try {
      localStorage.setItem('openscript_beat_graph_pos_' + documentId, JSON.stringify(nextPositions));
    } catch {}
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const [beatGraphEdges, setBeatGraphEdges] = useState<BeatGraphEdge[]>(() => {
    const saved = localStorage.getItem('openscript_beat_graph_edges_' + documentId);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      } catch {}
    }
    return [];
  });
  const beatGraphEdgesRef = useRef<BeatGraphEdge[]>(beatGraphEdges);
  useEffect(() => {
    beatGraphEdgesRef.current = beatGraphEdges;
  }, [beatGraphEdges]);

  const handleUpdateBeatGraphEdges = (nextEdges: BeatGraphEdge[]) => {
    setBeatGraphEdges(nextEdges);
    beatGraphEdgesRef.current = nextEdges;
    try {
      localStorage.setItem('openscript_beat_graph_edges_' + documentId, JSON.stringify(nextEdges));
    } catch {}
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const [writersRoom, setWritersRoom] = useState<WritersRoomData>(() => {
    const saved = localStorage.getItem('openscript_writers_room_' + documentId);
    if (saved) {
      try {
        return normalizeWritersRoomData(JSON.parse(saved));
      } catch {}
    }
    return createDefaultWritersRoomData();
  });
  const writersRoomRef = useRef<WritersRoomData>(writersRoom);
  useEffect(() => {
    writersRoomRef.current = writersRoom;
  }, [writersRoom]);

  const [isImportedProject, setIsImportedProject] = useState<boolean>(() => {
    try {
      const activeProj = getProject(documentId);
      return Boolean(activeProj?.metadata?.isImported);
    } catch {
      return false;
    }
  });
  const isImportedProjectRef = useRef<boolean>(isImportedProject);
  useEffect(() => {
    isImportedProjectRef.current = isImportedProject;
  }, [isImportedProject]);

  const handleUpdateWritersRoom = (next: WritersRoomData) => {
    setWritersRoom(next);
    writersRoomRef.current = next;
    try {
      localStorage.setItem('openscript_writers_room_' + documentId, JSON.stringify(next));
    } catch {}
    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const buildCanonicalMetadata = (includeCreatedAt = false, overrideMeta?: TitlePageMetadata) => {
    const activeMeta = overrideMeta || titleMetadata;
    const cleanAuthor = normalizeAuthorName(activeMeta.author);
    return {
      title: activeMeta.title,
      credit: activeMeta.credit,
      authors: cleanAuthor ? [cleanAuthor] : [],
      ...(activeMeta.contact ? { contactInfo: activeMeta.contact } : {}),
      draftLabel: activeMeta.draftLabel,
      draftColor: normalizeRevisionColor(activeRevisionColorRef.current),
      isLocked: isScriptLocked,
      isImported: isImportedProjectRef.current,
      beatSummaries: beatSummariesRef.current,
      beatGraphPositions: beatGraphPositionsRef.current,
      beatGraphEdges: beatGraphEdgesRef.current,
      writersRoom: writersRoomRef.current,
      sceneFolders: sceneFoldersRef.current,
      sceneFolderMap: sceneFolderMapRef.current,
      ...(includeCreatedAt ? { createdAt: new Date().toISOString() } : {}),
      updatedAt: new Date().toISOString(),
    };
  };

  const saveCurrentProject = (explicitTargetId?: string) => {
    const activeId = explicitTargetId || documentIdRef.current || documentId;
    if (!activeId || activeId === '00000000-0000-0000-0000-000000000000') return;
    try {
      const existing = getProject(activeId);
      // Do not write DB-synced projects back into localStorage when authenticated
      if (authToken && (!existing || existing.syncedToServer)) {
        return;
      }
      const cleanFountain = stripConflictMarkers(fountainTextRef.current || fountainText);
      const resolvedHtml = scriptHtml || fountainToHtml(cleanFountain);
      saveProject({
        id: activeId,
        title: titleMetadata.title || 'Untitled Screenplay',
        author: titleMetadata.author || 'Screenwriter',
        credit: titleMetadata.credit || 'written by',
        draftLabel: titleMetadata.draftLabel || 'First Draft',
        draftColor: normalizeRevisionColor(activeRevisionColorRef.current),
        scriptHtml: resolvedHtml,
        fountainText: cleanFountain,
        sceneCount: scenes.length,
        wordCount: metrics.words,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isLocked: isScriptLocked,
        sceneTakes: existing?.sceneTakes || sceneTakes,
        notes: existing?.notes || notes,
        metadata: {
          ...(existing?.metadata || {}),
          isImported: isImportedProjectRef.current,
          beatSummaries: beatSummariesRef.current,
          beatGraphPositions: beatGraphPositionsRef.current,
          beatGraphEdges: beatGraphEdgesRef.current,
          writersRoom: writersRoomRef.current,
          sceneFolders: sceneFoldersRef.current,
          sceneFolderMap: sceneFolderMapRef.current,
        },
      });
    } catch (e) {
      console.warn('saveCurrentProject error:', e);
    }
  };

  const patchDocumentWithRetry = async (
    targetDocId: string,
    revision: number,
    docPayload: any,
    title: string
  ): Promise<Response> => {
    const sendPatch = () =>
      fetch(`/api/v1/documents/${targetDocId}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          revisionNumber: revision,
          content: docPayload,
          title,
        }),
      });

    const res = await sendPatch();
    if (res.status === 404 && (authToken || localStorage.getItem('openscript_auth_token'))) {
      // Self-heal missing parent project row (e.g. local draft / import / offline creation)
      const healAuthor = normalizeAuthorName(titleMetadata.author) || currentUser.displayName || '';
      await fetch('/api/v1/projects', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: targetDocId,
          name: title || 'Untitled Screenplay',
          ...(healAuthor ? { description: healAuthor } : {}),
        }),
      }).catch(() => null);
      return sendPatch();
    }
    return res;
  };

  const flushDocumentToServer = async (targetDocId: string, overrideMeta?: TitlePageMetadata) => {
    if (!targetDocId) return;
    try {
      const cleanFountain = stripConflictMarkers(fountainTextRef.current || fountainText);
      const blocks = parseFountain(cleanFountain);
      const curRev = revisionNumberRef.current;
      const docPayload = {
        schemaVersion: 2,
        id: targetDocId,
        projectId: targetDocId || getActiveProjectId(),
        revisionNumber: curRev,
        metadata: {
          ...buildCanonicalMetadata(true, overrideMeta),
        },
        content: blocks,
      };

      const res = await patchDocumentWithRetry(
        targetDocId,
        curRev,
        docPayload,
        overrideMeta?.title || titleMetadata.title
      );
      if (res.ok) {
        try {
          const data = await res.json();
          const newRev = typeof data?.newRevisionNumber === 'number' ? data.newRevisionNumber : curRev + 1;
          setRevisionNumber(newRev);
          revisionNumberRef.current = newRev;
          localStorage.setItem(`openscript_rev_${targetDocId}`, String(newRev));
        } catch {}
        lastSavedFountainRef.current = cleanFountain;
        isDirtyRef.current = false;
        setIsSaved(true);
        setSyncStatus('synced');
      }
    } catch {}
  };

  const handleOpenProject = async (projectId: string, projectData?: ScreenplayProject) => {
    const requestId = ++openProjectRequestRef.current;
    const outgoingDocId = documentIdRef.current || documentId;
    saveCurrentProject(outgoingDocId);
    if (isDirtyRef.current && outgoingDocId) {
      flushDocumentToServer(outgoingDocId);
    }
    let proj: ScreenplayProject | null = projectData ? { ...projectData } : getProject(projectId);
    if (!proj) {
      if (!authToken && !localStorage.getItem('openscript_auth_token')) return;
      proj = {
        id: projectId,
        title: 'Screenplay Project',
        author: 'Screenwriter',
        credit: 'written by',
        draftLabel: 'First Draft',
        draftColor: 'white',
        scriptHtml: '',
        fountainText: '',
        sceneCount: 1,
        wordCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        syncedToServer: true,
      };
    }

    let currentHtml = proj.scriptHtml;
    let currentFountain = proj.fountainText;
    let serverRevision: number | null = null;

    // If local project record has empty content (e.g. pulled from server list), fetch document from server
    // BEFORE switching documentId so React never renders an intermediate frame with old titleMetadata under new documentId
    if (!currentHtml && !currentFountain) {
      try {
        const res = await fetch(`/api/v1/documents/${proj.id}`, { headers: authHeaders() });
        if (res.ok) {
          const docPayload = await res.json();
          const serverDoc = docPayload?.document;
          if (requestId !== openProjectRequestRef.current) return;
          const activeToken = authToken || localStorage.getItem('openscript_auth_token') || '';
          const verifiedDocRole = parseProjectRole(docPayload?.currentUserRole);
          if (verifiedDocRole && activeToken) {
            setVerifiedProjectRole({ documentId: proj.id, token: activeToken, role: verifiedDocRole });
            setCurrentUserRole(verifiedDocRole);
            localStorage.setItem('openscript_user_role', verifiedDocRole);
          }
          if (Number.isSafeInteger(serverDoc?.revisionNumber) && serverDoc.revisionNumber > 0) {
            serverRevision = serverDoc.revisionNumber;
          }
          if (serverDoc?.contentJson) {
            currentFountain = stripConflictMarkers(serializeFountain(serverDoc.contentJson));
            currentHtml = fountainToHtml(currentFountain);
            proj.scriptHtml = currentHtml;
            proj.fountainText = currentFountain;
            const serverMeta = serverDoc.contentJson?.metadata;
            proj.title = resolveCanonicalTitle(serverMeta?.title || serverDoc.title, proj.title);
            const rawServerAuthor = Array.isArray(serverMeta?.authors)
              ? serverMeta.authors.map((a: unknown) => normalizeAuthorName(typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
              : normalizeAuthorName(serverMeta?.author);
            proj.author = rawServerAuthor || normalizeAuthorName(proj.author) || 'Screenwriter';
            if (serverMeta?.draftColor) {
              proj.draftColor = normalizeRevisionColor(serverMeta.draftColor);
            }
            if (serverMeta?.draftLabel) {
              proj.draftLabel = serverMeta.draftLabel;
            }
            if (!authToken && !proj.syncedToServer) {
              saveProject(proj);
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching server doc for project:', err);
      }
    }

    const resolvedHtml = currentHtml || INITIAL_SCRIPT_HTML;
    const resolvedFountain = currentFountain || '';

    if (requestId !== openProjectRequestRef.current) return;

    const isSwitchingDocument = proj.id !== documentId;
    if (isSwitchingDocument) {
      // Clear the outgoing collaboration refs before the new document id is committed.
      // The documentId effect cleanup owns destruction of the outgoing provider and Y.Doc.
      collabProviderRef.current = null;
      ydocRef.current = null;
      setCollabProvider(null);
      setYdoc(null);
    } else if (authToken && (!ydocRef.current || !collabProviderRef.current)) {
      // Force the collaboration effect to re-initialize if the same document is reopened while disconnected.
      setCollabSessionKey((k) => k + 1);
    }
    setActiveProjectId(projectId);
    documentIdRef.current = proj.id;
    setDocumentId(proj.id);
    localStorage.setItem('openscript_doc_id', proj.id);

    // Update URL query parameter without page reload so refreshing maintains the active project
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('doc', proj.id);
      window.history.pushState({}, '', url.toString());
    } catch {}

    // Immediately persist scoped cache for this project
    const safeProjTitle = proj.title || 'Untitled Screenplay';
    const safeProjAuthor = normalizeAuthorName(proj.author) || 'Screenwriter';
    try {
      localStorage.setItem('openscript_draft_html_' + proj.id, resolvedHtml);
      localStorage.setItem('openscript_draft_fountain_' + proj.id, resolvedFountain);
      localStorage.setItem(('openscript_title_metadata_' + proj.id), JSON.stringify({
        title: safeProjTitle,
        author: safeProjAuthor,
        credit: proj.credit || 'written by',
        draftLabel: proj.draftLabel || 'First Draft',
        draftDate: new Date(proj.updatedAt || Date.now()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
        showTitlePage: true,
        contact: proj.contact || '',
        basedOn: '',
        showWatermark: false,
        watermarkText: '',
      }));
    } catch {}

    setScriptHtml(resolvedHtml);
    setFountainText(resolvedFountain);
    fountainTextRef.current = resolvedFountain;
    lastSavedFountainRef.current = resolvedFountain;
    isDirtyRef.current = false;
    try {
      localStorage.setItem(`openscript_loaded_doc_${proj.id}`, 'true');
    } catch {}

    const savedRev = resolveProjectRevision(
      serverRevision,
      localStorage.getItem(`openscript_rev_${proj.id}`)
    );
    setRevisionNumber(savedRev);
    revisionNumberRef.current = savedRev;
    localStorage.setItem(`openscript_rev_${proj.id}`, String(savedRev));
    setConflictModalOpen(false);
    // Do not call editorInstance.commands.setContent on the outgoing document's editor before documentId remounts ScreenplayEditor
    setEditorInstance(null);

    setTitleMetadata({
      title: safeProjTitle,
      author: safeProjAuthor,
      credit: proj.credit || 'written by',
      draftLabel: proj.draftLabel || 'First Draft',
      draftDate: new Date(proj.updatedAt || Date.now()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      showTitlePage: true,
      contact: proj.contact || '',
      basedOn: '',
      showWatermark: false,
      watermarkText: '',
    });
    const nextDraftColor = normalizeRevisionColor(proj.draftColor);
    setActiveRevisionColor(nextDraftColor);
    activeRevisionColorRef.current = nextDraftColor;
    if (proj.isLocked !== undefined) {
      setIsScriptLocked(proj.isLocked);
    }

    try {
      const localTakes = localStorage.getItem('openscript_scene_takes_' + proj.id);
      setSceneTakes(localTakes ? JSON.parse(localTakes) : (proj.sceneTakes || []));
    } catch {
      setSceneTakes(proj.sceneTakes || []);
    }

    try {
      const localNotes = localStorage.getItem('openscript_script_notes_' + proj.id);
      setNotes(localNotes ? JSON.parse(localNotes) : (proj.notes || []));
    } catch {
      setNotes(proj.notes || []);
    }

    try {
      const localFolders = localStorage.getItem('openscript_scene_folders_' + proj.id);
      const resolvedFolders = localFolders ? JSON.parse(localFolders) : (proj.metadata?.sceneFolders || []);
      const safeFolders = Array.isArray(resolvedFolders) ? resolvedFolders : [];
      setSceneFolders(safeFolders);
      sceneFoldersRef.current = safeFolders;
    } catch {
      const fallbackFolders = Array.isArray(proj.metadata?.sceneFolders) ? proj.metadata.sceneFolders : [];
      setSceneFolders(fallbackFolders);
      sceneFoldersRef.current = fallbackFolders;
    }

    try {
      const localFolderMap = localStorage.getItem('openscript_scene_folder_map_' + proj.id);
      const resolvedFolderMap = localFolderMap ? JSON.parse(localFolderMap) : (proj.metadata?.sceneFolderMap || {});
      const safeFolderMap = resolvedFolderMap && typeof resolvedFolderMap === 'object' ? resolvedFolderMap : {};
      setSceneFolderMap(safeFolderMap);
      sceneFolderMapRef.current = safeFolderMap;
    } catch {
      const fallbackMap =
        proj.metadata?.sceneFolderMap && typeof proj.metadata.sceneFolderMap === 'object'
          ? proj.metadata.sceneFolderMap
          : {};
      setSceneFolderMap(fallbackMap);
      sceneFolderMapRef.current = fallbackMap;
    }

    try {
      const localSummaries = localStorage.getItem('openscript_beat_summaries_' + proj.id);
      const resolvedSummaries = localSummaries
        ? JSON.parse(localSummaries)
        : (proj.metadata?.beatSummaries || {});
      const safeSummaries = resolvedSummaries && typeof resolvedSummaries === 'object' ? resolvedSummaries : {};
      setBeatSummaries(safeSummaries);
      beatSummariesRef.current = safeSummaries;
    } catch {
      setBeatSummaries({});
      beatSummariesRef.current = {};
    }

    try {
      const localGraphPos = localStorage.getItem('openscript_beat_graph_pos_' + proj.id);
      const resolvedGraphPos = localGraphPos ? JSON.parse(localGraphPos) : (proj.metadata?.beatGraphPositions || {});
      const safeGraphPos = resolvedGraphPos && typeof resolvedGraphPos === 'object' ? resolvedGraphPos : {};
      setBeatGraphPositions(safeGraphPos);
      beatGraphPositionsRef.current = safeGraphPos;
    } catch {
      setBeatGraphPositions({});
      beatGraphPositionsRef.current = {};
    }

    try {
      const localGraphEdges = localStorage.getItem('openscript_beat_graph_edges_' + proj.id);
      const resolvedGraphEdges = localGraphEdges ? JSON.parse(localGraphEdges) : (proj.metadata?.beatGraphEdges || []);
      const safeGraphEdges = Array.isArray(resolvedGraphEdges) ? resolvedGraphEdges : [];
      setBeatGraphEdges(safeGraphEdges);
      beatGraphEdgesRef.current = safeGraphEdges;
    } catch {
      setBeatGraphEdges([]);
      beatGraphEdgesRef.current = [];
    }

    try {
      const localRoom = localStorage.getItem('openscript_writers_room_' + proj.id);
      const resolvedRoom = normalizeWritersRoomData(
        localRoom ? JSON.parse(localRoom) : proj.metadata?.writersRoom
      );
      setWritersRoom(resolvedRoom);
      writersRoomRef.current = resolvedRoom;
    } catch {
      const fallbackRoom = createDefaultWritersRoomData();
      setWritersRoom(fallbackRoom);
      writersRoomRef.current = fallbackRoom;
    }
    const projIsImported = Boolean(proj.metadata?.isImported);
    setIsImportedProject(projIsImported);
    isImportedProjectRef.current = projIsImported;

    try {
      const savedCollabs = localStorage.getItem('openscript_collaborators_' + proj.id);
      if (savedCollabs) {
        setCollaborators(JSON.parse(savedCollabs));
      } else {
        setCollaborators([
          {
            userId: currentUser.id || 'owner',
            email: currentUser.email || 'author@studio.local',
            displayName: currentUser.displayName || 'Screenwriter',
            color: currentUser.color || '#f59e0b',
            role: 'owner',
            lastSeenAt: new Date().toISOString(),
            status: 'active',
          },
        ]);
      }
    } catch {
      setCollaborators([]);
    }

    setIsSaved(true);
    setSyncStatus(authToken ? 'synced' : 'local-only');
    setIsDashboardOpen(false);
    try {
      localStorage.setItem(CURRENT_VIEW_STORAGE_KEY, 'editor');
    } catch {}
  };


  const handleApplyImportedScreenplay = async (result: ImportedScreenplayResult) => {
    saveCurrentProject();
    if (isDirtyRef.current && documentId) flushDocumentToServer(documentId);

    const resolvedTitle = result.title || 'Imported Screenplay';
    const resolvedAuthor = normalizeAuthorName(result.author) || currentUser.displayName || 'Author';
    const newProj = createProject(resolvedTitle, resolvedAuthor, 'blank', 'blank');
    newProj.scriptHtml = result.scriptHtml;
    newProj.fountainText = result.fountainText;
    newProj.sceneCount = result.sceneCount;
    newProj.wordCount = result.wordCount;
    if (result.sceneTakes) newProj.sceneTakes = result.sceneTakes;
    if (result.notes) newProj.notes = result.notes;

    const importedRoom = result.fullMetadata?.writersRoom
      ? normalizeWritersRoomData(result.fullMetadata.writersRoom)
      : createDefaultWritersRoomData();
    const importedFolders: SceneFolder[] = Array.isArray(result.fullMetadata?.sceneFolders)
      ? result.fullMetadata.sceneFolders
      : [];
    const importedFolderMap: Record<number, string> =
      result.fullMetadata?.sceneFolderMap && typeof result.fullMetadata.sceneFolderMap === 'object'
        ? result.fullMetadata.sceneFolderMap
        : {};
    const importedBeatSummaries: Record<string, string> =
      result.fullMetadata?.beatSummaries && typeof result.fullMetadata.beatSummaries === 'object'
        ? result.fullMetadata.beatSummaries
        : {};
    const importedGraphPos: Record<string, BeatGraphPosition> =
      result.fullMetadata?.beatGraphPositions && typeof result.fullMetadata.beatGraphPositions === 'object'
        ? result.fullMetadata.beatGraphPositions
        : {};
    const importedGraphEdges: BeatGraphEdge[] = Array.isArray(result.fullMetadata?.beatGraphEdges)
      ? result.fullMetadata.beatGraphEdges
      : [];

    newProj.metadata = {
      ...(newProj.metadata || {}),
      isImported: true,
      writersRoom: importedRoom,
      sceneFolders: importedFolders,
      sceneFolderMap: importedFolderMap,
      beatSummaries: importedBeatSummaries,
      beatGraphPositions: importedGraphPos,
      beatGraphEdges: importedGraphEdges,
    };
    saveProject(newProj);

    const nextTitleMetadata = {
      title: resolvedTitle,
      author: resolvedAuthor,
      credit: result.fullMetadata?.credit || 'written by',
      draftLabel: result.fullMetadata?.draftLabel || 'First Draft',
      draftColor: (result.fullMetadata?.draftColor || 'white') as RevisionColor,
      draftDate: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      showTitlePage: result.hasTitlePage !== undefined ? result.hasTitlePage : (result.fullMetadata?.showTitlePage ?? true),
      contact: result.fullMetadata?.contact || '',
      basedOn: result.fullMetadata?.basedOn || '',
      showWatermark: Boolean(result.fullMetadata?.showWatermark),
      watermarkText: result.fullMetadata?.watermarkText || '',
    };

    const token = authToken || localStorage.getItem('openscript_auth_token');
    try {
      await persistImportedProjectBeforeActivation({
        isAuthenticated: Boolean(token),
        registerProject: async () => {
          if (!token) return;
          const response = await fetch('/api/v1/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              id: newProj.id,
              name: resolvedTitle,
              description: resolvedAuthor,
            }),
          });
          if (!response.ok) throw new Error(`Project registration failed (${response.status})`);
          newProj.syncedToServer = true;
          setVerifiedProjectRole({ documentId: newProj.id, token, role: 'owner' });
          setCurrentUserRole('owner');
          removeProjectFromLocalCache(newProj.id);
        },
        saveInitialDocument: async () => {
          if (!token) return;
          const now = new Date().toISOString();
          const content = {
            schemaVersion: 2,
            id: newProj.id,
            projectId: newProj.id,
            revisionNumber: 1,
            metadata: {
              title: resolvedTitle,
              credit: nextTitleMetadata.credit,
              authors: [resolvedAuthor],
              source: result.sourceApp,
              draftLabel: nextTitleMetadata.draftLabel,
              draftColor: nextTitleMetadata.draftColor,
              contactInfo: nextTitleMetadata.contact || undefined,
              isLocked: false,
              isImported: true,
              createdAt: now,
              updatedAt: now,
              writersRoom: importedRoom,
              beatSummaries: importedBeatSummaries,
              beatGraphPositions: importedGraphPos,
              beatGraphEdges: importedGraphEdges,
            },
            content: htmlToBlocks(result.scriptHtml),
          };
          const response = await fetch(`/api/v1/documents/${newProj.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ revisionNumber: 1, content, title: resolvedTitle }),
          });
          if (!response.ok) throw new Error(`Imported document save failed (${response.status})`);
        },
        activate: () => {
          if (collabProvider) {
            try { collabProvider.destroy(); } catch {}
            setCollabProvider(null);
          }
          if (ydoc) {
            try { ydoc.destroy(); } catch {}
            setYdoc(null);
          }
          setEditorInstance(null);
          setActiveProjectId(newProj.id);
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('doc', newProj.id);
            window.history.pushState({}, '', url.toString());
          } catch {}

          setRevisionNumber(1);
          revisionNumberRef.current = 1;
          setConflictModalOpen(false);
          lastSavedFountainRef.current = '';
          isDirtyRef.current = true;
          setDocumentId(newProj.id);
          setScriptHtml(result.scriptHtml);
          setFountainText(result.fountainText);
          setTitleMetadata(nextTitleMetadata);
        },
      });
    } catch (error) {
      console.warn('Imported screenplay remains local because server registration failed:', error);
      setIsSaved(true);
      setSyncStatus('local-only');
      setLocalSaveNotification('Imported screenplay saved locally. Server sync failed; reconnect and import again to collaborate.');
      return;
    }

    setWritersRoom(importedRoom);
    writersRoomRef.current = importedRoom;
    setSceneFolders(importedFolders);
    sceneFoldersRef.current = importedFolders;
    setSceneFolderMap(importedFolderMap);
    sceneFolderMapRef.current = importedFolderMap;
    setBeatSummaries(importedBeatSummaries);
    beatSummariesRef.current = importedBeatSummaries;
    setBeatGraphPositions(importedGraphPos);
    beatGraphPositionsRef.current = importedGraphPos;
    setBeatGraphEdges(importedGraphEdges);
    setIsImportedProject(true);
    isImportedProjectRef.current = true;

    if (result.sceneTakes && Array.isArray(result.sceneTakes)) {
      setSceneTakes(result.sceneTakes);
      localStorage.setItem(('openscript_scene_takes_' + newProj.id), JSON.stringify(result.sceneTakes));
    } else {
      setSceneTakes([]);
    }
    if (result.notes && Array.isArray(result.notes)) {
      setNotes(result.notes);
      localStorage.setItem(('openscript_script_notes_' + newProj.id), JSON.stringify(result.notes));
    } else {
      setNotes([]);
    }
    try {
      localStorage.setItem('openscript_draft_html_' + newProj.id, result.scriptHtml);
      localStorage.setItem('openscript_draft_fountain_' + newProj.id, result.fountainText);
      localStorage.setItem('openscript_title_metadata_' + newProj.id, JSON.stringify(nextTitleMetadata));
      localStorage.setItem('openscript_writers_room_' + newProj.id, JSON.stringify(importedRoom));
      localStorage.setItem('openscript_scene_folders_' + newProj.id, JSON.stringify(importedFolders));
      localStorage.setItem('openscript_scene_folder_map_' + newProj.id, JSON.stringify(importedFolderMap));
      localStorage.setItem('openscript_beat_summaries_' + newProj.id, JSON.stringify(importedBeatSummaries));
      localStorage.setItem('openscript_beat_graph_pos_' + newProj.id, JSON.stringify(importedGraphPos));
      localStorage.setItem('openscript_beat_graph_edges_' + newProj.id, JSON.stringify(importedGraphEdges));
      localStorage.setItem(`openscript_rev_${newProj.id}`, '1');
      localStorage.setItem(`openscript_loaded_doc_${newProj.id}`, 'true');
    } catch {}

    setIsSaved(false);
    setSyncStatus(token ? 'saving' : 'local-only');
    setIsDashboardOpen(false);
  };

  const [localUserRole, setCurrentUserRole] = useState<CollaboratorRole>(() => {
    return (localStorage.getItem('openscript_user_role') as CollaboratorRole) || 'owner';
  });
  const [verifiedProjectRole, setVerifiedProjectRole] = useState<VerifiedProjectRole | null>(null);
  const localProjectRecord = documentId ? getProject(documentId) : null;
  const isLocalUnsyncedProject = Boolean(localProjectRecord && localProjectRecord.syncedToServer === false);
  const currentUserRole = authToken && documentId && !isLocalUnsyncedProject
    ? resolveProjectRole(verifiedProjectRole, documentId, authToken)
    : localUserRole;

  const [collaborators, setCollaborators] = useState<CollaboratorProfile[]>(() => {
    const saved = localStorage.getItem(('openscript_collaborators_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const seen = new Set<string>();
          const deduped: CollaboratorProfile[] = [];
          for (const c of parsed) {
            const k = (c.email?.trim().toLowerCase() || c.userId || '').trim();
            if (k && !seen.has(k)) {
              seen.add(k);
              deduped.push(c);
            }
          }
          return deduped;
        }
      } catch {}
    }
    const savedUserRaw = localStorage.getItem('openscript_current_user');
    let uName = 'Screenwriter';
    let uEmail = '';
    let uId = 'default-owner';
    let uColor = '#f59e0b';
    if (savedUserRaw) {
      try {
        const u = JSON.parse(savedUserRaw);
        if (u.displayName) uName = u.displayName;
        if (u.email) uEmail = u.email;
        if (u.id) uId = u.id;
        if (u.color) uColor = u.color;
      } catch {}
    }
    return [
      {
        userId: uId,
        email: uEmail,
        displayName: uName,
        color: uColor,
        role: 'owner',
        lastSeenAt: new Date().toISOString(),
      },
    ];
  });

  const [notes, setNotes] = useState<ScriptNote[]>(() => {
    const saved = localStorage.getItem(('openscript_script_notes_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((n: any) => n.authorName === 'Navateja' || n.content?.includes("Maya's line") || n.content?.includes('rain FX'))) {
          localStorage.removeItem(('openscript_script_notes_' + documentId));
        } else if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch {}
    }
    return [];
  });

  const [livePeers, setLivePeers] = useState<LivePresence[]>([]);
  const [ydoc, setYdoc] = useState<Y.Doc | null>(null);
  const [collabProvider, setCollabProvider] = useState<HocuspocusProvider | null>(null);
  const [collabSessionKey, setCollabSessionKey] = useState(0);
  const ydocRef = useRef<Y.Doc | null>(ydoc);
  ydocRef.current = ydoc;
  const collabProviderRef = useRef<HocuspocusProvider | null>(collabProvider);
  collabProviderRef.current = collabProvider;
  const [awarenessPeers, setAwarenessPeers] = useState<LiveAwarenessPeer[]>([]);
  const [collabMode, setCollabMode] = useState<'revisions' | 'live'>('revisions');
  const [collabModeVersion, setCollabModeVersion] = useState<number>(1);
  const [isSceneRevisionsDrawerOpen, setIsSceneRevisionsDrawerOpen] = useState<boolean>(false);
  const [isWorkingCopyReviewOpen, setIsWorkingCopyReviewOpen] = useState(false);
  const [selectedRevisionSceneId, setSelectedRevisionSceneId] = useState<string | null>(null);

  const handleOpenRevisionsDrawer = (sceneIdArg?: string | null) => {
    if (sceneIdArg) {
      setSelectedRevisionSceneId(sceneIdArg);
    } else if (editorInstance && !editorInstance.isDestroyed) {
      const currentSceneId = findSceneIdAtPos(
        editorInstance.state.doc,
        editorInstance.state.selection.from
      );
      const allScenes = listScenesFromDoc(editorInstance.state.doc);
      setSelectedRevisionSceneId(currentSceneId || allScenes[0]?.sceneId || null);
    }
    setIsSceneRevisionsDrawerOpen(true);
  };

  useEffect(() => {
    if (!documentId || !authToken) return;
    let cancelled = false;
    fetch(`/api/v1/documents/${documentId}/collab-mode`, { headers: authHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || cancelled) return;
        if (data.mode === 'live' || data.mode === 'revisions') setCollabMode(data.mode);
        if (typeof data.modeVersion === 'number') setCollabModeVersion(data.modeVersion);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [documentId, authToken]);

  const handleChangeCollabMode = async (nextMode: 'revisions' | 'live') => {
    if (!documentId || currentUserRole !== 'owner') return;
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/collab-mode`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mode: nextMode, expectedModeVersion: collabModeVersion }),
      });
      if (res.ok) {
        const data = await res.json();
        setCollabMode(data.mode);
        setCollabModeVersion(data.modeVersion);
      }
    } catch {}
  };

  const currentUserRoleRef = useRef(currentUserRole);
  currentUserRoleRef.current = currentUserRole;
  const collaboratorsRef = useRef(collaborators);
  collaboratorsRef.current = collaborators;

  // Initialize Word-Grade Real-Time Yjs CRDT Collaboration via Hocuspocus WebSocket
  useEffect(() => {
    if (!documentId || !authToken || !systemFlags.enable_realtime_collab || currentUserRole !== 'owner') return;

    const doc = new Y.Doc();
    ydocRef.current = doc;
    setYdoc(doc);

    const wsUrl = resolveCollabWsUrl({
      hostname: window.location.hostname,
      host: window.location.host,
      protocol: window.location.protocol,
      envWsUrl: (import.meta as any).env?.VITE_COLLAB_WS_URL,
    });

    console.log(`[OpenScript Collab] Initializing WebSocket provider for doc ${documentId} at ${wsUrl}`);

    let hasSyncedOnce = false;
    let tornDown = false;
    let fallbackTimer: number | undefined;

    let provider: HocuspocusProvider;
    const fallbackToStandaloneIfSoloOwner = () => {
      if (tornDown || hasSyncedOnce) return;
      const hasOtherCollaborators = collaboratorsRef.current.some((c) => c.role !== 'owner');
      if (currentUserRoleRef.current === 'owner' && !hasOtherCollaborators) {
        tornDown = true;
        if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
        console.warn('[OpenScript Collab] WebSocket unavailable for solo owner; falling back to editable REST mode.');
        try { provider?.destroy(); } catch {}
        try { doc.destroy(); } catch {}
        if (collabProviderRef.current === provider) collabProviderRef.current = null;
        if (ydocRef.current === doc) ydocRef.current = null;
        setCollabProvider(null);
        setYdoc(null);
      }
    };

    provider = new HocuspocusProvider({
      url: wsUrl,
      name: documentId,
      document: doc,
      token: authToken || 'anonymous',
      onStatus(data) {
        console.log(`[OpenScript Collab] Provider status:`, data.status);
      },
      onSynced() {
        hasSyncedOnce = true;
        if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
        console.log(`[OpenScript Collab] Yjs document synced successfully.`);
      },
      onClose(data) {
        console.warn(`[OpenScript Collab] WebSocket connection closed:`, data);
        if (!hasSyncedOnce) {
          fallbackToStandaloneIfSoloOwner();
        }
      },
    });

    fallbackTimer = window.setTimeout(fallbackToStandaloneIfSoloOwner, 3500);

    collabProviderRef.current = provider;
    setCollabProvider(provider);

    const updateAwareness = () => {
      if (!provider.awareness) return;
      const states = provider.awareness.getStates();
      const peers: LiveAwarenessPeer[] = [];
      states.forEach((state: any, clientID: number) => {
        if (state.user) {
          peers.push({
            clientId: clientID,
            userId: state.user.userId || `client-${clientID}`,
            displayName: state.user.name || 'Collaborator',
            color: state.user.color || '#3b82f6',
            role: state.user.role || 'co-writer',
            isTyping: Boolean(state.user.isTyping),
            activeScene: state.user.activeSceneHeading,
          });
        }
      });
      setAwarenessPeers(peers);
    };

    if (provider.awareness) {
      provider.awareness.on('change', updateAwareness);

      // Initial local user awareness
      provider.setAwarenessField('user', {
        userId: currentUser.id && currentUser.id !== 'default-owner' 
          ? currentUser.id 
          : (currentUserRole === 'owner' ? (currentUser.id || 'owner') : (currentUser.id || 'writer')),
        name: currentUser.displayName && currentUser.displayName !== 'Screenwriter' 
          ? currentUser.displayName 
          : (currentUserRole === 'owner' ? (currentUser.displayName || 'Screenwriter') : (currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'Co-Writer'))),
        color: currentUser.color || (currentUserRole === 'owner' ? '#f59e0b' : '#ec4899'),
        role: currentUserRole,
      });
    }

    return () => {
      tornDown = true;
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      try { provider.destroy(); } catch {}
      try { doc.destroy(); } catch {}
      collabProviderRef.current = null;
      ydocRef.current = null;
      setCollabProvider(null);
      setYdoc(null);
    };
  }, [documentId, authToken, collabSessionKey, systemFlags.enable_realtime_collab, currentUserRole]);

  useEffect(() => {
    if (collabProvider?.awareness) {
      collabProvider.setAwarenessField('user', {
        userId: currentUser.id && currentUser.id !== 'default-owner' 
          ? currentUser.id 
          : (currentUserRole === 'owner' ? (currentUser.id || 'owner') : (currentUser.id || 'writer')),
        name: currentUser.displayName && currentUser.displayName !== 'Screenwriter' 
          ? currentUser.displayName 
          : (currentUserRole === 'owner' ? (currentUser.displayName || 'Screenwriter') : (currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'Co-Writer'))),
        color: currentUser.color || (currentUserRole === 'owner' ? '#f59e0b' : '#ec4899'),
        role: currentUserRole,
      });
    }
  }, [collabProvider, currentUser, currentUserRole]);

  const authHeaders = (extra: Record<string, string> = {}) => {
    const token = authToken || localStorage.getItem('openscript_auth_token');
    return {
      ...extra,
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    };
  };

  // Detect setupToken / resetToken in URL query params (from internal admin onboarding or password reset email)
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const setupTokenParam = urlParams.get('setupToken');
      const resetToken = urlParams.get('resetToken') || urlParams.get('token');
      if (setupTokenParam) {
        setAdminSetupToken(setupTokenParam);
        setIsAdminRoute(true);
        window.history.replaceState({}, document.title, '/admin/login');
        return;
      }
      if (resetToken) {
        if (isAdminPathname(window.location.pathname)) {
          setAdminSetupToken(resetToken);
          setIsAdminRoute(true);
          window.history.replaceState({}, document.title, '/admin/login');
          return;
        }
        setAuthResetToken(resetToken);
        setAuthModalMode('reset-password');
        setIsAuthModalOpen(true);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {}
  }, []);

  // 0. Auto-sync authenticated profile from backend
  useEffect(() => {
    if (!authToken) return;
    if (!shouldVerifySessionWithServer(authToken)) {
      setIsWorkspaceReconciled(true);
      return;
    }

    let isCancelled = false;
    fetch('/api/v1/auth/me', {
      headers: { 'Authorization': `Bearer ${authToken}` },
    })
      .then((r) => {
        if (isCancelled) return null;
        if (r.status === 401) {
          localStorage.removeItem('openscript_auth_token');
          setAuthToken(null);
          setIsAuthModalOpen(false);
          setSyncStatus('local-only');
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data) => {
        if (isCancelled || !data?.user) return;
        setCurrentUser((prev) => ({
          ...prev,
          id: data.user.id,
          email: data.user.email,
          displayName: data.user.displayName,
          role: data.user.role || prev.role,
          platformRole: data.user.platformRole || prev.platformRole || 'user',
          status: data.user.status || prev.status || 'active',
          acceptedTermsVersion: data.user.acceptedTermsVersion ?? null,
          acceptedTermsAt: data.user.acceptedTermsAt ?? null,
        }));
        setCurrentUserRole(data.user.role || 'owner');
        if (data.user.id) {
          localStorage.setItem('openscript_session_user_id', data.user.id);
        }
        setIsWorkspaceReconciled(true);
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [authToken]);

  const handleUpdateDisplayName = async (newName: string) => {
    if (authToken) {
      try {
        await fetch('/api/v1/auth/profile', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify({ displayName: newName }),
        });
      } catch {}
    }
    setCurrentUser((prev) => {
      const updated = { ...prev, displayName: newName };
      localStorage.setItem('openscript_current_user', JSON.stringify(updated));
      return updated;
    });
  };

  const handleLogout = async () => {
    if (authToken) {
      try {
        await fetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${authToken}` },
        });
      } catch {}
    }
    if (collabProvider) {
      try { collabProvider.destroy(); } catch {}
      setCollabProvider(null);
    }
    if (ydoc) {
      try { ydoc.destroy(); } catch {}
      setYdoc(null);
    }
    setEditorInstance(null);

    localStorage.removeItem('openscript_auth_token');
    localStorage.removeItem('openscript_current_user');
    localStorage.removeItem('openscript_user_role');
    localStorage.removeItem('openscript_session_user_id');
    localStorage.removeItem(CURRENT_VIEW_STORAGE_KEY);
    setIsDashboardOpen(false);
    clearSessionWorkspaceCache();

    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch {}

    documentIdRef.current = '';
    setDocumentId('');
    setScriptHtml('');
    setFountainText('');
    fountainTextRef.current = '';
    lastSavedFountainRef.current = '';
    isDirtyRef.current = false;
    setTitleMetadata({
      title: 'Untitled Screenplay',
      credit: 'written by',
      author: 'Screenwriter',
      basedOn: '',
      contact: '',
      draftLabel: 'First Draft',
      draftDate: '',
      showTitlePage: true,
    });
    setActiveRevisionColor('white');
    activeRevisionColorRef.current = 'white';
    setRevisionNumber(1);
    revisionNumberRef.current = 1;
    setNotes([]);
    setSceneTakes([]);
    setSceneFolders([]);
    sceneFoldersRef.current = [];
    setSceneFolderMap({});
    sceneFolderMapRef.current = {};
    setBeatSummaries({});
    beatSummariesRef.current = {};
    setBeatGraphPositions({});
    beatGraphPositionsRef.current = {};
    setBeatGraphEdges([]);
    beatGraphEdgesRef.current = [];
    const freshRoom = createDefaultWritersRoomData();
    setWritersRoom(freshRoom);
    writersRoomRef.current = freshRoom;
    setIsImportedProject(false);
    isImportedProjectRef.current = false;
    setCollaborators([]);
    setCurrentUser({
      id: 'default-owner',
      email: '',
      displayName: 'Screenwriter',
      role: 'owner',
      studio: 'OpenScript Studio',
      color: '#f59e0b',
    });
    setCurrentUserRole('owner');
    setIsWorkspaceReconciled(false);
    setIsDocumentHydrated(true);
    setAuthToken(null);
    setAuthResetToken(null);
    setIsAuthModalOpen(false);
    setIsSaved(true);
    setSyncStatus('local-only');
  };

  const handleAuthSuccess = (user: UserProfileData, token: string, isNewUser?: boolean) => {
    if (user.earlyAccessWelcome && user.id) {
      const welcomeKey = `openscript_early_access_welcomed_${user.id}`;
      try {
        if (!localStorage.getItem(welcomeKey)) {
          setEarlyAccessWelcomeName(user.displayName || 'writer');
          localStorage.setItem(welcomeKey, 'true');
        }
      } catch {}
    }
    const prevUserId = localStorage.getItem('openscript_session_user_id') || currentUser?.id;
    const isSwitchingAccount = Boolean(prevUserId && prevUserId !== 'default-owner' && user.id && prevUserId !== user.id);

    // Always clear unauthenticated workspace state on successful auth to prevent
    // stale localStorage (openscript_doc_id, openscript_title_metadata_*, etc.) from
    // leaking into the authenticated session and creating blank duplicate projects.
    if (collabProvider) {
      try { collabProvider.destroy(); } catch {}
      setCollabProvider(null);
    }
    if (ydoc) {
      try { ydoc.destroy(); } catch {}
      setYdoc(null);
    }
    setEditorInstance(null);
    clearSessionWorkspaceCache();

    // Reset unauthenticated starter/editor state before activating the authenticated session
    // so stale documentId/fountainText/titleMetadata from logout cannot be flushed to the server.
    setIsWorkspaceReconciled(false);
    setIsDocumentHydrated(false);
    documentIdRef.current = '';
    setDocumentId('');
    setFountainText('');
    fountainTextRef.current = '';
    setScriptHtml('');
    lastSavedFountainRef.current = '';
    isDirtyRef.current = false;
    setTitleMetadata({
      title: 'Untitled Screenplay',
      credit: 'written by',
      author: user.displayName || 'Screenwriter',
      basedOn: '',
      contact: '',
      draftLabel: 'First Draft',
      draftDate: '',
      showTitlePage: true,
    });
    setActiveRevisionColor('white');
    activeRevisionColorRef.current = 'white';
    setRevisionNumber(1);
    revisionNumberRef.current = 1;

    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch {}

    setCurrentUser(user);
    setAuthToken(token);
    setAuthResetToken(null);
    setAuthModalMode('login');
    setIsAuthModalOpen(false);
    setCurrentUserRole(user.role);
    localStorage.setItem('openscript_current_user', JSON.stringify(user));
    localStorage.setItem('openscript_auth_token', token);
    localStorage.setItem('openscript_user_role', user.role);
    if (user.id) {
      localStorage.setItem('openscript_session_user_id', user.id);
    }

    // Fetch and reconcile authenticated user's server projects
    let reconciledProjects: ScreenplayProject[] = [];
    const reconcileAndNavigate = async () => {
      try {
        const res = await fetch('/api/v1/projects', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const serverProjects = data?.projects || [];
          reconciledProjects = reconcileAuthenticatedProjects(user.id || '', serverProjects);
        }
      } catch (err) {
        console.warn('Failed to fetch server projects during login reconciliation:', err);
        reconciledProjects = reconcileAuthenticatedProjects(user.id || '', []);
      }

      try {
        window.dispatchEvent(
          new CustomEvent('openscript:projects-reconciled', {
            detail: { projects: reconciledProjects },
          })
        );
      } catch {}

      // Determine initial view: Dashboard by default unless explicit valid document target
      const explicitTarget = getExplicitDocumentTarget(window.location.pathname, window.location.search);
      const hasValidExplicitTarget = explicitTarget && reconciledProjects.some(p => p.id === explicitTarget);

      if (hasValidExplicitTarget && explicitTarget) {
        // Open the explicitly targeted document
        setActiveProjectId(explicitTarget);
        documentIdRef.current = explicitTarget;
        setDocumentId(explicitTarget);
        localStorage.setItem('openscript_doc_id', explicitTarget);
        openEditorView(explicitTarget, false);
      } else {
        // Default to Project Dashboard for clean post-login experience
        documentIdRef.current = '';
        setDocumentId('');
        openDashboardView();
      }

      setIsWorkspaceReconciled(true);
    };

    reconcileAndNavigate();

    if (!hasExplicitEditorTarget(window.location.pathname, window.location.search)) {
      openDashboardView();
    }

    setCollaborators([{
      userId: user.id || 'default-owner',
      email: user.email || '',
      displayName: user.displayName || 'Screenwriter',
      color: user.color || '#f59e0b',
      role: 'owner',
      lastSeenAt: new Date().toISOString(),
    }]);

    // Interactive Guide is triggered JUST ONCE when a new user registers & logs in
    const userTourKey = `openscript_tour_seen_${user.id || user.email || 'user'}`;
    const globalTourSeen = localStorage.getItem('openscript_seen_guide_tour');
    const userTourSeen = localStorage.getItem(userTourKey);

    if (isNewUser && !userTourSeen && !globalTourSeen) {
      setTimeout(() => {
        setIsTourOpen(true);
      }, 700);
    }
  };

  // 1. Initial backend sync for Notes & Collaborators (Isolated Per Project)
  useEffect(() => {
    if (!authToken || !documentId) return;
    let cancelled = false;
    fetch(`/api/v1/documents/${documentId}/notes`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((data) => {
        if (data?.notes && Array.isArray(data.notes) && data.notes.length > 0) {
          setNotes(data.notes);
        }
      })
      .catch(() => {});

    const getKey = (c: { email?: string; userId: string }) =>
      (c.email?.trim().toLowerCase() || c.userId || '').trim();

    fetch(`/api/v1/projects/${documentId}/collaborators`, { headers: authHeaders() })
      .then((r) => {
        if (!r.ok) throw new Error('Unable to verify project access');
        return r.json();
      })
      .then((data) => {
        if (cancelled) return;
        const role = parseProjectRole(data?.currentUserRole);
        if (role) {
          setVerifiedProjectRole({ documentId, token: authToken, role });
          setCurrentUserRole(role);
          localStorage.setItem('openscript_user_role', role);
        }

        const map = new Map<string, CollaboratorProfile>();

        if (data?.collaborators && Array.isArray(data.collaborators)) {
          for (const s of data.collaborators) {
            const k = getKey(s);
            if (k) {
              map.set(k, {
                userId: s.userId || s.id || crypto.randomUUID(),
                email: s.email,
                displayName: s.displayName || s.email.split('@')[0],
                color: s.color || (s.role === 'owner' ? '#f59e0b' : '#ec4899'),
                role: s.role || 'co-writer',
                status: s.status || 'active',
                lastSeenAt: s.lastSeenAt || s.createdAt || new Date().toISOString(),
              });
            }
          }
        }

        const isolated = Array.from(map.values());
        try {
          localStorage.setItem('openscript_collaborators_' + documentId, JSON.stringify(isolated));
        } catch {}
        setCollaborators(isolated);
      })
      .catch(() => {
        if (!cancelled) setCollaborators([]);
      });
    return () => { cancelled = true; };
  }, [documentId, currentUser, authToken]);

  const presencePeers: LivePresence[] = useMemo(() => {
    const currentUserId = currentUser.id || 'default-owner';
    const currentEmail = currentUser.email?.trim().toLowerCase();
    const memberMap = new Map<string, LivePresence>();

    // 1. Display invited and team members with active online and typing status
    for (const c of collaborators) {
      if (c.role === 'owner') continue;
      if (c.email && c.email.trim().toLowerCase() === currentEmail) continue;
      if (c.userId === currentUserId) continue;

      const key = (c.email?.trim().toLowerCase() || c.userId || '').trim();
      const matchingLivePeer = livePeers.find(
        (lp) =>
          lp.userId === c.userId ||
          (c.email && lp.displayName?.toLowerCase() === c.email.split('@')[0].toLowerCase()) ||
          lp.displayName?.toLowerCase() === c.displayName?.toLowerCase()
      );
      const isOnline = Boolean(matchingLivePeer);

      memberMap.set(key, {
        userId: c.userId,
        displayName: c.displayName || (c.email ? c.email.split('@')[0] : 'Collaborator'),
        color: c.color || matchingLivePeer?.color || '#ec4899',
        role: c.role,
        isTyping: Boolean(matchingLivePeer?.isTyping),
        activeSceneHeading: matchingLivePeer?.activeSceneHeading,
        activeBlockSnippet: matchingLivePeer?.activeBlockSnippet,
        lastPing: matchingLivePeer?.lastPing || 0,
        isOnline: isOnline,
      } as any);
    }

    // 2. Add active live peers discovered via backend presence heartbeat
    for (const lp of livePeers) {
      if (lp.userId === currentUserId || lp.displayName === currentUser.displayName) continue;
      const key = lp.userId;
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          ...lp,
          isOnline: true,
        } as any);
      }
    }

    return Array.from(memberMap.values());
  }, [livePeers, collaborators, currentUser]);

  const effectivePresencePeers = useMemo(() => {
    return presencePeers.map((peer) => {
      // 1. Check WebSocket awareness
      const isOnlineInAwareness = awarenessPeers.some(
        (ap) =>
          ap.userId === peer.userId ||
          (peer.displayName && ap.displayName?.toLowerCase() === peer.displayName.toLowerCase())
      );
      const isTypingInAwareness = awarenessPeers.some(
        (ap) =>
          (ap.userId === peer.userId || (peer.displayName && ap.displayName?.toLowerCase() === peer.displayName.toLowerCase())) &&
          ap.isTyping
      );

      // 2. Check HTTP presence heartbeat: must have been pinged within 5000ms
      const hasFreshHeartbeat = Boolean(peer.lastPing && Date.now() - peer.lastPing < 5000);
      const isActuallyOnline = isOnlineInAwareness || (Boolean((peer as any).isOnline) && hasFreshHeartbeat);

      return {
        ...peer,
        isOnline: isActuallyOnline,
        isTyping: Boolean(peer.isTyping || isTypingInAwareness),
      };
    });
  }, [presencePeers, awarenessPeers]);

  // Production revision state
  const [isScriptLocked, setIsScriptLocked] = useState<boolean>(() => {
    return localStorage.getItem('openscript_is_locked') === 'true';
  });
  const [isTrackingRevisions, setIsTrackingRevisions] = useState<boolean>(() => {
    return localStorage.getItem('openscript_tracking_revisions') === 'true';
  });
  const [showRevisionMarks, setShowRevisionMarks] = useState(() => readRevisionMarksVisibility(localStorage));
  const [activeRevisionColor, setActiveRevisionColor] = useState<RevisionColor>(() => {
    const projectColor = getProject(documentId)?.draftColor;
    const scopedColor = documentId ? localStorage.getItem('openscript_active_rev_color_' + documentId) : null;
    return normalizeRevisionColor(projectColor || scopedColor || localStorage.getItem('openscript_active_rev_color'));
  });
  const activeRevisionColorRef = useRef<RevisionColor>(activeRevisionColor);
  activeRevisionColorRef.current = activeRevisionColor;

  // Concurrency & Autosave state
  const [revisionNumber, setRevisionNumber] = useState<number>(() => {
    const curDocId = localStorage.getItem('openscript_doc_id') || '';
    return Number(localStorage.getItem(`openscript_rev_${curDocId}`)) || Number(localStorage.getItem('openscript_revision_number')) || 1;
  });
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [serverRevision, setServerRevision] = useState<number | undefined>(undefined);
  const [serverContent, setServerContent] = useState<string>('');
  const [serverUpdatedAt, setServerUpdatedAt] = useState<string | undefined>(undefined);
  const isResolvingConflictRef = useRef(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [titleMetadata, setTitleMetadata] = useState<TitlePageMetadata>(() => {
    const saved = localStorage.getItem(('openscript_title_metadata_' + documentId));
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const savedDraft = localStorage.getItem('openscript_draft_fountain_' + documentId) || localStorage.getItem('openscript_draft_html_' + documentId) || '';
        if (
          parsed.title === 'THE GLASS COUNTER' ||
          parsed.title === 'THE NEON DRIFT' ||
          isLegacyUntitledPlaceholder(parsed.title, savedDraft)
        ) {
          localStorage.removeItem(('openscript_title_metadata_' + documentId));
        } else {
          const activeProj = getProject(documentId);
          return {
            ...parsed,
            title: resolveCanonicalTitle(parsed.title, activeProj?.title),
            author: normalizeAuthorName(parsed.author) || normalizeAuthorName(activeProj?.author) || '',
          };
        }
      } catch {}
    }
    const activeProject = getProject(documentId);
    if (activeProject) {
      return {
        title: activeProject.title || 'Untitled Screenplay',
        credit: activeProject.credit || 'written by',
        author: normalizeAuthorName(activeProject.author) || '',
        basedOn: '',
        contact: activeProject.contact || '',
        draftLabel: activeProject.draftLabel || 'First Draft',
        draftDate: new Date(activeProject.updatedAt || Date.now()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
        showTitlePage: true,
        watermarkText: 'CONFIDENTIAL',
        showWatermark: false,
      };
    }
    return {
      title: 'Untitled Screenplay',
      credit: 'written by',
      author: '',
      basedOn: '',
      contact: '',
      draftLabel: 'First Draft',
      draftDate: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      showTitlePage: true,
      watermarkText: 'CONFIDENTIAL',
      showWatermark: false,
    };
  });

  const [scriptHtml, setScriptHtml] = useState<string>(() => {
    const activeProject = getProject(documentId);
    if (activeProject?.scriptHtml) {
      return activeProject.scriptHtml;
    }
    const saved = localStorage.getItem('openscript_draft_html_' + documentId);
    if (saved) {
      if ((saved.includes('MAYA') && saved.includes('twenty minutes ago')) || saved.includes(LEGACY_UNTITLED_PLACEHOLDER_LINE)) {
        localStorage.removeItem('openscript_draft_html_' + documentId);
      } else {
        return saved;
      }
    }
    return INITIAL_SCRIPT_HTML;
  });

  const [fountainText, setFountainText] = useState<string>(() => {
    const activeProject = getProject(documentId);
    if (activeProject?.fountainText) {
      return activeProject.fountainText;
    }
    const saved = localStorage.getItem('openscript_draft_fountain_' + documentId);
    if (saved) {
      if ((saved.includes('MAYA') && saved.includes('twenty minutes ago')) || saved.includes(LEGACY_UNTITLED_PLACEHOLDER_LINE)) {
        localStorage.removeItem('openscript_draft_fountain_' + documentId);
      } else {
        return saved;
      }
    }
    return '';
  });

  const [editorInstance, setEditorInstance] = useState<any>(null);
  const [collaborativeContentRevision, setCollaborativeContentRevision] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [activeCursorHeading, setActiveCursorHeading] = useState<string>('');
  const [activeCursorSnippet, setActiveCursorSnippet] = useState<string>('');

  const revisionNumberRef = useRef(revisionNumber);
  revisionNumberRef.current = revisionNumber;
  const openProjectRequestRef = useRef(0);
  const isSavedRef = useRef(isSaved);
  isSavedRef.current = isSaved;
  const fountainTextRef = useRef(fountainText);
  fountainTextRef.current = fountainText;
  const editorInstanceRef = useRef(editorInstance);
  editorInstanceRef.current = editorInstance;
  const activeCursorHeadingRef = useRef(activeCursorHeading);
  activeCursorHeadingRef.current = activeCursorHeading;
  const activeCursorSnippetRef = useRef(activeCursorSnippet);
  activeCursorSnippetRef.current = activeCursorSnippet;

  const lastUserEditTimeRef = useRef<number>(0);
  const isDirtyRef = useRef<boolean>(false);
  const lastSavedFountainRef = useRef<string>(fountainText);

  // Collaborative Presence & Silent Live Document Sync (15s fallback, only when actively co-writing online)
  useEffect(() => {
    if (!authToken || !documentId || isDashboardOpen || collaborators.length <= 1) {
      return;
    }
    let isCancelled = false;

    const sendHeartbeatAndSync = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const clientSessionId = (() => {
          try {
            let cid = localStorage.getItem('openscript_client_session_id');
            if (!cid) {
              cid = typeof crypto !== 'undefined' && crypto.randomUUID 
                ? crypto.randomUUID() 
                : 'writer_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
              localStorage.setItem('openscript_client_session_id', cid);
            }
            return cid;
          } catch {
            return 'writer_' + Date.now();
          }
        })();

        const effectiveUserId = currentUser.id && currentUser.id !== 'default-owner' 
          ? currentUser.id 
          : (currentUserRole === 'owner' ? (currentUser.id || 'owner') : (currentUser.id || 'writer'));

        const isActivelyEditing = (Date.now() - lastUserEditTimeRef.current < 3500) || Boolean(editorInstanceRef.current?.isFocused);

        const presenceRoomId = documentId;
        const res = await fetch('/api/v1/projects/' + presenceRoomId + '/presence', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: effectiveUserId,
            displayName: currentUser.displayName && currentUser.displayName !== 'Screenwriter' 
              ? currentUser.displayName 
              : (currentUserRole === 'owner' ? (currentUser.displayName || 'Screenwriter') : (currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'Co-Writer'))),
            color: currentUser.color || (currentUserRole === 'owner' ? '#f59e0b' : '#ec4899'),
            role: currentUserRole,
            activeSceneHeading: activeCursorHeadingRef.current,
            activeBlockSnippet: activeCursorSnippetRef.current,
            isTyping: isActivelyEditing,
          }),
        });

        if (res.ok && !isCancelled) {
          const data = await res.json();
          if (data?.peers && Array.isArray(data.peers)) {
            setLivePeers(data.peers);
          }

          // Real-time document synchronization is handled natively by Yjs CRDT over WebSocket!
          // We update revision tracking without destructive editor DOM replacement.
          if (typeof data?.docRevision === 'number' && data.docRevision > revisionNumberRef.current) {
            setRevisionNumber(data.docRevision);
            revisionNumberRef.current = data.docRevision;
            localStorage.setItem(`openscript_rev_${documentId}`, String(data.docRevision));
          }
        }
      } catch {}
    };

    const handleLeave = () => {
      const presenceRoomId = documentId;
      const clientSessionId = localStorage.getItem('openscript_client_session_id') || 'writer';
      const effectiveUserId = currentUser.id && currentUser.id !== 'default-owner' 
        ? currentUser.id 
        : (currentUserRole === 'owner' ? (currentUser.id || 'owner') : (currentUser.id || 'writer'));
      try {
        fetch('/api/v1/projects/' + presenceRoomId + '/presence/leave', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ userId: effectiveUserId }),
          keepalive: true,
        });
      } catch {}
    };

    const handleVisibilityOrOnline = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      sendHeartbeatAndSync();
    };

    window.addEventListener('beforeunload', handleLeave);
    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    sendHeartbeatAndSync();
    const interval = setInterval(sendHeartbeatAndSync, 15000);
    return () => {
      isCancelled = true;
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleLeave);
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      handleLeave();
    };
  }, [currentUserRole, documentId, currentUser, authToken, isDashboardOpen, collaborators.length]);

  // Auto-flush offline-saved draft directly to DB as soon as internet returns
  useEffect(() => {
    if (!authToken || !documentId || isDashboardOpen) return;
    const flushIfOfflineDirty = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const hasOfflineDirty = localStorage.getItem(`openscript_dirty_doc_${documentId}`) === 'true';
      if (hasOfflineDirty || isDirtyRef.current) {
        flushDocumentToServer(documentId).then(() => {
          try { localStorage.removeItem(`openscript_dirty_doc_${documentId}`); } catch {}
          removeProjectFromLocalCache(documentId);
        }).catch(() => {});
      }
    };
    window.addEventListener('online', flushIfOfflineDirty);
    flushIfOfflineDirty();
    return () => window.removeEventListener('online', flushIfOfflineDirty);
  }, [authToken, documentId, isDashboardOpen]);

  // Sync state to localStorage (WITHOUT overriding isSaved!)
  useEffect(() => {
    if (!documentId) return;
    localStorage.setItem('openscript_draft_html_' + documentId, scriptHtml);
    localStorage.setItem('openscript_draft_fountain_' + documentId, fountainText);
    localStorage.setItem(('openscript_title_metadata_' + documentId), JSON.stringify(titleMetadata));
    localStorage.setItem('openscript_is_locked', String(isScriptLocked));
    localStorage.setItem('openscript_tracking_revisions', String(isTrackingRevisions));
    localStorage.setItem('openscript_active_rev_color_' + documentId, activeRevisionColor);
    localStorage.setItem('openscript_active_rev_color', activeRevisionColor);
    localStorage.setItem('openscript_revision_number', String(revisionNumber));
  }, [documentId, scriptHtml, fountainText, titleMetadata, isScriptLocked, isTrackingRevisions, activeRevisionColor, revisionNumber]);

  useEffect(() => {
    writeRevisionMarksVisibility(localStorage, showRevisionMarks);
  }, [showRevisionMarks]);

  // Sync document revision with server when documentId changes
  useEffect(() => {
    if (!authToken || !documentId || isDashboardOpen) {
      setIsInitialDocLoading(false);
      setIsDocumentHydrated(!authToken);
      return;
    }
    // Wait for workspace reconciliation before hydrating document to prevent
    // stale unauthenticated documentId from creating blank duplicate projects
    if (!isWorkspaceReconciled) return;

    let isMounted = true;
    async function syncDocumentRevision() {
      try {
        const isJoin = new URLSearchParams(window.location.search).get('join') === 'true';
        if (isJoin) {
          try {
            const joinRes = await fetch(`/api/v1/projects/${documentId}/join`, {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
            });
            if (joinRes.ok) {
              const joinData = await joinRes.json();
              const role = parseProjectRole(joinData.role);
              if (role && authToken && isMounted) {
                setVerifiedProjectRole({ documentId, token: authToken, role });
                setCurrentUserRole(role);
                localStorage.setItem('openscript_user_role', role);
              }
            }
          } catch {}
        }

        let res = await fetch(`/api/v1/documents/${documentId}`, { headers: authHeaders() });

        // If forbidden, attempt project join in case user opened a shared screenplay
        if (res.status === 403) {
          try {
            const joinRes = await fetch(`/api/v1/projects/${documentId}/join`, {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
            });
            if (joinRes.ok) {
              const joinData = await joinRes.json();
              const role = parseProjectRole(joinData.role);
              if (role && authToken && isMounted) {
                setVerifiedProjectRole({ documentId, token: authToken, role });
                setCurrentUserRole(role);
                localStorage.setItem('openscript_user_role', role);
              }
              res = await fetch(`/api/v1/documents/${documentId}`, { headers: authHeaders() });
            }
          } catch {}
        }

        if (res.ok && isMounted) {
          const docPayload = await res.json();
          const serverDoc = docPayload?.document;
          const verifiedDocRole = parseProjectRole(docPayload?.currentUserRole);
          if (verifiedDocRole && authToken) {
            setVerifiedProjectRole({ documentId, token: authToken, role: verifiedDocRole });
            setCurrentUserRole(verifiedDocRole);
            localStorage.setItem('openscript_user_role', verifiedDocRole);
          }
          if (serverDoc && serverDoc.contentJson) {
            const serverRev = typeof serverDoc.revisionNumber === 'number' ? serverDoc.revisionNumber : 1;
            const sFountain = stripConflictMarkers(serializeFountain(serverDoc.contentJson));
            const serverDocTitle = serverDoc.contentJson?.metadata?.title || serverDoc.title || '';

            if (isLegacyUntitledPlaceholder(serverDocTitle, sFountain) && fountainText && !fountainText.includes(LEGACY_UNTITLED_PLACEHOLDER_LINE)) {
              return;
            }
            
            // Check if local is blank template or uninitialized for this doc
            const isLocalBlank = !fountainText || 
              fountainText.trim().length === 0 || 
              fountainText.includes(LEGACY_UNTITLED_PLACEHOLDER_LINE) ||
              localStorage.getItem(`openscript_loaded_doc_${documentId}`) !== 'true';

            if (isLocalBlank || isFountainContentIdentical(fountainText, sFountain)) {
              const newHtml = fountainToHtml(sFountain);
              setFountainText(sFountain);
              setScriptHtml(newHtml);
              // Only reset editor content in standalone mode; when collab is active, Yjs synced state is authoritative
              if (
                isLocalBlank &&
                editorInstance &&
                canApplyRestContentToEditor({
                  hasEditor: Boolean(editorInstance),
                  ydoc: ydocRef.current,
                  collabProvider: collabProviderRef.current,
                  hasAuthToken: Boolean(authToken),
                })
              ) {
                editorInstance.commands.setContent(newHtml);
              }
              if (serverDoc.contentJson.metadata) {
                const meta = serverDoc.contentJson.metadata;
                if (!isDirtyRef.current) {
                  const metaAuthors = Array.isArray(meta.authors)
                    ? meta.authors.map((a: unknown) => normalizeAuthorName(typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
                    : normalizeAuthorName(meta.author);
                  setTitleMetadata((prev) => ({
                    ...prev,
                    title: resolveCanonicalTitle(meta.title || serverDoc.title, prev.title),
                    credit: meta.credit || prev.credit,
                    author: metaAuthors || normalizeAuthorName(prev.author) || prev.author,
                    contact: meta.contactInfo || prev.contact,
                    draftLabel: meta.draftLabel || prev.draftLabel,
                  }));
                  if (meta.draftColor) {
                    const normalizedServerColor = normalizeRevisionColor(meta.draftColor);
                    setActiveRevisionColor(normalizedServerColor);
                    activeRevisionColorRef.current = normalizedServerColor;
                  }
                }
                if (meta.beatSummaries && typeof meta.beatSummaries === 'object') {
                  setBeatSummaries(meta.beatSummaries);
                  beatSummariesRef.current = meta.beatSummaries;
                  try {
                    localStorage.setItem('openscript_beat_summaries_' + documentId, JSON.stringify(meta.beatSummaries));
                  } catch {}
                }
                if (meta.beatGraphPositions && typeof meta.beatGraphPositions === 'object') {
                  setBeatGraphPositions(meta.beatGraphPositions);
                  beatGraphPositionsRef.current = meta.beatGraphPositions;
                  try {
                    localStorage.setItem('openscript_beat_graph_pos_' + documentId, JSON.stringify(meta.beatGraphPositions));
                  } catch {}
                }
                if (Array.isArray(meta.beatGraphEdges)) {
                  setBeatGraphEdges(meta.beatGraphEdges);
                  beatGraphEdgesRef.current = meta.beatGraphEdges;
                  try {
                    localStorage.setItem('openscript_beat_graph_edges_' + documentId, JSON.stringify(meta.beatGraphEdges));
                  } catch {}
                }
                if (meta.writersRoom && typeof meta.writersRoom === 'object') {
                  const hydratedRoom = normalizeWritersRoomData(meta.writersRoom);
                  setWritersRoom(hydratedRoom);
                  writersRoomRef.current = hydratedRoom;
                  try {
                    localStorage.setItem('openscript_writers_room_' + documentId, JSON.stringify(hydratedRoom));
                  } catch {}
                }
                if (Array.isArray(meta.sceneFolders)) {
                  setSceneFolders(meta.sceneFolders);
                  sceneFoldersRef.current = meta.sceneFolders;
                  try {
                    localStorage.setItem('openscript_scene_folders_' + documentId, JSON.stringify(meta.sceneFolders));
                  } catch {}
                }
                if (meta.sceneFolderMap && typeof meta.sceneFolderMap === 'object') {
                  setSceneFolderMap(meta.sceneFolderMap);
                  sceneFolderMapRef.current = meta.sceneFolderMap;
                  try {
                    localStorage.setItem('openscript_scene_folder_map_' + documentId, JSON.stringify(meta.sceneFolderMap));
                  } catch {}
                }
                if (typeof meta.isImported === 'boolean') {
                  setIsImportedProject(meta.isImported);
                  isImportedProjectRef.current = meta.isImported;
                }
              } else if (serverDoc.title) {
                setTitleMetadata((prev) => ({ ...prev, title: resolveCanonicalTitle(serverDoc.title, prev.title) }));
              }
              setRevisionNumber(serverRev);
              revisionNumberRef.current = serverRev;
              localStorage.setItem(`openscript_rev_${documentId}`, String(serverRev));
              localStorage.setItem('openscript_draft_fountain_' + documentId, sFountain);
              localStorage.setItem('openscript_draft_html_' + documentId, newHtml);
              localStorage.setItem(`openscript_loaded_doc_${documentId}`, 'true');
              lastSavedFountainRef.current = sFountain;
              isDirtyRef.current = false;
              setIsSaved(true);
              setSyncStatus('synced');

              // Automatically register in Projects Dashboard so it appears in the collaborator's projects list
              try {
                const existingLocalProj = getProject(documentId);
                const docTitle = resolveCanonicalTitle(
                  serverDoc.contentJson?.metadata?.title || serverDoc.title,
                  existingLocalProj?.title
                );
                const docAuthor =
                  (Array.isArray(serverDoc.contentJson?.metadata?.authors)
                    ? serverDoc.contentJson.metadata.authors
                        .map((a: unknown) => normalizeAuthorName(typeof a === 'string' ? a : ''))
                        .filter(Boolean)
                        .join(', ')
                    : normalizeAuthorName(serverDoc.contentJson?.metadata?.author)) ||
                  normalizeAuthorName(existingLocalProj?.author) ||
                  'Screenwriter';
                const resolvedDraftColor = isDirtyRef.current
                  ? activeRevisionColorRef.current
                  : normalizeRevisionColor(serverDoc.contentJson?.metadata?.draftColor || existingLocalProj?.draftColor);
                const resolvedDraftLabel = isDirtyRef.current
                  ? (titleMetadata.draftLabel || existingLocalProj?.draftLabel || 'First Draft')
                  : (serverDoc.contentJson?.metadata?.draftLabel || existingLocalProj?.draftLabel || 'First Draft');

                if (!authToken) {
                  saveProject({
                    id: documentId,
                    title: docTitle,
                    author: docAuthor,
                    credit: serverDoc.contentJson?.metadata?.credit || 'written by',
                    draftLabel: resolvedDraftLabel,
                    draftColor: resolvedDraftColor,
                    isLocked: existingLocalProj?.isLocked,
                    scriptHtml: newHtml,
                    fountainText: sFountain,
                    sceneCount: (newHtml.match(/class="script-scene-heading"/g) || []).length || 1,
                    wordCount: sFountain.trim().split(/\s+/).filter(Boolean).length,
                    createdAt: existingLocalProj?.createdAt || serverDoc.createdAt || new Date().toISOString(),
                    updatedAt: serverDoc.updatedAt || new Date().toISOString(),
                  });
                }
                setActiveProjectId(documentId);
              } catch (e) {
                console.warn('Failed to save project to local list:', e);
              }
            } else if (serverRev > revisionNumber) {
              if (isSaved && !isDirtyRef.current) {
                // User has not modified anything locally - seamlessly absorb server update
                const newHtml = fountainToHtml(sFountain);
                setFountainText(sFountain);
                setScriptHtml(newHtml);
                lastSavedFountainRef.current = sFountain;
                if (serverDoc.contentJson?.metadata) {
                  const meta = serverDoc.contentJson.metadata;
                  const metaAuthors = Array.isArray(meta.authors)
                    ? meta.authors.map((a: unknown) => normalizeAuthorName(typeof a === 'string' ? a : '')).filter(Boolean).join(', ')
                    : normalizeAuthorName(meta.author);
                  setTitleMetadata((prev) => ({
                    ...prev,
                    title: resolveCanonicalTitle(meta.title || serverDoc.title, prev.title),
                    credit: meta.credit || prev.credit,
                    author: metaAuthors || normalizeAuthorName(prev.author) || prev.author,
                    contact: meta.contactInfo || prev.contact,
                    draftLabel: meta.draftLabel || prev.draftLabel,
                  }));
                  if (meta.draftColor) {
                    const normalizedServerColor = normalizeRevisionColor(meta.draftColor);
                    setActiveRevisionColor(normalizedServerColor);
                    activeRevisionColorRef.current = normalizedServerColor;
                  }
                } else if (serverDoc.title) {
                  setTitleMetadata((prev) => ({ ...prev, title: resolveCanonicalTitle(serverDoc.title, prev.title) }));
                }
                if (
                  editorInstance &&
                  canApplyRestContentToEditor({
                    hasEditor: Boolean(editorInstance),
                    ydoc: ydocRef.current,
                    collabProvider: collabProviderRef.current,
                    hasAuthToken: Boolean(authToken),
                  })
                ) {
                  editorInstance.commands.setContent(newHtml);
                }
                setRevisionNumber(serverRev);
                revisionNumberRef.current = serverRev;
                localStorage.setItem(`openscript_rev_${documentId}`, String(serverRev));
                localStorage.setItem('openscript_draft_fountain_' + documentId, sFountain);
                localStorage.setItem('openscript_draft_html_' + documentId, newHtml);
                setIsSaved(true);
                setSyncStatus('synced');
              } else {
                // Non-destructive synchronization without comment markers
                const cleanMerged = stripConflictMarkers(sFountain);
                setFountainText(cleanMerged);
                const newHtml = fountainToHtml(cleanMerged);
                setScriptHtml(newHtml);
                lastSavedFountainRef.current = cleanMerged;
                if (
                  editorInstance &&
                  canApplyRestContentToEditor({
                    hasEditor: Boolean(editorInstance),
                    ydoc: ydocRef.current,
                    collabProvider: collabProviderRef.current,
                    hasAuthToken: Boolean(authToken),
                  })
                ) {
                  editorInstance.commands.setContent(newHtml);
                }
                setRevisionNumber(serverRev);
                revisionNumberRef.current = serverRev;
                localStorage.setItem(`openscript_rev_${documentId}`, String(serverRev));
              }
            }
            // Mark document as hydrated after successful server fetch
            setIsDocumentHydrated(true);
          }
        } else if (res.status === 404 && authToken && isMounted) {
          // Do NOT auto-create/flush missing documents during read hydration:
          // deleted server projects and stale logout starter IDs would otherwise be created in DB.
          setIsDocumentHydrated(true);
        } else {
          // Mark as hydrated even on error to unblock autosave gate
          setIsDocumentHydrated(true);
        }
      } catch (err) {
        console.warn('Failed to sync document from server:', err);
      } finally {
        if (isMounted) setIsInitialDocLoading(false);
      }
    }
    syncDocumentRevision();
    return () => { isMounted = false; };
  }, [documentId, editorInstance, authToken, isWorkspaceReconciled, isDashboardOpen]);

  // Debounced API concurrency autosave (800ms)
  useEffect(() => {
    const syncLocalProjectStore = () => {
      try {
        const cleanFountain = stripConflictMarkers(fountainTextRef.current || '');
        const existing = getProject(documentId);
        saveProject({
          id: documentId,
          title: titleMetadata.title || 'Untitled Screenplay',
          author: normalizeAuthorName(titleMetadata.author) || 'Screenwriter',
          credit: titleMetadata.credit || 'written by',
          draftLabel: titleMetadata.draftLabel || 'First Draft',
          draftColor: normalizeRevisionColor(activeRevisionColorRef.current),
          isLocked: isScriptLocked,
          fountainText: cleanFountain,
          scriptHtml: fountainToHtml(cleanFountain),
          sceneCount: (cleanFountain.match(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)/gim) || []).length || 1,
          wordCount: cleanFountain.trim().split(/\s+/).filter(Boolean).length,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          sceneTakes: existing?.sceneTakes || sceneTakes,
          notes: existing?.notes || notes,
          metadata: {
            ...(existing?.metadata || {}),
            isImported: isImportedProjectRef.current,
            beatSummaries: beatSummariesRef.current,
            beatGraphPositions: beatGraphPositionsRef.current,
            beatGraphEdges: beatGraphEdgesRef.current,
            writersRoom: writersRoomRef.current,
            sceneFolders: sceneFoldersRef.current,
            sceneFolderMap: sceneFolderMapRef.current,
          },
        });
      } catch (e) {
        console.warn('Failed to sync local project store:', e);
      }
    };

    if (!authToken) {
      if (isDirtyRef.current || !isSaved) {
        syncLocalProjectStore();
        isDirtyRef.current = false;
        setIsSaved(true);
      }
      setSyncStatus('local-only');
      return;
    }

    // Gate autosave until workspace reconciliation and document hydration are complete
    // to prevent creating blank duplicate projects during login
    if (!canAutosaveDocument({
      isAuthenticated: true,
      workspaceReconciled: isWorkspaceReconciled,
      documentHydrated: isDocumentHydrated,
    })) {
      return;
    }

    // Pause autosave while resolving a conflict to avoid infinite loops
    if (conflictModalOpen || isResolvingConflictRef.current || isInitialDocLoading) return;
    if (!isDirtyRef.current && isSaved) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      syncLocalProjectStore();
      try { localStorage.setItem(`openscript_dirty_doc_${documentId}`, 'true'); } catch {}
      isDirtyRef.current = false;
      setIsSaved(true);
      setSyncStatus('local-only');
      return;
    }

    setSyncStatus('saving');

    const timer = setTimeout(async () => {
      const cleanFountain = stripConflictMarkers(fountainTextRef.current || '');
      if (cleanFountain === lastSavedFountainRef.current && isSavedRef.current && !isDirtyRef.current) return;

      try {
        const blocks = parseFountain(cleanFountain);
        const curRev = revisionNumberRef.current;
        const docPayload = {
          schemaVersion: 2,
          id: documentId,
          projectId: documentId || getActiveProjectId(),
          revisionNumber: curRev,
          metadata: buildCanonicalMetadata(true),
          content: blocks,
        };

        const res = await patchDocumentWithRetry(documentId, curRev, docPayload, titleMetadata.title);

        if (res.status === 409) {
          const data = await res.json();
          const sRev = data.serverRevisionNumber;
          if (sRev) {
            setRevisionNumber(sRev);
            revisionNumberRef.current = sRev;
            localStorage.setItem(`openscript_rev_${documentId}`, String(sRev));
          }
          isDirtyRef.current = false;
          setIsSaved(true);
          setSyncStatus('synced');
          removeProjectFromLocalCache(documentId);
        } else if (res.status === 404) {
          removeProjectFromLocalCache(documentId);
          isDirtyRef.current = false;
          setIsSaved(true);
          setSyncStatus('local-only');
        } else if (res.ok) {
          const data = await res.json();
          const newRev = data.newRevisionNumber || curRev + 1;
          setRevisionNumber(newRev);
          revisionNumberRef.current = newRev;
          localStorage.setItem(`openscript_rev_${documentId}`, String(newRev));
          lastSavedFountainRef.current = cleanFountain;
          isDirtyRef.current = false;
          setIsSaved(true);
          setSyncStatus('synced');
          try { localStorage.removeItem(`openscript_dirty_doc_${documentId}`); } catch {}
          removeProjectFromLocalCache(documentId);
        } else {
          // Preserve locally when backend rejects (e.g. expired auth 401 / forbidden 403 / 5xx) without spinning forever
          syncLocalProjectStore();
          try { localStorage.setItem(`openscript_dirty_doc_${documentId}`, 'true'); } catch {}
          isDirtyRef.current = false;
          setIsSaved(true);
          setSyncStatus('local-only');
        }
      } catch (err) {
        // Backend not running / offline / fetch network error: graceful local preservation
        syncLocalProjectStore();
        try { localStorage.setItem(`openscript_dirty_doc_${documentId}`, 'true'); } catch {}
        isDirtyRef.current = false;
        setIsSaved(true);
        setSyncStatus('local-only');
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [
    fountainText,
    titleMetadata,
    activeRevisionColor,
    isScriptLocked,
    conflictModalOpen,
    documentId,
    authToken,
    isInitialDocLoading,
    isWorkspaceReconciled,
    isDocumentHydrated,
    writersRoom,
    beatSummaries,
    beatGraphPositions,
    beatGraphEdges,
    sceneFolders,
    sceneFolderMap,
  ]);

  // Extract Scene Items for Final Draft Navigator & Beat Board
  const scenes = useMemo(() => {
    return extractScenes(scriptHtml);
  }, [scriptHtml]);

  // Extract all characters across the script for the Voice Isolator
  const allScriptCharacters = useMemo(() => {
    const set = new Set<string>();
    scenes.forEach((s) => s.characters.forEach((c) => set.add(c)));
    return Array.from(set);
  }, [scenes]);

  // Word count & estimated pages
  const metrics = useMemo(() => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(scriptHtml, 'text/html');
    const text = doc.body.textContent || '';
    const words = text.split(/\s+/).filter(Boolean).length;
    const estimatedPages = Math.max(1, Math.ceil(words / 220));
    return { words, estimatedPages };
  }, [scriptHtml]);

  const handleAddNote = async (category: ScriptNoteCategory, content: string, blockId?: string, selectedText?: string) => {
    const authorName = currentUser.displayName || 'Screenwriter';
    const authorColor = currentUser.color || '#f59e0b';
    const blockTargetId = blockId || '00000000-0000-0000-0000-000000000001';

    try {
      const res = await fetch(`/api/v1/documents/${documentId}/notes`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          blockId: blockTargetId,
          authorName,
          authorColor,
          category,
          content,
          selectedText,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.note) {
          setNotes((prev) => [data.note, ...prev]);
          return;
        }
      }
    } catch {}

    const newNote: ScriptNote = {
      id: crypto.randomUUID(),
      blockId: blockTargetId,
      documentId,
      authorName,
      authorColor,
      category,
      content,
      selectedText,
      createdAt: new Date().toISOString(),
      resolved: false,
      replies: [],
    };
    setNotes((prev) => [newNote, ...prev]);
    setIsNotesPanelOpen(true);
  };

  const handleAddReply = async (noteId: string, replyContent: string) => {
    const authorName = currentUser.displayName || 'Screenwriter';
    const authorColor = currentUser.color || '#f59e0b';

    try {
      const res = await fetch(`/api/v1/notes/${noteId}/replies`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ authorName, authorColor, content: replyContent }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.reply) {
          setNotes((prev) =>
            prev.map((n) => (n.id === noteId ? { ...n, replies: [...(n.replies || []), data.reply] } : n))
          );
          return;
        }
      }
    } catch {}

    const replyItem = {
      id: crypto.randomUUID(),
      authorName,
      authorColor,
      content: replyContent,
      createdAt: new Date().toISOString(),
    };
    setNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, replies: [...(n.replies || []), replyItem] } : n))
    );
  };

  const handleToggleResolve = async (noteId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    try {
      await fetch(`/api/v1/notes/${noteId}/resolve`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ isResolved: nextStatus }),
      });
    } catch {}

    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? { ...n, resolved: nextStatus, resolvedAt: nextStatus ? new Date().toISOString() : undefined }
          : n
      )
    );
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      await fetch(`/api/v1/notes/${noteId}`, { method: 'DELETE', headers: authHeaders() });
    } catch {}
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  };

  const handleInviteCollaborator = async (email: string, role: CollaboratorRole) => {
    try {
      const res = await fetch(`/api/v1/projects/${documentId}/collaborators`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email, role, documentId, projectName: titleMetadata.title }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.collaborator) {
          const collabStatus = data.collaborator.status || (data.isDuplicate ? 'active' : 'pending');
          if (data.isDuplicate) {
            setCollaborators((prev) =>
              prev.map((c) =>
                c.email.toLowerCase() === email.toLowerCase()
                  ? { ...c, role, status: collabStatus as any }
                  : c
              )
            );
          } else {
            setCollaborators((prev) => {
              const updated = [...prev, { ...data.collaborator, status: collabStatus as any }];
              try { localStorage.setItem(('openscript_collaborators_' + documentId), JSON.stringify(updated)); } catch {}
              return updated;
            });
          }
          return { success: true, isDuplicate: Boolean(data.isDuplicate), message: data.message, inviteUrl: data.inviteUrl };
        }
      }
    } catch {}

    const newCollab: CollaboratorProfile = {
      userId: crypto.randomUUID(),
      email,
      displayName: email.split('@')[0],
      color: '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0'),
      role,
      lastSeenAt: new Date().toISOString(),
      status: 'pending',
    };
    setCollaborators((prev) => {
      let updated: CollaboratorProfile[];
      const exists = prev.some((c) => c.email.toLowerCase() === email.toLowerCase());
      if (exists) {
        updated = prev.map((c) => (c.email.toLowerCase() === email.toLowerCase() ? { ...c, role, status: 'pending' as const } : c));
      } else {
        updated = [...prev, newCollab];
      }
      try { localStorage.setItem(('openscript_collaborators_' + documentId), JSON.stringify(updated)); } catch {}
      return updated;
    });
    return { success: true, isDuplicate: false };
  };

  const handleResendInvite = async (userId: string) => {
    try {
      await fetch(`/api/v1/projects/${documentId}/collaborators/${userId}/resend`, {
        method: 'POST',
        headers: authHeaders(),
      });
      return true;
    } catch {
      return false;
    }
  };

  const handleUpdateCollaboratorRole = async (userId: string, role: CollaboratorRole) => {
    try {
      await fetch(`/api/v1/projects/${documentId}/collaborators/${userId}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ role }),
      });
    } catch {}

    setCollaborators((prev) =>
      prev.map((c) => (c.userId === userId ? { ...c, role } : c))
    );
  };

  const handleRemoveCollaborator = async (userId: string) => {
    try {
      const res = await fetch(`/api/v1/projects/${documentId}/collaborators/${userId}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok && res.status !== 404) {
        return;
      }
    } catch {
      return;
    }
    setCollaborators((prev) => {
      const updated = prev.filter((c) => c.userId !== userId);
      try { localStorage.setItem('openscript_collaborators_' + documentId, JSON.stringify(updated)); } catch {}
      return updated;
    });
  };

  const handleEditorUpdate = (html: string, _json?: unknown, isUserEdit = true) => {
    // Convert HTML to simple Fountain text representation
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const lines: string[] = [];

    Array.from(doc.body.children).forEach((el) => {
      // Clean out all peer cursor badges, caret lines, labels, and typing tags
      el.querySelectorAll('.openscript-peer-cursor-badge, .collaboration-cursor__caret, .collaboration-cursor__label, .collaboration-cursor__icon, .collaboration-cursor__typing, .ProseMirror-yjs-cursor').forEach((b) => b.remove());
      const rawText = el.textContent || '';
      const text = rawText.replace(/[\u2060\u200B\uFEFF]/g, '').trim();
      if (!text) return;
      if (el.classList.contains('script-scene-heading')) lines.push(`\n${text}\n`);
      else if (el.classList.contains('script-character')) lines.push(`\n${text}`);
      else if (el.classList.contains('script-parenthetical')) lines.push(text);
      else if (el.classList.contains('script-dialogue')) lines.push(`${text}\n`);
      else if (el.classList.contains('script-transition')) lines.push(`\n> ${text}\n`);
      else lines.push(`\n${text}\n`);
    });

    const clean = stripConflictMarkers(lines.join('\n').trim());
    // Ignore empty initialization updates emitted while an unsynced collaborative Y.Doc is still mounting
    if (!clean && collabProviderRef.current && !collabProviderRef.current.isSynced && (fountainTextRef.current || '').trim().length > 0) {
      return;
    }
    const normalizedClean = clean.replace(/[\u2060\u200B\uFEFF]/g, '').replace(/\s+/g, ' ');
    const normalizedCurrent = (fountainTextRef.current || '').replace(/[\u2060\u200B\uFEFF]/g, '').replace(/\s+/g, ' ');
    if (normalizedClean === normalizedCurrent) {
      return;
    }

    if (isUserEdit) {
      lastUserEditTimeRef.current = Date.now();
      isDirtyRef.current = true;
      setIsSaved(false);
    }
    setScriptHtml(html);
    setFountainText(clean);
  };

  const switchMode = (newMode: 'screenplay' | 'beats' | 'fountain' | 'reports' | 'writers-room') => {
    if (authToken && !canAccessWorkspaceViews(currentUserRole) && newMode !== 'screenplay') return;
    if (newMode === 'beats' && !systemFlags.enable_beat_board) return;
    if (newMode === 'writers-room' && !systemFlags.enable_writers_room) return;
    if (newMode === 'reports' && !systemFlags.enable_production_reports) return;
    if (newMode === 'fountain' && !systemFlags.enable_fountain_source_view) return;
    if (activeMode === 'fountain' && newMode !== 'fountain') {
      const generatedHtml = fountainToHtml(fountainText);
      setScriptHtml(generatedHtml);
      if (ydoc && collabProvider) {
        setCollaborativeContentRevision((revision) => revision + 1);
      } else if (editorInstance && !editorInstance.isDestroyed) {
        editorInstance.commands.setContent(generatedHtml);
      }
    }
    setActiveMode(newMode);
  };

  const handleAddScene = (insertAfterSceneIndex?: number | any) => {
    const targetInsertIndex = typeof insertAfterSceneIndex === 'number' ? insertAfterSceneIndex : undefined;

    if (activeMode !== 'screenplay') {
      setActiveMode('screenplay');
    }

    let sceneNumberAttr: string;

    if (isScriptLocked) {
      const existingSceneNumbers = scenes.map((s) => String(s.id));
      sceneNumberAttr = calculateLockedSceneNumber(existingSceneNumbers, scenes.length);
    } else {
      sceneNumberAttr = String(scenes.length + 1);
    }

    const newSceneNodes = [
      {
        type: 'sceneHeading',
        attrs: {
          sceneNumber: sceneNumberAttr,
          revisionMark: false,
          revisionColor: null,
        },
      },
    ];

    if (editorInstance) {
      if (
        targetInsertIndex !== undefined &&
        targetInsertIndex >= 0 &&
        targetInsertIndex < scenes.length - 1
      ) {
        let headingIndex = 0;
        let targetPos: number | null = null;
        editorInstance.state.doc.descendants((node: any, pos: number) => {
          if (node.type.name === 'sceneHeading') {
            if (headingIndex === targetInsertIndex + 1) {
              targetPos = pos;
              return false;
            }
            headingIndex++;
          }
        });

        if (targetPos !== null) {
          editorInstance
            .chain()
            .focus()
            .insertContentAt(targetPos, newSceneNodes)
            .setTextSelection(targetPos + 1)
            .run();
          handleEditorUpdate(editorInstance.getHTML());
          setTimeout(() => {
            scrollToScene(targetInsertIndex + 1);
          }, 150);
          return;
        }
      }

      editorInstance.chain().focus('end').insertContent(newSceneNodes).run();
      handleEditorUpdate(editorInstance.getHTML());
    } else {
      const addedHtml = `<div class="script-scene-heading" data-scene-number="${sceneNumberAttr}"></div>`;
      setScriptHtml((prev) => prev + addedHtml);
    }
    
    setTimeout(() => {
      scrollToScene(scenes.length);
    }, 150);
  };

  const handleDeleteScene = (sceneIndex: number) => {
    if (sceneIndex < 0 || sceneIndex >= scenes.length) return;

    if (editorInstance) {
      let headingIndex = 0;
      let targetStart: number | null = null;
      let targetEnd: number | null = null;

      editorInstance.state.doc.descendants((node: any, pos: number) => {
        if (node.type.name === 'sceneHeading') {
          if (headingIndex === sceneIndex) {
            targetStart = pos;
          } else if (headingIndex === sceneIndex + 1 && targetStart !== null && targetEnd === null) {
            targetEnd = pos;
            return false;
          }
          headingIndex++;
        }
      });

      if (targetStart !== null) {
        if (targetEnd === null) {
          targetEnd = editorInstance.state.doc.content.size;
        }

        if (scenes.length <= 1) {
          editorInstance.chain().focus().setContent('').run();
        } else {
          editorInstance.view.dispatch(editorInstance.state.tr.delete(targetStart, targetEnd));
        }

        handleEditorUpdate(editorInstance.getHTML());
        setIsSaved(false);
        return;
      }
    }

    const remainingScenes = scenes.filter((_, idx) => idx !== sceneIndex);
    const newHtml = remainingScenes.length > 0
      ? remainingScenes.map((s) => s.sceneHtml || fountainToHtml(s.fountainText)).join('')
      : '';
    const newFountain = remainingScenes.length > 0
      ? remainingScenes.map((s) => s.fountainText).join('\n\n')
      : '';
    setScriptHtml(newHtml);
    setFountainText(newFountain);
    setIsSaved(false);
  };

  // Reorder scenes directly from the Beat Board (Stories #11 & #16)
  const handleReorderScenes = (fromIndex: number, toIndex: number) => {
    if (fromIndex < 0 || fromIndex >= scenes.length || toIndex < 0 || toIndex >= scenes.length) return;
    const reordered = [...scenes];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    // Exact HTML preservation prevents lossy conversion of dialogues into action blocks
    const reorderedHtml = reordered.map((s) => s.sceneHtml || fountainToHtml(s.fountainText)).join('');
    const reorderedFountain = reordered.map((s) => s.fountainText).join('\n\n');
    setScriptHtml(reorderedHtml);
    setFountainText(reorderedFountain);
    if (editorInstance) {
      editorInstance.commands.setContent(reorderedHtml);
    }
    setIsSaved(false);
  };

  // Drag and Drop File Import (Supports Final Draft, Scrivener, Highland, etc.)
  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const firstEntry = items[0].webkitGetAsEntry?.();
      if (firstEntry && firstEntry.isDirectory) {
        setDroppedFolderEntry(firstEntry);
        setDroppedImportFile(null);
        setIsImportModalOpen(true);
        return;
      }
    }

    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    setDroppedFolderEntry(null);
    setDroppedImportFile(file);
    setIsImportModalOpen(true);
  };

  // Final Draft FDX Import
  const handleFdxFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const xmlString = await file.text();
      const { blocks, metadata } = parseFdx(xmlString);
      const generatedHtml = blocksToHtml(blocks);

      setScriptHtml(generatedHtml);
      if (editorInstance) {
        editorInstance.commands.setContent(generatedHtml);
      }

      if (metadata.title || metadata.authors) {
        setTitleMetadata((prev) => ({
          ...prev,
          title: resolveCanonicalTitle(metadata.title, prev.title),
          credit: metadata.credit || prev.credit,
          author: normalizeAuthorName(metadata.authors?.[0]) || normalizeAuthorName(prev.author) || prev.author,
        }));
      }

      // Convert blocks to Fountain string
      const lines: string[] = [];
      for (const block of blocks) {
        if (block.type === 'sceneHeading') lines.push(`\n${block.text}\n`);
        else if (block.type === 'character') lines.push(`\n${block.text}`);
        else if (block.type === 'parenthetical') lines.push(block.text);
        else if (block.type === 'dialogue') lines.push(`${block.text}\n`);
        else if (block.type === 'transition') lines.push(`\n> ${block.text}\n`);
        else lines.push(`\n${block.text}\n`);
      }
      setFountainText(lines.join('\n').trim());
      setIsSaved(false);
    } catch (err) {
      alert('Failed to parse Final Draft (.fdx) file: ' + String(err));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Final Draft FDX Export
  const handleExportFdx = () => {
    const blocks = parseFountain(fountainText);
    const xml = serializeFdx({
      content: blocks,
      metadata: {
        title: titleMetadata.title,
        credit: titleMetadata.credit,
        authors: [titleMetadata.author],
      },
    });

    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${titleMetadata.title.replace(/[^\w-]+/g, '_') || 'Screenplay'}.fdx`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Standard Fountain Export
  const handleExportFountain = () => {
    const blob = new Blob([fountainText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${titleMetadata.title.replace(/[^\w-]+/g, '_') || 'Screenplay'}.fountain`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSelectedScenes = (selected: SceneItem[]) => {
    const text = selected.map((s) => s.fountainText).join('\n\n/* ==================== */\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `OpenScript_Selected_${selected.length}_Scenes.fountain`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToLocalDisk = async () => {
    try {
      const blocks = htmlToBlocks(scriptHtml);
      const res = await saveScreenplayToLocalDisk({
        blocks,
        metadata: titleMetadata,
        sceneTakes,
        notes,
        revisionNumber,
        activeRevisionColor,
        writersRoom: writersRoomRef.current,
      });

      if (res.success && res.filename) {
        setLocalSaveNotification(res.filename);
        setTimeout(() => setLocalSaveNotification(null), 4000);
      }
    } catch (err) {
      console.error('Failed to save to local disk:', err);
    }
  };

  const handleSaveToLocalDiskRef = useRef(handleSaveToLocalDisk);
  handleSaveToLocalDiskRef.current = handleSaveToLocalDisk;

  useEffect(() => {
    const handleGlobalSaveKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveToLocalDiskRef.current();
      }
    };
    window.addEventListener('keydown', handleGlobalSaveKey);
    return () => window.removeEventListener('keydown', handleGlobalSaveKey);
  }, []);

  const handlePrintPdf = () => {
    if (activeMode !== 'screenplay') {
      setActiveMode('screenplay');
      setTimeout(() => {
        window.print();
      }, 300);
      return;
    }
    window.print();
  };

  const handleSaveCheckpoint = async () => {
    setSyncStatus(authToken ? 'saving' : 'local-only');
    try {
      const blocks = parseFountain(fountainText);
      const docPayload = {
        schemaVersion: 2,
        id: documentId,
        projectId: documentId || getActiveProjectId(),
        revisionNumber,
        metadata: buildCanonicalMetadata(true),
        content: blocks,
      };

      const res = await patchDocumentWithRetry(documentId, revisionNumber, docPayload, titleMetadata.title);

      if (res.status === 409) {
        const data = await res.json();
        setServerRevision(data.serverRevisionNumber);
        setConflictModalOpen(true);
      } else if (res.ok) {
        const data = await res.json();
        if (data.newRevisionNumber) {
          setRevisionNumber(data.newRevisionNumber);
          revisionNumberRef.current = data.newRevisionNumber;
          localStorage.setItem(`openscript_rev_${documentId}`, String(data.newRevisionNumber));
        }
        lastSavedFountainRef.current = fountainText;
        isDirtyRef.current = false;
        setIsSaved(true);
        setSyncStatus('synced');
      } else {
        setIsSaved(true);
        setSyncStatus('local-only');
      }
    } catch {
      setIsSaved(true);
      setSyncStatus('local-only');
    } finally {
      saveCurrentProject();
    }
  };

  // Browser Unload & Tab Switch Zero-Data-Loss Flush (keepalive beacon)
  useEffect(() => {
    const handleBeforeUnload = () => {
      saveCurrentProject();
      if (isDirtyRef.current && documentId) {
        try {
          const cleanFountain = stripConflictMarkers(fountainTextRef.current || fountainText);
          const blocks = parseFountain(cleanFountain);
          const curRev = revisionNumberRef.current;
          const docPayload = {
            schemaVersion: 2,
            id: documentId,
            projectId: documentId || getActiveProjectId(),
            revisionNumber: curRev,
            metadata: buildCanonicalMetadata(true),
            content: blocks,
          };
          fetch(`/api/v1/documents/${documentId}`, {
            method: 'PATCH',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              revisionNumber: curRev,
              content: docPayload,
              title: titleMetadata.title,
            }),
            keepalive: true,
          });
        } catch {}
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleBeforeUnload();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [documentId, titleMetadata, activeRevisionColor, isScriptLocked, fountainText]);

  // Global Studio Ergonomics & Shortcuts Engine (Lock, Track, Notes, Save, PDF, Views)
  const handleGlobalKeyDownLatest = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const isAlt = e.altKey;
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    const isShift = e.shiftKey;

    // 1. Save Checkpoint: Ctrl+S or Alt+S
    if ((isCtrlOrCmd && key === 's') || (isAlt && key === 's')) {
      e.preventDefault();
      handleSaveCheckpoint();
      return;
    }

    // 2. Lock Script: Alt+L or Ctrl+Shift+L
    if ((isAlt && key === 'l') || (isCtrlOrCmd && isShift && key === 'l')) {
      if (!systemFlags.enable_production_revisions) return;
      e.preventDefault();
      setIsScriptLocked((prev) => !prev);
      return;
    }

    // 3. Track Revisions: Alt+T or Ctrl+Shift+T
    if ((isAlt && key === 't') || (isCtrlOrCmd && isShift && key === 't')) {
      if (!systemFlags.enable_production_revisions) return;
      e.preventDefault();
      setIsTrackingRevisions((prev) => !prev);
      return;
    }

    // 4. ScriptNotes Panel: Alt+N or Ctrl+Shift+N
    if ((isAlt && key === 'n') || (isCtrlOrCmd && isShift && key === 'n')) {
      e.preventDefault();
      setIsNotesPanelOpen((prev) => !prev);
      return;
    }

    // 5. Focus Mode: Alt+F or Escape
    if (isAlt && key === 'f') {
      e.preventDefault();
      toggleFocusMode();
      return;
    }

    if (e.key === 'Escape') {
      const hasOpenPopup =
        typeof document !== 'undefined' &&
        Boolean(document.querySelector('[data-smarttype-popup="true"], [role="dialog"], [role="menu"]'));
      if (shouldExitFocusModeOnEscape({ focusMode: focusModeRef.current, hasBlockingOverlay: hasOpenPopup })) {
        e.preventDefault();
        toggleFocusMode(false);
        return;
      }
    }

    // 6. Sprint Stopwatch Widget: Alt+W
    if (isAlt && key === 'w') {
      e.preventDefault();
      setIsSprintWidgetOpen((prev) => !prev);
      return;
    }

    // 7. Print / PDF Export: Alt+P
    if (isAlt && key === 'p') {
      e.preventDefault();
      handlePrintPdf();
      return;
    }

    // 8. View Navigation: Alt+E, Alt+B, Alt+R, Alt+U
    if (isAlt && key === 'e') {
      e.preventDefault();
      switchMode('screenplay');
      return;
    }
    if (isAlt && key === 'b') {
      e.preventDefault();
      switchMode('beats');
      return;
    }
    if (isAlt && key === 'r') {
      e.preventDefault();
      switchMode('reports');
      return;
    }
    if (isAlt && key === 'u') {
      e.preventDefault();
      switchMode('fountain');
      return;
    }
    if ((isAlt && key === 'w') || ((isAlt || isCtrlOrCmd) && key === '5')) {
      e.preventDefault();
      switchMode('writers-room');
      return;
    }
    if (isAlt && key === 'k') {
      e.preventDefault();
      setWritersRoomTab('scratchpad');
      switchMode('writers-room');
      return;
    }

    // 9. Shortcuts Guide: Alt+/ or Ctrl+/ or ? (when not inside typing elements)
    if ((isAlt && key === '/') || (isCtrlOrCmd && key === '/')) {
      e.preventDefault();
      setIsShortcutsModalOpen((prev) => !prev);
      return;
    }
    const targetTag = (e.target as HTMLElement)?.tagName;
    const isEditable = (e.target as HTMLElement)?.isContentEditable;
    if (e.key === '?' && !['INPUT', 'TEXTAREA'].includes(targetTag) && !isEditable) {
      e.preventDefault();
      setIsShortcutsModalOpen((prev) => !prev);
      return;
    }
  };

  const globalKeyDownRef = useRef(handleGlobalKeyDownLatest);
  globalKeyDownRef.current = handleGlobalKeyDownLatest;

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      globalKeyDownRef.current(e);
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const scrollToScene = (index: number) => {
    if (index < 0) return;
    if (activeMode !== 'screenplay') {
      setActiveMode('screenplay');
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
    let attempts = 0;
    const tryScroll = () => {
      const elements = document.querySelectorAll('.script-scene-heading');
      if (elements[index]) {
        elements[index].scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (attempts < 10) {
        attempts++;
        setTimeout(tryScroll, 60);
      }
    };
    setTimeout(tryScroll, 80);
  };

  const currentRevDraft =
    PRODUCTION_REVISION_SEQUENCE.find((r) => r.color === normalizeRevisionColor(activeRevisionColor)) ||
    PRODUCTION_REVISION_SEQUENCE[0];

  const handleSelectRevision = (rev: RevisionDraftInfo) => {
    const nextColor = normalizeRevisionColor(rev.color);
    const nextDraftLabel = `${rev.name.split(' (')[0]} Production Draft`;
    setActiveRevisionColor(nextColor);
    activeRevisionColorRef.current = nextColor;
    const nextMeta = {
      ...titleMetadata,
      draftLabel: nextDraftLabel,
    };
    setTitleMetadata(nextMeta);
    setIsRevisionMenuOpen(false);

    try {
      if (documentId) {
        localStorage.setItem('openscript_active_rev_color_' + documentId, nextColor);
        localStorage.setItem('openscript_title_metadata_' + documentId, JSON.stringify(nextMeta));
        const existing = getProject(documentId);
        if (existing) {
          saveProject({
            ...existing,
            draftColor: nextColor,
            draftLabel: nextDraftLabel,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      localStorage.setItem('openscript_active_rev_color', nextColor);
    } catch {}

    isDirtyRef.current = true;
    setIsSaved(false);
    setSyncStatus(authToken ? 'saving' : 'local-only');
  };

  const effectiveSidebarOpen = sidebarOpen && !focusMode;

  const bannerRef = useRef<HTMLDivElement>(null);
  const [bannerHeight, setBannerHeight] = useState(0);
  useEffect(() => {
    const el = bannerRef.current;
    if (!el || !(maintenanceBanner?.enabled && maintenanceBanner.message)) {
      setBannerHeight(0);
      document.documentElement.style.setProperty('--studio-banner-height', '0px');
      return;
    }
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      setBannerHeight(h);
      document.documentElement.style.setProperty('--studio-banner-height', `${h}px`);
    };
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [maintenanceBanner?.enabled, maintenanceBanner?.message]);

  const maintenanceNoticeBar =
    maintenanceBanner?.enabled && maintenanceBanner.message ? (
      <div
        ref={bannerRef}
        role="status"
        data-testid="maintenance-notice-bar"
        className={`no-print shrink-0 relative z-[55] w-full px-4 py-2 text-xs font-medium flex items-center justify-center text-center gap-2 border-b ${
          maintenanceBanner.severity === 'critical'
            ? 'bg-rose-950/90 border-rose-500/40 text-rose-100'
            : maintenanceBanner.severity === 'warning'
              ? 'bg-amber-950/90 border-amber-500/40 text-amber-100'
              : 'bg-sky-950/90 border-sky-500/40 text-sky-100'
        }`}
      >
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{maintenanceBanner.message}</span>
      </div>
    ) : null;

  const isExplicitAdminAuthPath =
    typeof window !== 'undefined' &&
    (isAdminLoginPathname(window.location.pathname) || isAdminForgotPathname(window.location.pathname));

  // Dedicated Internal Admin Auth Gate (/admin/login, /admin/forgot-password, /?setupToken=...)
  if (adminSetupToken || (isAdminRoute && (!authToken || isExplicitAdminAuthPath))) {
    const initialAdminMode = adminSetupToken
      ? 'setup'
      : isAdminForgotPathname(window.location.pathname)
        ? 'forgot'
        : 'login';
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen bg-[#FAF8F3] text-[#1B2A3D] flex items-center justify-center p-6">
            <div className="flex items-center gap-3 text-sm font-medium">
              <Loader2 className="w-5 h-5 text-[#B45309] animate-spin" />
              <span>Loading Admin Console Authentication...</span>
            </div>
          </div>
        }
      >
        <LazyAdminAuthScreen
          initialMode={initialAdminMode}
          initialSetupToken={adminSetupToken}
          onExitAdmin={exitAdminRoute}
          onAdminLoginSuccess={(user, token) => {
            setAdminSetupToken(null);
            setIsAdminRoute(true);
            try {
              window.history.replaceState(null, '', '/admin');
            } catch {}
            handleAuthSuccess(user, token);
          }}
        />
      </React.Suspense>
    );
  }

  const navigateLegalRoute = (next: LegalDocType | null) => {
    setLegalRoute(next);
    try {
      const targetPath = next ? `/${next}` : '/';
      window.history.pushState({}, '', targetPath);
    } catch {}
  };

  if (clientVersionStatus === 'update_required') {
    return (
      <div className="min-h-screen bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container p-6 sm:p-8 shadow-xl space-y-4 text-center">
          <h1 className="font-display text-xl font-semibold">Studio Update Required</h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Your browser is running OpenScript Studio <strong>v{CLIENT_APP_VERSION}</strong>, which is older than the
            minimum supported version{serverAppVersion ? ` (v${serverAppVersion})` : ''}. Please refresh to load the latest
            update.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full px-4 py-2.5 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-medium"
          >
            Refresh Now
          </button>
        </div>
      </div>
    );
  }

  if (legalRoute) {
    return (
      <LegalDocumentView
        docType={legalRoute}
        onNavigateBack={() => navigateLegalRoute(null)}
        onSwitchDoc={(next) => navigateLegalRoute(next)}
      />
    );
  }

  // Compulsory Authentication Gate: Users must sign up or sign in to access the application
  if (!authToken) {
    return (
      <div className="min-h-screen bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
        {maintenanceNoticeBar}
        <div className="flex-1 flex flex-col items-center justify-center p-4 gap-3">
          <AuthModal
            isOpen={true}
            isCompulsory={true}
            onClose={() => setIsAuthModalOpen(false)}
            onAuthSuccess={handleAuthSuccess}
            defaultMode={authModalMode}
            initialResetToken={authResetToken}
            allowPublicSignups={publicRuntimeConfig.allowPublicSignups}
            enableGoogleOauth={publicRuntimeConfig.enableGoogleOauth}
            comingSoonMode={comingSoonMode}
          />
        </div>
      </div>
    );
  }

  // Compulsory Terms & Privacy Acceptance Gate: blocks entry for writer accounts without CURRENT_TERMS_VERSION (platform admins are exempt)
  if (
    authToken &&
    shouldVerifySessionWithServer(authToken) &&
    isWorkspaceReconciled &&
    !isPlatformAdminRole(currentUser?.platformRole) &&
    currentUser?.acceptedTermsVersion !== CURRENT_TERMS_VERSION
  ) {
    return (
      <TermsAcceptanceGate
        userDisplayName={currentUser?.displayName || currentUser?.email}
        onOpenDoc={(docType) => navigateLegalRoute(docType)}
        onLogout={handleLogout}
        onAccept={async () => {
           const res = await acceptTerms(authToken);
           const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || 'Failed to record terms acceptance');
          }
          setCurrentUser((prev) => {
            const next = {
              ...prev,
              acceptedTermsVersion: data?.user?.acceptedTermsVersion || CURRENT_TERMS_VERSION,
              acceptedTermsAt: data?.user?.acceptedTermsAt || new Date().toISOString(),
            };
            try {
              localStorage.setItem('openscript_user', JSON.stringify(next));
            } catch {}
            return next;
          });
        }}
      />
    );
  }

  if (isAdminRoute) {
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen bg-[#FAF8F3] text-[#1B2A3D] flex items-center justify-center p-6">
            <div className="flex items-center gap-3 text-sm font-medium">
              <Loader2 className="w-5 h-5 text-[#B45309] animate-spin" />
              <span>Loading Platform Admin Console...</span>
            </div>
          </div>
        }
      >
        <LazyAdminDashboard
          authToken={authToken}
          activeEmailHint={currentUser?.email}
          activeRoleHint={currentUser?.platformRole || 'user'}
          onExitAdmin={exitAdminRoute}
          onUnauthorized={() => {
            localStorage.removeItem('openscript_auth_token');
            setAuthToken(null);
            setSyncStatus('local-only');
            try {
              window.history.replaceState(null, '', '/admin/login');
            } catch {}
          }}
          onLogout={() => {
            handleLogout();
            try {
              window.history.replaceState(null, '', '/admin/login');
            } catch {}
          }}
        />
      </React.Suspense>
    );
  }

  if (isDashboardOpen) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
        {maintenanceNoticeBar}
        <ProjectDashboard
          onOpenProject={handleOpenProject}
          onOpenImportModal={() => {
            setDroppedImportFile(null);
            setIsImportModalOpen(true);
          }}
          onOpenAdmin={navigateToAdmin}
          onOpenAuthModal={(mode) => {
            setAuthModalMode(mode);
            setIsAuthModalOpen(true);
          }}
          onOpenProfileModal={() => {
            setSelectedPeerProfile(null);
            setIsProfileModalOpen(true);
          }}
          currentUser={currentUser || { displayName: 'Screenwriter', role: 'owner' }}
          isAuthenticated={!!authToken}
          onLogout={handleLogout}
          enableProductionRevisions={systemFlags.enable_production_revisions}
        />

        <ImportModal
          isOpen={isImportModalOpen}
          onClose={() => {
            setIsImportModalOpen(false);
            setDroppedImportFile(null);
            setDroppedFolderEntry(null);
          }}
          onImportScreenplay={handleApplyImportedScreenplay}
          droppedFile={droppedImportFile}
          droppedFolderEntry={droppedFolderEntry}
        />

        {/* User Profile Modal on Dashboard */}
        <UserProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => {
            setIsProfileModalOpen(false);
            setSelectedPeerProfile(null);
          }}
          user={selectedPeerProfile || currentUser || {
            id: 'user',
            email: '',
            displayName: 'Screenwriter',
            role: 'owner',
            studio: 'OpenScript Studio',
            color: '#f59e0b',
          }}
          authToken={authToken}
          onUpdateDisplayName={handleUpdateDisplayName}
          onLogout={handleLogout}
          onOpenLogin={() => setIsAuthModalOpen(true)}
          enableMcpPat={systemFlags.enable_mcp_pat}
        />

        {/* Authentication & Login/Register Modal on Dashboard */}
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          onAuthSuccess={handleAuthSuccess}
          defaultMode={authModalMode}
          initialResetToken={authResetToken}
          allowPublicSignups={publicRuntimeConfig.allowPublicSignups}
          enableGoogleOauth={publicRuntimeConfig.enableGoogleOauth}
        />
      </div>
    );
  }

  const shouldMountEditor = shouldMountScreenplayEditor({
    isScreenplayMode: activeMode === 'screenplay',
    isAuthenticated: Boolean(authToken),
    hasDocumentId: Boolean(documentId),
    hasYdoc: Boolean(ydoc),
    hasCollabProvider: Boolean(collabProvider),
    collabEnabled: currentUserRole === 'owner' && systemFlags.enable_realtime_collab,
  });

  return (
    <div
      id="studio-root"
      style={{ '--studio-banner-height': `${bannerHeight}px` } as React.CSSProperties}
      className="flex flex-col h-screen h-[100dvh] bg-light-surface-container dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface overflow-hidden font-body"
    >
      {maintenanceNoticeBar}
      <input
        ref={fileInputRef}
        type="file"
        accept=".fdx,application/xml,text/xml"
        onChange={handleFdxFileChange}
        className="hidden"
      />

      {/* Top Breadcrumb Bar (44px, hides cleanly in Focus Mode) */}
      {!focusMode && isHeaderVisible && (
        <div className={`sticky top-0 overflow-visible ${isRevisionMenuOpen || isMobileMenuOpen ? 'z-50' : 'z-40'} [&_[role=menu]]:z-[60]`}>
        <StudioHeader
          projectTitle={titleMetadata.title}
          breadcrumbTitleSlot={
            <span
              data-testid="header-breadcrumb-title"
              className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate max-w-[120px] sm:max-w-[200px] lg:max-w-[260px] select-none"
              title={titleMetadata.title}
            >
              {titleMetadata.title}
            </span>
          }
          exportButtonSlot={
            <div data-tour="header-actions" className="inline-flex">
              <button
                type="button"
                data-testid="header-export-button"
                onClick={() => setIsExportModalOpen(true)}
                className="px-2.5 py-1 rounded-l font-label text-label-sm hover:bg-light-primary-container dark:hover:bg-dark-primary-container transition-colors duration-state-change"
                title="Export screenplay (PDF, OpenScript, Final Draft .fdx, Fountain .fountain)"
              >
                <span>Export</span>
              </button>
            </div>
          }
          currentRevDraft={currentRevDraft}
          activeRevisionColor={activeRevisionColor}
          onSelectRevision={handleSelectRevision}
          showRevisionMarks={showRevisionMarks}
          onToggleShowRevisionMarks={setShowRevisionMarks}
          onOpenTitleModal={() => setIsTitleModalOpen(true)}
          onBackToProjects={() => {
            saveCurrentProject();
            if (isDirtyRef.current && documentId) {
              flushDocumentToServer(documentId);
            }
            openDashboardView();
          }}
          presencePeers={effectivePresencePeers}
          currentUserRole={currentUserRole}
          isProjectRoleVerified={!authToken || isLocalUnsyncedProject || (verifiedProjectRole?.documentId === documentId && verifiedProjectRole.token === authToken)}
          currentUser={currentUser}
          onSelectPeerProfile={(peer) => {
            const match = collaborators.find((c) => c.userId === peer.userId);
            const isLive = Boolean((peer as any).isOnline || peer.isTyping);
            setSelectedPeerProfile({
              id: peer.userId,
              email: match?.email || '',
              displayName: peer.displayName || 'Collaborator',
              role: peer.role || 'co-writer',
              color: peer.color || '#2B6CB0',
              studio: 'OpenScript Studio',
              isOnline: isLive,
            });
            setIsProfileModalOpen(true);
          }}
          onOpenShareModal={() => setIsShareModalOpen(true)}
          onOpenNotes={() => setIsNotesPanelOpen(true)}
          notesCount={notes.filter((n) => !n.resolved).length}
          onOpenRevisionsDrawer={() => setIsWorkingCopyReviewOpen(true)}
          hasExistingTakes={sceneTakes.length > 0}
          hasCollaborators={collaborators.length > 0 || effectivePresencePeers.length > 0}
          onOpenExportModal={() => setIsExportModalOpen(true)}
          onSaveToLocalDisk={handleSaveToLocalDisk}
          onOpenImportModal={() => setIsImportModalOpen(true)}
          onOpenCloudStorageModal={() => setIsCloudStorageModalOpen(true)}
          onOpenProfileModal={() => {
            setSelectedPeerProfile(null);
            setIsProfileModalOpen(true);
          }}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={toggleTheme}
          isOutlineOpen={sidebarOpen}
          onToggleOutline={() => setSidebarOpen((p) => !p)}
          activeMode={activeMode}
          onSwitchMode={(mode) => switchMode(mode)}
          syncStatus={syncStatus}
          isSaved={isSaved}
          isTypewriterMode={isTypewriterMode}
          onToggleTypewriterMode={() => setIsTypewriterMode((p) => !p)}
          isolatedCharacter={isolatedCharacter}
          onChangeIsolatedCharacter={setIsolatedCharacter}
          allScriptCharacters={allScriptCharacters}
          isScriptLocked={isScriptLocked}
          onToggleScriptLocked={() => setIsScriptLocked((p) => !p)}
          isTrackingRevisions={isTrackingRevisions}
          onToggleTrackingRevisions={() => setIsTrackingRevisions((p) => !p)}
          isSprintWidgetOpen={isSprintWidgetOpen}
          onToggleSprintWidget={() => setIsSprintWidgetOpen((p) => !p)}
          onOpenShortcutsModal={() => setIsShortcutsModalOpen(true)}
          onEnterFocusMode={() => toggleFocusMode(true)}
          onMobileSheetOpenChange={setIsMobileMenuOpen}
          systemFlags={systemFlags}
        />
        </div>
      )}

      {/* Main Studio Shell: Left Icon Rail + Collapsible Story Outline Drawer + Workspace Canvas */}
      <div className="flex-1 flex min-h-0 relative">
        {!focusMode && (
          <LeftIconRail
            activeMode={activeMode}
            onSwitchMode={(mode) => switchMode(mode)}
            currentUserRole={currentUserRole}
            isOutlineOpen={sidebarOpen}
            onToggleOutline={() => setSidebarOpen((p) => !p)}
            currentUserDisplayName={currentUser?.displayName || 'Screenwriter'}
            isTypewriterMode={isTypewriterMode}
            onToggleTypewriterMode={() => setIsTypewriterMode((p) => !p)}
            isolatedCharacter={isolatedCharacter}
            onChangeIsolatedCharacter={setIsolatedCharacter}
            allScriptCharacters={allScriptCharacters}
            isScriptLocked={isScriptLocked}
            onToggleScriptLocked={() => setIsScriptLocked((p) => !p)}
            isTrackingRevisions={isTrackingRevisions}
            onToggleTrackingRevisions={() => setIsTrackingRevisions((p) => !p)}
            showRevisionMarks={showRevisionMarks}
            onToggleShowRevisionMarks={setShowRevisionMarks}
            isSprintWidgetOpen={isSprintWidgetOpen}
            onToggleSprintWidget={() => setIsSprintWidgetOpen((p) => !p)}
            onOpenShortcutsModal={() => setIsShortcutsModalOpen(true)}
            onOpenTour={() => setIsTourOpen(true)}
            theme={theme}
            onToggleTheme={toggleTheme}
            allowShare={currentUserRole === 'owner' && systemFlags.enable_realtime_collab}
            onOpenShareModal={() => setIsShareModalOpen(true)}
            collaboratorsCount={effectivePresencePeers.length}
            onOpenNotes={() => setIsNotesPanelOpen(true)}
            notesCount={notes.filter((n) => !n.resolved).length}
            onOpenTitleModal={() => setIsTitleModalOpen(true)}
            onOpenRevisionsDrawer={() => setIsWorkingCopyReviewOpen(true)}
            hasExistingTakes={sceneTakes.length > 0}
            hasCollaborators={collaborators.length > 0 || effectivePresencePeers.length > 0}
            onEnterFocusMode={() => toggleFocusMode(true)}
            syncStatus={syncStatus}
            isSaved={isSaved}
            systemFlags={systemFlags}
          />
        )}

        {/* Story Outline Backdrop */}
        {effectiveSidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="no-print fixed inset-0 top-[calc(var(--studio-banner-height,0px)+2.75rem)] bg-light-on-surface/20 dark:bg-black/50 z-[45] md:hidden"
          />
        )}

        {/* Collapsible Left Drawer: Story Outline Only (Slides out behind/beside the constant icon rail) */}
        <aside
          id="left-drawer"
          data-tour="sidebar"
          aria-label="Story Outline"
          aria-hidden={!effectiveSidebarOpen}
          className={`no-print fixed top-[calc(var(--studio-banner-height,0px)+2.75rem)] bottom-0 md:bottom-7 left-0 md:left-12 z-20 max-md:z-50 w-72 sm:w-64 max-w-[90vw] sm:max-w-[85vw] bg-light-surface-container-low dark:bg-dark-surface-container-low border-r border-light-outline-variant dark:border-dark-outline-variant flex flex-col p-3 gap-3 shadow-lg transition-all duration-150 ease-out ${
            effectiveSidebarOpen
              ? 'translate-x-0 opacity-100 pointer-events-auto visible'
              : '-translate-x-full sm:-translate-x-2 opacity-0 pointer-events-none invisible'
          }`}
        >
          <div className="flex-1 min-h-0 overflow-hidden">
            <SceneNavigator
              scenes={scenes}
              sceneTakes={sceneTakes}
              onSelectScene={(id) => { scrollToScene(id); if (window.matchMedia('(max-width: 767px)').matches) setSidebarOpen(false); }}
              onAddScene={handleAddScene}
              onDeleteScene={handleDeleteScene}
              onExportSelectedScenes={handleExportSelectedScenes}
              onCloseDrawer={() => setSidebarOpen(false)}
              currentUserRole={currentUserRole}
              onOpenTakes={currentUserRole === 'owner' ? handleOpenSceneTakes : undefined}
              selectedActId={selectedActId}
              onSelectAct={setSelectedActId}
              folders={sceneFolders}
              onFoldersChange={handleUpdateSceneFolders}
              sceneFolderMap={sceneFolderMap}
              onFolderMapChange={handleUpdateSceneFolderMap}
            />
          </div>

          {canEditTitlePage(currentUserRole) && (
          <div className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant shrink-0">
            <button
              id="outline-title-page-link"
              type="button"
              onClick={() => setIsTitleModalOpen(true)}
              className="w-full text-left px-2 py-1 rounded hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
              title="Click to configure screenplay title page & author metadata"
            >
              <span>Edit Title Page metadata…</span>
              <span className="sr-only">PROJECT METADATA</span>
            </button>
          </div>
          )}
        </aside>

        {/* Main Studio Viewport */}
        <main
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDropFile}
          className="flex-1 flex flex-col min-w-0 min-h-0 bg-light-surface-container dark:bg-dark-surface overflow-hidden relative"
        >
          {/* Workspace Canvas Area */}
          <div
            data-testid="workspace-desk"
            onScroll={handleWorkspaceScroll}
            onMouseMove={(e) => {
              if (focusMode) return;
              if (e.clientY < 85 && (!isHeaderVisible || !isToolbarVisible)) {
                setIsHeaderVisible(true);
                setIsToolbarVisible(true);
              }
            }}
            onDoubleClick={(e) => {
              if (activeMode === 'screenplay' && shouldToggleFocusModeOnDoubleClick(e.target)) {
                toggleFocusMode();
              }
            }}
            className={`flex-1 overflow-y-auto max-md:overflow-x-hidden flex justify-center transition-colors duration-300 ${
              focusMode
                ? 'bg-light-surface-container dark:bg-dark-surface px-2 sm:px-4 py-10 sm:py-14'
                : activeMode === 'screenplay'
                ? 'bg-light-surface-container dark:bg-dark-surface px-2 pt-2 pb-24 sm:p-8'
                : 'bg-light-surface-container dark:bg-dark-surface'
            }`}
          >
            {focusMode && (
              <button
                type="button"
                data-floating-ui="true"
                data-testid="exit-focus-mode"
                onClick={() => toggleFocusMode(false)}
                title="Exit Distraction-Free Fullscreen (Esc, Alt+F, or double-click outside paper)"
                className="no-print fixed top-[calc(var(--studio-banner-height,0px)+1rem)] right-5 z-50 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm shadow-md hover:border-light-primary dark:hover:border-dark-primary opacity-60 hover:opacity-100 focus:opacity-100 transition-all"
              >
                <Minimize2 className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                <span>Exit Focus</span>
                <kbd className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant ml-0.5">Esc</kbd>
              </button>
            )}

            {/* Right-Side Translucent Script Notes Margin Pill (hidden for readers) */}
            {!focusMode && activeMode === 'screenplay' && !isNotesPanelOpen && canAddNotes(currentUserRole) && (
              <button
                id="toggle-right-sidebar"
                type="button"
                onClick={() => setIsNotesPanelOpen(true)}
                aria-label={`Open Script Notes (${notes.filter((n) => !n.resolved).length})`}
                aria-expanded={isNotesPanelOpen}
                title="Toggle Comments & Production Feedback (Alt+N)"
                className="no-print hidden md:inline-flex fixed right-4 sm:right-5 top-[calc(var(--studio-banner-height,0px)+3.5rem)] sm:top-[calc(var(--studio-banner-height,0px)+4rem)] z-20 items-center gap-1.5 px-3 py-1.5 rounded-full bg-light-surface-container-lowest/85 dark:bg-dark-surface-container-low/85 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface shadow-sm hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change"
              >
                <span className="material-symbols-outlined text-light-primary dark:text-dark-primary" style={{ fontSize: 16 }} aria-hidden="true">
                  sticky_note_2
                </span>
                <span className="font-label text-label-sm">Notes</span>
                <span className="px-1.5 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm tabular-nums">
                  {notes.filter((n) => !n.resolved).length}
                </span>
              </button>
            )}

            {activeMode === 'screenplay' && !shouldMountEditor && authToken && documentId && (
              <div role="status" className="w-full max-w-[8.5in] min-h-[50vh] flex flex-col items-center justify-center gap-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Loader2 className="w-5 h-5 animate-spin text-light-primary dark:text-dark-primary" />
                <span>Preparing collaborative screenplay…</span>
              </div>
            )}

          {activeMode === 'screenplay' && shouldMountEditor && authToken && currentUserRole === 'co-writer' ? (
            <CollaboratorWorkingCopy key={`${documentId}-${currentUser.id}`} documentId={documentId}
              user={{ id: currentUser.id, displayName: currentUser.displayName, color: currentUser.color }}
              authHeaders={authHeaders} metadata={titleMetadata} zoomHost={zoomHost} />
          ) : activeMode === 'screenplay' && shouldMountEditor && (
            <ScreenplayEditor
              zoomHost={zoomHost}
              key={`${documentId}_${collabProvider ? "collab" : "standalone"}`}
              documentId={documentId}
              initialContent={scriptHtml}
              collaborativeContentRevision={collaborativeContentRevision}
              ydoc={currentUserRole === 'owner' ? ydoc : null}
              collabProvider={currentUserRole === 'owner' ? collabProvider : null}
              currentUser={{
                id: currentUser.id,
                displayName: currentUser.displayName,
                name: currentUser.displayName,
                color: currentUser.color || (currentUserRole === 'owner' ? '#f59e0b' : '#3b82f6'),
              }}
              onUpdate={handleEditorUpdate}
              onEditorReady={(editor) => setEditorInstance(editor)}
              metadata={titleMetadata}
              isTrackingRevisions={systemFlags.enable_production_revisions ? isTrackingRevisions : false}
              showRevisionMarks={systemFlags.enable_production_revisions ? showRevisionMarks : false}
              activeRevisionColor={activeRevisionColor}
              isScriptLocked={systemFlags.enable_production_revisions ? isScriptLocked : false}
              isTypewriterMode={isTypewriterMode}
              isolatedCharacter={isolatedCharacter}
              currentUserRole={currentUserRole}
              collabMode={collabMode}
              onOpenCollaborativeTakes={currentUserRole === 'owner' ? handleOpenRevisionsDrawer : undefined}
              notes={notes}
              presencePeers={presencePeers}
              onCursorPositionChange={(info) => {
                if (info.sceneHeading) setActiveCursorHeading(info.sceneHeading);
                if (info.blockTextSnippet) setActiveCursorSnippet(info.blockTextSnippet);
              }}
              onAddNoteFromSelection={(selectedText, commentText, category) => handleAddNote(category, commentText, undefined, selectedText)}
              onOpenSceneTakesForBlock={currentUserRole === 'owner' ? handleOpenSceneTakesForBlockText : undefined}
              onPageChange={(page, totalPages) => {
                setCurrentPage(page);
                if (totalPages) setDocumentTotalPages(totalPages);
              }}
              selectedActId={selectedActId}
              sceneFolderMap={sceneFolderMap}
              folders={sceneFolders}
              onClearActFilter={() => setSelectedActId(null)}
              isToolbarVisible={isToolbarVisible && !focusMode}
              isHeaderVisible={isHeaderVisible && !focusMode}
              isSidebarOpen={effectiveSidebarOpen}
              isFocusMode={focusMode}
              onShowHeader={() => {
                if (focusModeRef.current) return;
                setIsHeaderVisible(true);
                setIsToolbarVisible(true);
              }}
            />
          )}

          {activeMode === 'beats' && systemFlags.enable_beat_board && (
            <BeatBoard
              scenes={scenes}
              onOpenScene={scrollToScene}
              onAddScene={handleAddScene}
              onDeleteScene={handleDeleteScene}
              onReorderScenes={handleReorderScenes}
              currentUserRole={currentUserRole}
              onOpenTakes={currentUserRole === 'owner' ? handleOpenSceneTakes : undefined}
              beatSummaries={beatSummaries}
              onUpdateBeatSummary={handleUpdateBeatSummary}
              beatGraphPositions={beatGraphPositions}
              onUpdateBeatGraphPositions={handleUpdateBeatGraphPositions}
              beatGraphEdges={beatGraphEdges}
              onUpdateBeatGraphEdges={handleUpdateBeatGraphEdges}
              folders={sceneFolders}
              sceneFolderMap={sceneFolderMap}
            />
          )}

          {activeMode === 'fountain' && systemFlags.enable_fountain_source_view && (
            <FountainView
              fountainText={fountainText}
              onChange={(newText) => {
                setFountainText(newText);
                setIsSaved(false);
              }}
            />
          )}

          {activeMode === 'reports' && systemFlags.enable_production_reports && (
            <ProductionReports
              contentHtml={scriptHtml}
              onNavigateToScene={(sceneNum) => {
                if (sceneNum > 0) {
                  scrollToScene(sceneNum - 1);
                }
              }}
            />
          )}

          {activeMode === 'writers-room' && systemFlags.enable_writers_room && (
            <WritersRoom
              projectTitle={titleMetadata.title}
              data={writersRoom}
              onChange={handleUpdateWritersRoom}
              scriptHtml={scriptHtml}
              currentUserRole={currentUserRole}
              isImported={isImportedProject}
              folders={sceneFolders}
              scriptWordCount={metrics.words}
              scriptEstimatedPages={metrics.estimatedPages}
              onJumpToScene={(sceneIdx) => scrollToScene(sceneIdx)}
              onIsolateCharacter={(charName) => {
                setIsolatedCharacter(charName);
                setActiveMode('screenplay');
              }}
              activeTab={writersRoomTab}
              onTabChange={setWritersRoomTab}
            />
          )}
          </div>

          {/* Studio Status Bar (28px, h-7) */}
          {!focusMode && (
            <StudioFooter
              activeMode={activeMode}
              setZoomHost={setZoomHost}
              currentPage={currentPage}
              totalPages={documentTotalPages || metrics.estimatedPages}
              scenesCount={scenes.length}
              wordCount={metrics.words}
              estimatedMinutes={metrics.estimatedPages}
              isTypewriterMode={isTypewriterMode}
              onDisableTypewriterMode={() => setIsTypewriterMode(false)}
              isolatedCharacter={isolatedCharacter}
              onClearIsolatedCharacter={() => setIsolatedCharacter(null)}
              isScriptLocked={isScriptLocked}
              onUnlockScript={() => setIsScriptLocked(false)}
              localSaveNotification={localSaveNotification}
              syncStatus={syncStatus}
              isSaved={isSaved}
              authToken={authToken}
              onEnterFocusMode={() => toggleFocusMode(true)}
              focusToggleSlot={
                <button
                  type="button"
                  data-testid="focus-mode-toggle"
                  onClick={() => toggleFocusMode(true)}
                  className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
                  title="Distraction-Free Fullscreen Mode (Alt+F or double-click outside paper)"
                >
                  <span>Focus</span>
                </button>
              }
            />
          )}
        </main>
      </div>

      {earlyAccessWelcomeName && (
        <aside role="status" className="no-print fixed top-5 right-5 z-50 w-80 max-w-[calc(100vw-2.5rem)] rounded-xl border border-[#B45309]/30 bg-[#FAF8F3] p-5 text-[#1B2A3D] shadow-xl">
          <h2 className="font-semibold">Welcome to OpenScript, {earlyAccessWelcomeName}!</h2>
          <p className="mt-2 text-sm">Your early access has been approved. Your writing studio is ready to explore.</p>
          <button type="button" className="mt-4 rounded-lg bg-[#1B2A3D] px-4 py-2 text-sm text-white" onClick={() => setEarlyAccessWelcomeName(null)}>Get started</button>
        </aside>
      )}
      {/* Local Disk Save Notification Toast */}
      {localSaveNotification && (
        <aside
          aria-label="Local disk save notification"
          className="no-print fixed bottom-12 right-5 z-50 bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface px-4 py-2 rounded-md shadow-lg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-success" />
          <div className="font-label text-label-sm">
            <span>Saved to Local Disk: {localSaveNotification}</span>
          </div>
        </aside>
      )}

      {/* Title Page Modal */}
      <TitlePageModal
        isOpen={isTitleModalOpen}
        onClose={() => {
          setIsTitleModalOpen(false);
          const cleanAuthor = normalizeAuthorName(titleMetadata.author);
          const cleanedMetadata = {
            ...titleMetadata,
            title: titleMetadata.title.trim() || 'Untitled Screenplay',
            author: cleanAuthor,
          };
          setTitleMetadata(cleanedMetadata);
          try {
            if (documentId) {
              localStorage.setItem('openscript_title_metadata_' + documentId, JSON.stringify(cleanedMetadata));
            }
          } catch {}
          isDirtyRef.current = true;
          setIsSaved(false);
          saveCurrentProject();
          const token = localStorage.getItem('openscript_auth_token');
          if (token && documentId) {
            const patchBody: Record<string, string> = {};
            if (!isPlaceholderTitle(cleanedMetadata.title)) {
              patchBody.name = cleanedMetadata.title;
            }
            if (cleanAuthor) {
              patchBody.description = cleanAuthor;
            }
            const patchPromise = Object.keys(patchBody).length > 0
              ? fetch(`/api/v1/projects/${documentId}`, {
                  method: 'PATCH',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify(patchBody),
                }).catch(() => null)
              : Promise.resolve(null);
            patchPromise.finally(() => {
              flushDocumentToServer(documentId, cleanedMetadata);
            });
          }
        }}
        metadata={titleMetadata}
        onChange={setTitleMetadata}
      />

      {/* Concurrency Conflict Resolution Modal with Zero-Data-Loss Safety */}
      <ConflictModal
        isOpen={conflictModalOpen}
        localRevisionNumber={revisionNumber}
        serverRevisionNumber={serverRevision}
        localContentPreview={fountainText}
        serverContentPreview={serverContent}
        serverUpdatedAt={serverUpdatedAt}
        onClose={() => setConflictModalOpen(false)}
        onSmartMerge={async (mergedText) => {
          isResolvingConflictRef.current = true;
          createSafetyBackup(documentId, titleMetadata.title, fountainText, scriptHtml, revisionNumber, 'conflict_overwrite');

          const nextRev = serverRevision || revisionNumber;
          const blocks = parseFountain(mergedText);
          const html = blocksToHtml(blocks);

          setFountainText(mergedText);
          setScriptHtml(html);
          if (editorInstance) {
            editorInstance.commands.setContent(html);
          }
          setRevisionNumber(nextRev);
          localStorage.setItem(`openscript_rev_${documentId}`, String(nextRev));
          setConflictModalOpen(false);

          try {
            const docPayload = {
              schemaVersion: 2,
              id: documentId,
              projectId: documentId || getActiveProjectId(),
              revisionNumber: nextRev,
              metadata: {
                title: titleMetadata.title,
                credit: titleMetadata.credit,
                authors: [titleMetadata.author],
                draftLabel: titleMetadata.draftLabel,
                draftColor: activeRevisionColor,
                isLocked: isScriptLocked,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              content: blocks,
            };

            const res = await fetch(`/api/v1/documents/${documentId}`, {
              method: 'PATCH',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                revisionNumber: nextRev,
                content: docPayload,
                title: titleMetadata.title,
              }),
            });

            if (res.ok) {
              const data = await res.json();
              if (data.newRevisionNumber) {
                setRevisionNumber(data.newRevisionNumber);
                localStorage.setItem(`openscript_rev_${documentId}`, String(data.newRevisionNumber));
              }
            }
          } catch {} finally {
            setTimeout(() => { isResolvingConflictRef.current = false; }, 1000);
          }
        }}
        onForkDraft={() => {
          isResolvingConflictRef.current = true;
          const forkTitle = `${titleMetadata.title} (Local Fork - Rev ${revisionNumber})`;
          createProject(forkTitle, titleMetadata.author, 'blank');
          createSafetyBackup(documentId, forkTitle, fountainText, scriptHtml, revisionNumber, 'manual_fork');

          if (serverContent) {
            const blocks = parseFountain(serverContent);
            const html = blocksToHtml(blocks);
            setFountainText(serverContent);
            setScriptHtml(html);
            if (editorInstance) {
              editorInstance.commands.setContent(html);
            }
          }
          if (serverRevision) {
            setRevisionNumber(serverRevision);
            localStorage.setItem(`openscript_rev_${documentId}`, String(serverRevision));
          }
          setConflictModalOpen(false);
          setLocalSaveNotification('Local edits saved as a new draft in Dashboard! Server version loaded.');
          setTimeout(() => { isResolvingConflictRef.current = false; }, 1000);
        }}
        onReloadServer={() => {
          isResolvingConflictRef.current = true;
          createSafetyBackup(documentId, titleMetadata.title, fountainText, scriptHtml, revisionNumber, 'server_reload');

          if (serverContent) {
            const blocks = parseFountain(serverContent);
            const html = blocksToHtml(blocks);
            setFountainText(serverContent);
            setScriptHtml(html);
            if (editorInstance) {
              editorInstance.commands.setContent(html);
            }
          }
          if (serverRevision) {
            setRevisionNumber(serverRevision);
            localStorage.setItem(`openscript_rev_${documentId}`, String(serverRevision));
          }
          setConflictModalOpen(false);
          setTimeout(() => { isResolvingConflictRef.current = false; }, 1000);
        }}
        onOverwrite={async () => {
          isResolvingConflictRef.current = true;
          createSafetyBackup(documentId, titleMetadata.title, fountainText, scriptHtml, revisionNumber, 'conflict_overwrite');

          const targetRev = serverRevision || revisionNumber;
          setRevisionNumber(targetRev);
          localStorage.setItem(`openscript_rev_${documentId}`, String(targetRev));
          setConflictModalOpen(false);

          try {
            const blocks = parseFountain(fountainText);
            const docPayload = {
              schemaVersion: 2,
              id: documentId,
              projectId: documentId || getActiveProjectId(),
              revisionNumber: targetRev,
              metadata: {
                title: titleMetadata.title,
                credit: titleMetadata.credit,
                authors: [titleMetadata.author],
                draftLabel: titleMetadata.draftLabel,
                draftColor: activeRevisionColor,
                isLocked: isScriptLocked,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              content: blocks,
            };

            const res = await fetch(`/api/v1/documents/${documentId}`, {
              method: 'PATCH',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                revisionNumber: targetRev,
                content: docPayload,
                title: titleMetadata.title,
              }),
            });

            if (res.ok) {
              const data = await res.json();
              if (data.newRevisionNumber) {
                setRevisionNumber(data.newRevisionNumber);
                localStorage.setItem(`openscript_rev_${documentId}`, String(data.newRevisionNumber));
              }
            }
          } catch {} finally {
            setTimeout(() => { isResolvingConflictRef.current = false; }, 1000);
          }
        }}
      />

      {/* Sprint Stopwatch & Writing Goals Widget (Section 7) */}
      <SprintWidget
        isOpen={isSprintWidgetOpen && !focusMode}
        onClose={() => setIsSprintWidgetOpen(false)}
        currentWordCount={metrics.words}
      />

      {/* Phase 3 ScriptNotes Flyout Panel */}
      <ScriptNotesPanel
        isOpen={isNotesPanelOpen && !focusMode && canAddNotes(currentUserRole)}
        onClose={() => setIsNotesPanelOpen(false)}
        notes={notes}
        onAddNote={handleAddNote}
        onAddReply={handleAddReply}
        onToggleResolve={handleToggleResolve}
        onDeleteNote={handleDeleteNote}
        canEdit={currentUserRole !== 'reader'}
      />

      {/* Word-Grade Real-Time Collaboration & Sharing Sidebar */}
      {systemFlags.enable_realtime_collab && (
      <WordShareSidebar
        isOpen={isShareModalOpen && !focusMode}
        onClose={() => setIsShareModalOpen(false)}
        collaborators={collaborators}
        awarenessPeers={awarenessPeers}
        onInviteCollaborator={handleInviteCollaborator}
        onResendInvite={handleResendInvite}
        onUpdateRole={handleUpdateCollaboratorRole}
        onRemoveCollaborator={handleRemoveCollaborator}
        currentUserRole={currentUserRole}
        documentTitle={titleMetadata.title}
        documentId={documentId}
        collabMode={collabMode}
      />
      )}

      {currentUserRole === 'owner' && <WorkingCopyReview open={isWorkingCopyReviewOpen} documentId={documentId}
        authHeaders={authHeaders} onClose={() => setIsWorkingCopyReviewOpen(false)}
        onLegacyTakes={() => { setIsWorkingCopyReviewOpen(false); handleOpenRevisionsDrawer(); }}
        onGoToScene={(sid) => {
          const range = editorInstance && !editorInstance.isDestroyed ? findSceneRangeInDoc(editorInstance.state.doc, sid) : null;
          if (range) editorInstance.chain().focus().setTextSelection(range.from + 1).scrollIntoView().run();
          setIsWorkingCopyReviewOpen(false);
        }}
        onMerged={() => { void (async () => {
          const res = await fetch(`/api/v1/documents/${documentId}`, { headers: authHeaders() });
          if (!res.ok) return;
          const { document: updated } = await res.json();
          const html = workingCopyHtml(updated.contentJson?.content || []);
          setScriptHtml(html);
          setFountainText(serializeFountain(updated.contentJson));
          setRevisionNumber(updated.revisionNumber);
          revisionNumberRef.current = updated.revisionNumber;
          if (!collabProviderRef.current && editorInstance && !editorInstance.isDestroyed) editorInstance.commands.setContent(html, false);
        })().catch(() => {}); }} />}

      {/* Previous scene revisions and rollback */}
      <SceneRevisionsDrawer
        isOpen={isSceneRevisionsDrawerOpen && currentUserRole === 'owner'}
        onClose={() => setIsSceneRevisionsDrawerOpen(false)}
        documentId={documentId}
        authHeaders={authHeaders}
        currentUserRole={currentUserRole}
        scenes={
          editorInstance && !editorInstance.isDestroyed
            ? listScenesFromDoc(editorInstance.state.doc)
            : []
        }
        selectedSceneId={selectedRevisionSceneId}
        onSelectSceneId={(sid) => setSelectedRevisionSceneId(sid)}
        getCanonicalSceneBlocks={(sid) =>
          editorInstance && !editorInstance.isDestroyed
            ? extractSceneBlocksFromDoc(editorInstance.state.doc, sid)
            : []
        }
        onApplySceneBlocks={(sid, blocks) => {
          if (editorInstance && !editorInstance.isDestroyed) {
            applySceneBlocksAtomically(editorInstance, sid, blocks);
          }
        }}
      />

      {/* Keyboard Shortcuts Cheatsheet Modal */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      {/* Universal Screenplay Import Modal (Final Draft, Scrivener, Highland, Text) */}
      <ImportModal
        isOpen={isImportModalOpen}
        onClose={() => {
          setIsImportModalOpen(false);
          setDroppedImportFile(null);
          setDroppedFolderEntry(null);
        }}
        onImportScreenplay={handleApplyImportedScreenplay}
        droppedFile={droppedImportFile}
        droppedFolderEntry={droppedFolderEntry}
      />

      {/* Universal Screenplay Export Modal */}
      <ExportModal
        projectId={documentId}
        isOpen={isExportModalOpen && canExportScript(currentUserRole)}
        onClose={() => setIsExportModalOpen(false)}
        blocks={htmlToBlocks(scriptHtml)}
        metadata={titleMetadata}
        sceneTakes={sceneTakes}
        notes={notes}
        revisionNumber={revisionNumber}
        activeRevisionColor={activeRevisionColor}
        onTriggerPdfPrint={handlePrintPdf}
        selectedActId={selectedActId}
        sceneFolderMap={sceneFolderMap}
        folders={sceneFolders}
        writersRoom={writersRoom}
        enableCloudStorage={systemFlags.enable_cloud_storage_modal}
        freePdfWatermarkText={
          systemFlags.enable_tier_gates &&
          systemFlags.watermark_free_pdf &&
          !isPlatformAdminRole(currentUser?.platformRole) &&
          (!currentUser?.planTier || currentUser.planTier === 'free')
            ? 'Written in OpenScript'
            : undefined
        }
      />

            {/* Interactive On-Screen Spotlight Tour */}
      <InteractiveTour
        isOpen={isTourOpen}
        onClose={() => {
          localStorage.setItem('openscript_seen_guide_tour', 'true');
          if (currentUser?.id || currentUser?.email) {
            localStorage.setItem(`openscript_tour_seen_${currentUser.id || currentUser.email}`, 'true');
          }
          setIsTourOpen(false);
        }}
      />

      {/* Cloud Storage & Automated Snapshots Modal */}
      {systemFlags.enable_cloud_storage_modal && (
      <CloudStorageModal
        isOpen={isCloudStorageModalOpen}
        onClose={() => setIsCloudStorageModalOpen(false)}
        projectId={getActiveProjectId()}
        blocks={htmlToBlocks(scriptHtml)}
        metadata={titleMetadata}
        sceneTakes={sceneTakes}
        notes={notes}
        revisionNumber={revisionNumber}
        activeRevisionColor={activeRevisionColor}
      />
      )}

      {/* Scene Takes & Alternate Drafts Modal */}
      <SceneTakesModal
        isOpen={isSceneTakesModalOpen && currentUserRole === 'owner'}
        onClose={() => setIsSceneTakesModalOpen(false)}
        scene={selectedSceneForTakes}
        takes={sceneTakes}
        currentUserRole={currentUserRole}
        currentUserName={currentUser?.displayName || 'Screenwriter'}
        onFinalizeTake={handleFinalizeSceneTake}
        onProposeTake={handleProposeSceneTake}
      />

      {/* User Profile Modal */}
      <UserProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => {
          setIsProfileModalOpen(false);
          setSelectedPeerProfile(null);
        }}
        user={selectedPeerProfile || currentUser || {
          id: 'user',
          email: '',
          displayName: 'Screenwriter',
          role: 'owner',
          studio: 'OpenScript Studio',
          color: '#f59e0b',
        }}
        authToken={authToken}
        onUpdateDisplayName={handleUpdateDisplayName}
        onLogout={handleLogout}
        onOpenLogin={() => setIsAuthModalOpen(true)}
        enableMcpPat={systemFlags.enable_mcp_pat}
      />

      {/* Authentication & Login/Register Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        defaultMode={authModalMode}
        initialResetToken={authResetToken}
        allowPublicSignups={publicRuntimeConfig.allowPublicSignups}
        enableGoogleOauth={publicRuntimeConfig.enableGoogleOauth}
      />
    </div>
  );
}
