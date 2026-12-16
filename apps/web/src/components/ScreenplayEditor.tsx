import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { PaperZoomControls } from './PaperZoomControls';
import { LETTER_HEIGHT } from '../utils/paperZoom';
import StarterKit from '@tiptap/starter-kit';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCursor } from '@tiptap/extension-collaboration-cursor';
import type * as Y from 'yjs';
import { screenplayNodes, ScreenplayKeymap, ScreenplayUppercase, ScreenplayVoiceIsolator, ScreenplaySceneIdentity, ScreenplaySceneLeaseGuard, ActiveSceneLockInfo, setVoiceIsolatorCharacter, paginateScreenplay } from '@openscript/editor';
import { htmlToBlocks } from '../utils/exporter';
import { findSceneIdAtPos } from '../utils/sceneRevisionSync';
import { applyCollaborativeContentIfReady, seedCollaborativeYdocIfEmpty } from '../utils/collabHydration';
import { TitlePageMetadata } from './TitlePageModal';
import { useDismissibleMenu } from '../hooks/useDismissibleMenu';
import { Lock, Sparkles, Columns, Eye, Keyboard, MessageSquare, X, User, MapPin, ArrowRight, Camera, Clock, GitBranch } from 'lucide-react';
import { DEFAULT_STARTER_SCRIPT_HTML, DEFAULT_STARTER_TITLE } from '../utils/projectStore';
import { CollaboratorRole, ScriptNote, ScriptNoteCategory, LivePresence, canEditScreenplay, canAddNotes, isWatermarkRequired } from '@openscript/screenplay-schema';

// Soft haptic feedback helper for mobile touch interaction (Issue #33)
const triggerHaptic = (duration = 10) => {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(duration);
    } catch {
      // Ignore vibration errors if blocked by browser policy
    }
  }
};

/**
 * Determines which next block type (if any) SmartType should advance into after accepting a suggestion.
 */
export function getNextBlockAfterSmartTypeAccept(
  blockType: string | undefined,
  acceptedText: string
): 'dialogue' | 'sceneHeading' | 'action' | null {
  if (blockType === 'character') return 'dialogue';
  if (blockType === 'transition') return 'sceneHeading';
  if (blockType === 'shot') return 'action';
  // Only advance out of sceneHeading when a full Time-of-Day is completed (e.g., "INT. LAB - DAY"),
  // not after a partial prefix ("INT. ") or location stub ("INT. LAB - ").
  if (blockType === 'sceneHeading' && /\s-\s\S/.test(acceptedText)) return 'action';
  return null;
}

// Suggestion type icon helper for mobile SmartType chips (Issue #34)
const getSuggestionIcon = (type: string) => {
  switch (type) {
    case 'Character Match':
      return <User className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary shrink-0" />;
    case 'Scene Heading Prefix':
    case 'Scene Location':
      return <MapPin className="w-3.5 h-3.5 text-collab-1 shrink-0" />;
    case 'Time of Day':
      return <Clock className="w-3.5 h-3.5 text-collab-1 shrink-0" />;
    case 'Transition Match':
      return <ArrowRight className="w-3.5 h-3.5 text-success shrink-0" />;
    case 'Shot Match':
      return <Camera className="w-3.5 h-3.5 text-light-secondary dark:text-dark-secondary shrink-0" />;
    default:
      return <Sparkles className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary shrink-0" />;
  }
};

interface ScreenplayEditorProps {
  zoomHost?: HTMLDivElement | null;
  documentId?: string;
  initialContent?: string;
  collaborativeContentRevision?: number;
  ydoc?: Y.Doc | null;
  collabProvider?: any;
  currentUser?: {
    id?: string;
    displayName?: string;
    name?: string;
    color?: string;
  } | null;
  onUpdate?: (html: string, json: any) => void;
  onEditorReady?: (editor: any) => void;
  metadata?: TitlePageMetadata;
  isTrackingRevisions?: boolean;
  showRevisionMarks?: boolean;
  activeRevisionColor?: string;
  isScriptLocked?: boolean;
  isTypewriterMode?: boolean;
  isolatedCharacter?: string | null;
  currentUserRole?: CollaboratorRole;
  collabMode?: 'revisions' | 'live';
  onOpenCollaborativeTakes?: (sceneId?: string) => void;
  notes?: ScriptNote[];
  presencePeers?: LivePresence[];
  onCursorPositionChange?: (info: {
    sceneHeading?: string;
    blockType?: string;
    blockTextSnippet?: string;
  }) => void;
  onSelectBlockForNotes?: (blockId: string) => void;
  onAddNoteFromSelection?: (selectedText: string, commentText: string, category: ScriptNoteCategory) => void;
  onOpenSceneTakesForBlock?: (blockText: string) => void;
  onPageChange?: (currentPage: number, totalPages: number) => void;
  selectedActId?: string | null;
  sceneFolderMap?: Record<number, string>;
  folders?: { id: string; name: string; color: string }[];
  onClearActFilter?: () => void;
  isToolbarVisible?: boolean;
  isHeaderVisible?: boolean;
  isSidebarOpen?: boolean;
  isFocusMode?: boolean;
  onShowHeader?: () => void;
}

const DEFAULT_SCRIPT_HTML = DEFAULT_STARTER_SCRIPT_HTML;

const STANDARD_TRANSITIONS = [
  'CUT TO:',
  'FADE IN:',
  'FADE OUT.',
  'DISSOLVE TO:',
  'SMASH CUT TO:',
  'MATCH CUT TO:',
  'JUMP CUT TO:',
  'BACK TO:',
];
const STANDARD_SHOTS = [
  'WIDE SHOT',
  'CLOSE UP',
  'EXTREME CLOSE UP',
  'MEDIUM SHOT',
  'POV',
  'AERIAL SHOT',
  'TRACKING SHOT',
  'PAN TO',
];
const SLUGLINE_PREFIXES = ['INT. ', 'EXT. ', 'INT/EXT. ', 'I/E. '];
const STANDARD_TIMES = ['DAY', 'NIGHT', 'DUSK', 'DAWN', 'CONTINUOUS', 'LATER', 'SAME TIME', 'MOMENTS LATER'];

export const ScreenplayEditor: React.FC<ScreenplayEditorProps> = ({
  documentId,
  zoomHost = null,
  initialContent = DEFAULT_SCRIPT_HTML,
  collaborativeContentRevision = 0,
  onUpdate,
  onEditorReady,
  metadata,
  isTrackingRevisions = false,
  showRevisionMarks = true,
  activeRevisionColor = 'blue',
  isScriptLocked = false,
  isTypewriterMode = false,
  isolatedCharacter = null,
  currentUserRole = 'owner',
  collabMode = 'revisions',
  onOpenCollaborativeTakes,
  notes = [],
  presencePeers = [],
  onCursorPositionChange,
  onSelectBlockForNotes,
  onAddNoteFromSelection,
  onOpenSceneTakesForBlock,
  onPageChange,
  selectedActId = null,
  sceneFolderMap = {},
  folders = [],
  onClearActFilter,
  isToolbarVisible = true,
  isHeaderVisible = true,
  isSidebarOpen = true,
  isFocusMode = false,
  onShowHeader,
  ydoc = null,
  collabProvider = null,
  currentUser = null,
}) => {
  const effectiveDocId = useMemo(() => {
    if (documentId && documentId.trim()) return documentId.trim();
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem('openscript_doc_id');
      if (stored && stored.trim()) return stored.trim();
    }
    return 'default';
  }, [documentId]);

  const scrollStorageKey = `openscript_scroll_${effectiveDocId}`;
  const cursorStorageKey = `openscript_cursor_${effectiveDocId}`;

  const isRestoredRef = useRef(false);
  const userInteractedRef = useRef(false);
  const scrollSaveTimerRef = useRef<any>(null);
  const cursorSaveTimerRef = useRef<any>(null);

  const initialKnownChars = useMemo(() => {
    const chars = new Set<string>();
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(initialContent, 'text/html');
      doc.querySelectorAll('.script-character').forEach((el) => {
        const name = el.textContent?.trim().toUpperCase().replace(/\s*\(.*\)$/, '');
        if (name) chars.add(name);
      });
    } catch {}
    return Array.from(chars);
  }, [initialContent]);

  const knownCharactersRef = useRef<string[]>(initialKnownChars);
  const knownSceneHeadingsRef = useRef<string[]>([]);
  const editorRef = useRef<any>(null);
  const typingTimeoutRef = useRef<any>(null);
  const isTrackingRef = useRef(isTrackingRevisions);
  isTrackingRef.current = isTrackingRevisions;
  const activeColorRef = useRef(activeRevisionColor);
  activeColorRef.current = activeRevisionColor;
  const isTypewriterRef = useRef(isTypewriterMode);
  const currentBlockFocusTextRef = useRef<string>('');
  const currentBlockPosRef = useRef<number>(-1);

  isTypewriterRef.current = isTypewriterMode;

  const cursorStorageKeyRef = useRef(cursorStorageKey);
  cursorStorageKeyRef.current = cursorStorageKey;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const currentUserRoleRef = useRef(currentUserRole);
  currentUserRoleRef.current = currentUserRole;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const onShowHeaderRef = useRef(onShowHeader);
  onShowHeaderRef.current = onShowHeader;
  const onCursorPositionChangeRef = useRef(onCursorPositionChange);
  onCursorPositionChangeRef.current = onCursorPositionChange;

  const [activeSuggestion, setActiveSuggestion] = useState<string | null>(null);
  const [matchedSuggestions, setMatchedSuggestions] = useState<string[]>([]);
  const [suggestionCoords, setSuggestionCoords] = useState<{ top: number; left: number } | null>(null);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(0);
  const [currentSuggestionType, setCurrentSuggestionType] = useState<string>('Character Match');

  const activeSuggestionRef = useRef<string | null>(null);
  const matchedSuggestionsRef = useRef<string[]>([]);
  const selectedSuggestionIndexRef = useRef(0);
  activeSuggestionRef.current = activeSuggestion;
  matchedSuggestionsRef.current = matchedSuggestions;
  selectedSuggestionIndexRef.current = selectedSuggestionIndex;

  const showSmartTypeSuggestions = (
    view: any,
    selectionFrom: number,
    matches: string[],
    suggestionType: string
  ) => {
    matchedSuggestionsRef.current = matches;
    activeSuggestionRef.current = matches[0] ?? null;
    selectedSuggestionIndexRef.current = 0;
    setMatchedSuggestions(matches);
    setActiveSuggestion(matches[0] ?? null);
    setSelectedSuggestionIndex(0);
    setCurrentSuggestionType(suggestionType);
    try {
      const coords = view.coordsAtPos(selectionFrom);
      setSuggestionCoords({
        top: coords.bottom + 6,
        left: coords.left,
      });
    } catch {
      setSuggestionCoords(null);
    }
  };

  const clearSmartTypeSuggestions = () => {
    activeSuggestionRef.current = null;
    matchedSuggestionsRef.current = [];
    selectedSuggestionIndexRef.current = 0;
    setActiveSuggestion(null);
    setMatchedSuggestions([]);
    setSuggestionCoords(null);
    setSelectedSuggestionIndex(0);
  };

  const commitSmartTypeChoice = (view: any, chosen: string, advanceAfterAccept: boolean) => {
    const { state } = view;
    const { selection } = state;
    const blockType = selection.$from.parent?.type?.name;
    const from = selection.$from.start();
    const to = selection.$from.end();
    view.dispatch(state.tr.insertText(chosen, from, to));
    clearSmartTypeSuggestions();

    if (!advanceAfterAccept) return;

    const nextBlock = getNextBlockAfterSmartTypeAccept(blockType, chosen);
    if (nextBlock) {
      setTimeout(() => {
        const currentEditor = editorRef.current;
        if (currentEditor && !currentEditor.isDestroyed) {
          const currentSel = currentEditor.state.selection;
          currentEditor.chain().insertContentAt(currentSel.$from.end(), { type: nextBlock }).focus().run();
        }
      }, 10);
    } else if (editorRef.current && !editorRef.current.isDestroyed) {
      editorRef.current.commands.focus();
    }
  };


  // Floating Selection -> Comment trigger & Collapsible Element Dock
  const [selectedTextSnippet, setSelectedTextSnippet] = useState<string>('');
  const [selectionCoords, setSelectionCoords] = useState<{ top: number; left: number } | null>(null);
  const [isCommentInputOpen, setIsCommentInputOpen] = useState(false);
  const [inlineCommentCategory, setInlineCommentCategory] = useState<ScriptNoteCategory>('general');
  const [inlineCommentText, setInlineCommentText] = useState('');
  const [isElementPaletteOpen, setIsElementPaletteOpen] = useState(false);
  const elementDockRef = useRef<HTMLDivElement>(null);
  const paperContainerRef = useRef<HTMLDivElement>(null);

  useDismissibleMenu(
    isElementPaletteOpen,
    () => setIsElementPaletteOpen(false),
    [elementDockRef]
  );

  // Mobile Viewport & Virtual Keyboard Accessory Toolbar State (Issue #33)
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  const [viewportBottomOffset, setViewportBottomOffset] = useState<number>(0);

  const scrollActiveLineIntoView = useCallback(() => {
    const currentEditor = editorRef.current;
    if (!currentEditor || currentEditor.isDestroyed) return;
    try {
      const { state, view } = currentEditor;
      const { from } = state.selection;
      const coords = view.coordsAtPos(from);

      const toolbarHeight = 64;
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      const visibleHeight = vv ? (vv.offsetTop + vv.height) : window.innerHeight;
      const effectiveBottom = visibleHeight - toolbarHeight;

      if (coords.bottom > effectiveBottom) {
        const overflowDistance = coords.bottom - effectiveBottom + 32;
        const scrollContainer = paperContainerRef.current?.closest('.overflow-y-auto') || window;
        if (scrollContainer === window) {
          window.scrollBy({ top: overflowDistance, behavior: 'smooth' });
        } else {
          (scrollContainer as HTMLElement).scrollBy({ top: overflowDistance, behavior: 'smooth' });
        }
      } else if (coords.top < 64) {
        const overflowTop = 64 - coords.top + 20;
        const scrollContainer = paperContainerRef.current?.closest('.overflow-y-auto') || window;
        if (scrollContainer === window) {
          window.scrollBy({ top: -overflowTop, behavior: 'smooth' });
        } else {
          (scrollContainer as HTMLElement).scrollBy({ top: -overflowTop, behavior: 'smooth' });
        }
      }
    } catch {
      try {
        currentEditor.commands.scrollIntoView();
      } catch {}
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);

    const vv = window.visualViewport;
    const handleViewportChange = () => {
      if (!vv) return;
      const keyboardHeight = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      setViewportBottomOffset(keyboardHeight);
      if (keyboardHeight > 100) {
        setTimeout(scrollActiveLineIntoView, 120);
      }
    };

    if (vv) {
      vv.addEventListener('resize', handleViewportChange);
      vv.addEventListener('scroll', handleViewportChange);
    }

    return () => {
      window.removeEventListener('resize', checkMobile);
      if (vv) {
        vv.removeEventListener('resize', handleViewportChange);
        vv.removeEventListener('scroll', handleViewportChange);
      }
    };
  }, [scrollActiveLineIntoView]);

  useEffect(() => {
    const handleSelectionChange = () => {
      if (isCommentInputOpen) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectionCoords(null);
        setSelectedTextSnippet('');
        return;
      }

      const text = sel.toString().trim();
      if (!text || text.length === 0) {
        setSelectionCoords(null);
        setSelectedTextSnippet('');
        return;
      }

      if (paperContainerRef.current && paperContainerRef.current.contains(sel.anchorNode)) {
        try {
          const range = sel.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            setSelectionCoords({
              top: Math.max(10, rect.top - 44),
              left: Math.max(20, rect.left + rect.width / 2),
            });
            setSelectedTextSnippet(text);
          }
        } catch {
          setSelectionCoords(null);
        }
      } else {
        setSelectionCoords(null);
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [isCommentInputOpen]);

  const handlePostInlineNote = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inlineCommentText.trim()) return;
    if (onAddNoteFromSelection) {
      onAddNoteFromSelection(selectedTextSnippet, inlineCommentText.trim(), inlineCommentCategory);
    }
    setInlineCommentText('');
    setIsCommentInputOpen(false);
    setSelectionCoords(null);
    window.getSelection()?.removeAllRanges();
  };


  const knownLocationsRef = useRef<string[]>([]);

  const checkSmartType = (currentEditor: any) => {
    if (!currentEditor || currentEditor.isDestroyed) return;
    const { state, view } = currentEditor;
    const { selection } = state;
    const block = selection.$from.parent;
    const blockType = block?.type?.name;
    const text = block?.textContent?.trim() || '';

    if (blockType === 'character' && text.length > 0) {
      const matches = knownCharactersRef.current.filter((c) =>
        c.toLowerCase().startsWith(text.toLowerCase()) && c.toLowerCase() !== text.toLowerCase()
      );
      if (matches.length > 0) {
        showSmartTypeSuggestions(view, selection.from, matches, 'Character Match');
        return;
      }
    } else if (blockType === 'transition' && text.length > 0) {
      const matches = STANDARD_TRANSITIONS.filter((t) =>
        t.toLowerCase().startsWith(text.toLowerCase()) && t.toLowerCase() !== text.toLowerCase()
      );
      if (matches.length > 0) {
        showSmartTypeSuggestions(view, selection.from, matches, 'Transition Match');
        return;
      }
    } else if (blockType === 'shot' && text.length > 0) {
      const matches = STANDARD_SHOTS.filter((s) =>
        s.toLowerCase().startsWith(text.toLowerCase()) && s.toLowerCase() !== text.toLowerCase()
      );
      if (matches.length > 0) {
        showSmartTypeSuggestions(view, selection.from, matches, 'Shot Match');
        return;
      }
    } else if (blockType === 'sceneHeading' && text.length > 0) {
      const matchingPrefix = SLUGLINE_PREFIXES.find((p) => text.toUpperCase().startsWith(p.toUpperCase()));

      if (!matchingPrefix) {
        const prefixMatches = SLUGLINE_PREFIXES.filter((p) =>
          p.toLowerCase().startsWith(text.toLowerCase()) && p.trim().toLowerCase() !== text.toLowerCase()
        );
        if (prefixMatches.length > 0) {
          showSmartTypeSuggestions(view, selection.from, prefixMatches, 'Scene Heading Prefix');
          return;
        }
      } else {
        const remainder = text.slice(matchingPrefix.length);
        if (remainder.includes(' - ')) {
          const dashIdx = remainder.indexOf(' - ');
          const loc = remainder.slice(0, dashIdx).trim();
          const timeQuery = remainder.slice(dashIdx + 3).trim();
          const timeMatches = STANDARD_TIMES.filter((t) =>
            t.toLowerCase().startsWith(timeQuery.toLowerCase()) && t.toLowerCase() !== timeQuery.toLowerCase()
          ).map((t) => `${matchingPrefix}${loc} - ${t}`);

          if (timeMatches.length > 0) {
            showSmartTypeSuggestions(view, selection.from, timeMatches, 'Time of Day');
            return;
          }
        } else if (remainder.trim().length > 0) {
          const locQuery = remainder.trim();
          const locMatches = knownLocationsRef.current
            .filter((l) => l.toLowerCase().startsWith(locQuery.toLowerCase()) && l.toLowerCase() !== locQuery.toLowerCase())
            .map((l) => `${matchingPrefix}${l} - `);

          if (locMatches.length > 0) {
            showSmartTypeSuggestions(view, selection.from, locMatches, 'Scene Location');
            return;
          }
        }
      }
    }

    clearSmartTypeSuggestions();
  };

  const isCollabActive = Boolean(ydoc && collabProvider);
  const [isCollabSynced, setIsCollabSynced] = useState(Boolean(collabProvider?.isSynced));

  useEffect(() => {
    setIsCollabSynced(Boolean(collabProvider?.isSynced));
    if (!isCollabActive || !collabProvider) return;
    const handleSynced = () => setIsCollabSynced(true);
    const handleStatus = (data: any) => {
      const status = typeof data === 'string' ? data : data?.status;
      if (status !== 'connected') setIsCollabSynced(false);
      else setIsCollabSynced(Boolean(collabProvider.isSynced));
    };
    const handleClose = () => setIsCollabSynced(false);
    collabProvider.on?.('synced', handleSynced);
    collabProvider.on?.('status', handleStatus);
    collabProvider.on?.('close', handleClose);
    return () => {
      try {
        collabProvider.off?.('synced', handleSynced);
        collabProvider.off?.('status', handleStatus);
        collabProvider.off?.('close', handleClose);
      } catch {}
    };
  }, [collabProvider, isCollabActive]);

  const editorExtensions = useMemo(() => {
    const exts = [
      StarterKit.configure({
        blockquote: false,
        codeBlock: false,
        heading: false,
        history: isCollabActive ? false : undefined,
      }),
      ...screenplayNodes,
      ScreenplayKeymap,
      ScreenplayUppercase,
      ScreenplaySceneIdentity,
      ScreenplaySceneLeaseGuard.configure({
        isEnabled: () => collabModeRef.current === 'live',
        getCurrentUserId: () => currentUserIdRef.current,
        getLockForScene: (sceneId: string) => {
          const provider = collabProviderForLeaseRef.current;
          if (!provider?.awareness) return null;
          const now = Date.now();
          const states = provider.awareness.getStates();
          const localClientId = provider.awareness.clientID;
          let found: ActiveSceneLockInfo | null = null;
          states.forEach((state: any, clientId: number) => {
            if (found || clientId === localClientId) return;
            const active = state?.activeScene;
            if (
              active &&
              active.sceneId === sceneId &&
              active.userId &&
              active.userId !== currentUserIdRef.current &&
              typeof active.lastTypedAt === 'number' &&
              now - active.lastTypedAt < 3000
            ) {
              found = {
                sceneId,
                holderUserId: active.userId,
                holderDisplayName: active.displayName || 'Collaborator',
              };
            }
          });
          return found;
        },
        onBlockedEdit: (lock: ActiveSceneLockInfo) => {
          setBlockedSceneLock(lock);
        },
      }),
      ScreenplayVoiceIsolator.configure({ isolatedCharacter }),
    ];

    if (ydoc && collabProvider) {
      exts.push(
        Collaboration.configure({
          document: ydoc,
          field: 'default',
        }) as any
      );
      exts.push(
        CollaborationCursor.configure({
          provider: collabProvider,
          user: {
            userId: currentUser?.id,
            name: currentUser?.displayName && currentUser?.displayName !== 'Screenwriter' ? currentUser.displayName : (currentUserRole === 'owner' ? (currentUser?.displayName || currentUser?.name || 'Screenwriter') : (currentUser?.displayName || currentUser?.name || 'Co-Writer')),
            color: currentUser?.color || (currentUserRole === 'owner' ? '#f59e0b' : '#ec4899'),
            role: currentUserRole || 'co-writer',
          },
          render(user: any) {
            const cursor = document.createElement('span');
            cursor.classList.add('collaboration-cursor__caret');
            cursor.classList.add('ProseMirror-yjs-cursor');
            const userColor = user.color || '#3b82f6';
            cursor.style.color = userColor;
            cursor.style.borderLeft = `2.5px solid ${userColor}`;
            cursor.style.borderLeftColor = userColor;
            
            const label = document.createElement('div');
            label.classList.add('collaboration-cursor__label');
            label.style.backgroundColor = userColor;

            // Microsoft Word Avatar Icon (Person silhouette)
            const icon = document.createElement('span');
            icon.classList.add('collaboration-cursor__icon');
            icon.innerHTML = `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" style="display:inline-block;vertical-align:middle;"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;
            label.appendChild(icon);

            // Collaborator Display Name
            const nameSpan = document.createElement('span');
            nameSpan.textContent = user.name || 'Collaborator';
            label.appendChild(nameSpan);

            // Active Typing Indicator
            if (user.isTyping) {
              const typingIndicator = document.createElement('span');
              typingIndicator.classList.add('collaboration-cursor__typing');
              typingIndicator.textContent = ' Γ£ì∩╕Å typing...';
              label.appendChild(typingIndicator);
            }

            cursor.appendChild(label);

            // Zero-width non-breaking space guarantees inline span doesn't collapse in browser layout
            const nonbreakingSpace = document.createTextNode('\u2060');
            cursor.appendChild(nonbreakingSpace);

            return cursor;
          },
        }) as any
      );
    }

    return exts;
  }, [ydoc, collabProvider, isCollabActive, currentUser?.displayName, currentUser?.name, currentUser?.color]);

  const isRevisionsModeReadOnly = collabMode === 'revisions' && currentUserRole === 'co-writer';
  const collabModeRef = useRef(collabMode);
  collabModeRef.current = collabMode;
  const currentUserIdRef = useRef(currentUser?.id);
  currentUserIdRef.current = currentUser?.id;
  const collabProviderForLeaseRef = useRef(collabProvider);
  collabProviderForLeaseRef.current = collabProvider;
  const [blockedSceneLock, setBlockedSceneLock] = useState<ActiveSceneLockInfo | null>(null);
  const isEditable = !isScriptLocked && canEditScreenplay(currentUserRole) && !isRevisionsModeReadOnly;
  const offlinePreviewBlocks = useMemo(() => {
    if (!initialContent || typeof DOMParser === 'undefined') return [];
    try {
      const parsed = new DOMParser().parseFromString(initialContent, 'text/html');
      parsed.querySelectorAll('script, style, iframe, object, embed').forEach((node) => node.remove());
      const allowedClasses = ['script-scene-heading', 'script-action', 'script-character', 'script-dialogue', 'script-parenthetical', 'script-transition', 'script-shot', 'script-dual-dialogue'];
      return Array.from(parsed.body.children).flatMap((element) => {
        const text = (element.textContent || '').trim();
        if (!text) return [];
        const className = allowedClasses.find((name) => element.classList.contains(name)) || 'script-action';
        return [{ text, className }];
      });
    } catch {
      return [];
    }
  }, [initialContent]);
  const editor = useEditor({
    editable: isEditable,
    extensions: editorExtensions,
    content: (ydoc && collabProvider) ? undefined : initialContent,
    editorProps: {
      handleClick(view, pos) {
        userInteractedRef.current = true;
        isRestoredRef.current = true;
        try {
          sessionStorage.setItem(cursorStorageKeyRef.current, String(pos));
          localStorage.setItem(cursorStorageKeyRef.current, String(pos));
        } catch {}
        return false;
      },
      handleKeyDown(view, event) {
        if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key !== 'F5') {
          userInteractedRef.current = true;
          isRestoredRef.current = true;
        }
        setTimeout(() => {
          if (!view.isDestroyed) {
            try {
              const pos = view.state.selection.from;
              sessionStorage.setItem(cursorStorageKeyRef.current, String(pos));
              localStorage.setItem(cursorStorageKeyRef.current, String(pos));
            } catch {}
          }
        }, 10);

        // Broadcast active typing indicator to collaborators in real-time
        if (collabProvider?.awareness && !event.ctrlKey && !event.altKey && !event.metaKey && event.key !== 'Shift') {
          const activeUser = currentUserRef.current;
          const activeRole = currentUserRoleRef.current;
          const awarenessUser = {
            userId: activeUser?.id,
            name: activeUser?.displayName && activeUser?.displayName !== 'Screenwriter' ? activeUser.displayName : (activeRole === 'owner' ? (activeUser?.displayName || activeUser?.name || 'Screenwriter') : (activeUser?.displayName || activeUser?.name || 'Co-Writer')),
            color: activeUser?.color || (activeRole === 'owner' ? '#f59e0b' : '#ec4899'),
            role: activeRole || 'co-writer',
          };
          collabProvider.setAwarenessField('user', {
            ...awarenessUser,
            isTyping: true,
          });
          if (collabModeRef.current === 'live' && view?.state?.doc) {
            const activeSceneId = findSceneIdAtPos(view.state.doc as any, view.state.selection.from);
            if (activeSceneId) {
              collabProvider.setAwarenessField('activeScene', {
                sceneId: activeSceneId,
                userId: activeUser?.id,
                displayName: awarenessUser.name,
                lastTypedAt: Date.now(),
              });
            }
          }
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => {
            if (collabProvider?.awareness) {
              collabProvider.setAwarenessField('user', {
                ...awarenessUser,
                isTyping: false,
              });
            }
          }, 1500);
        }

        // 1. Escape key dismisses SmartType suggestions
        if (event.key === 'Escape') {
          if (matchedSuggestionsRef.current.length > 0) {
            clearSmartTypeSuggestions();
            return true;
          }
          return false;
        }

        const currentMatches = matchedSuggestionsRef.current;

        // Arrow navigation in suggestions
        if (currentMatches.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          const nextIdx =
            event.key === 'ArrowDown'
              ? (selectedSuggestionIndexRef.current + 1) % currentMatches.length
              : (selectedSuggestionIndexRef.current - 1 + currentMatches.length) % currentMatches.length;
          selectedSuggestionIndexRef.current = nextIdx;
          setSelectedSuggestionIndex(nextIdx);
          return true;
        }

        // 2. Tab key completes active suggestion
        if (event.key === 'Tab' && !event.shiftKey) {
          if (currentMatches.length > 0) {
            event.preventDefault();
            const chosen = currentMatches[selectedSuggestionIndexRef.current] || activeSuggestionRef.current || '';
            commitSmartTypeChoice(view, chosen, false);
            return true;
          }
        }

        // 3. Enter key completes suggestion and advances only when appropriate
        if (event.key === 'Enter') {
          if (currentMatches.length > 0) {
            event.preventDefault();
            const chosen = currentMatches[selectedSuggestionIndexRef.current] || activeSuggestionRef.current || '';
            commitSmartTypeChoice(view, chosen, true);
            return true;
          }
        }

        return false;
      },
    },
    onSelectionUpdate: ({ editor }) => {
      checkSmartType(editor);
      if (onShowHeaderRef.current) {
        onShowHeaderRef.current();
      }
      if (isMobileRef.current) {
        scrollActiveLineIntoView();
      }
      const { selection } = editor.state;

      // Persist cursor selection range keyed by document ID only when user has interacted (prevents initial pos 1 from overwriting saved cursor)
      if (userInteractedRef.current && selection) {
        try {
          sessionStorage.setItem(cursorStorageKeyRef.current, String(selection.from));
          localStorage.setItem(cursorStorageKeyRef.current, String(selection.from));
        } catch {}
      }
      try {
        const blockPos = selection.$from.before(1);
        if (blockPos !== currentBlockPosRef.current) {
          currentBlockPosRef.current = blockPos;
          currentBlockFocusTextRef.current = selection.$from.parent?.textContent?.trim() || '';
        }

        if (onCursorPositionChangeRef.current) {
          const currentBlockType = selection.$from.parent?.type?.name;
          const currentText = selection.$from.parent?.textContent?.trim() || '';
          let nearestHeading = '';
          editor.state.doc.nodesBetween(0, selection.$from.pos, (node) => {
            if (node.type.name === 'sceneHeading') {
              nearestHeading = node.textContent.trim().toUpperCase();
            }
          });
          onCursorPositionChangeRef.current({
            sceneHeading: nearestHeading,
            blockType: currentBlockType,
            blockTextSnippet: currentText.slice(0, 60),
          });
        }
      } catch {}
    },
    onUpdate: ({ editor, transaction }) => {
      if (!transaction.docChanged) return;
      // Auto-tag revision asterisk ONLY if an existing line with text was modified
      if (isTrackingRef.current && transaction.docChanged) {
        const { selection } = editor.state;
        const currentBlock = selection.$from.parent;
        const text = currentBlock?.textContent?.trim() || '';

        // Empty lines must never have an asterisk
        if (!text) {
          if (currentBlock?.attrs?.revisionMark) {
            setTimeout(() => {
              editor.commands.updateAttributes(currentBlock.type.name, {
                revisionMark: false,
                revisionColor: null,
              });
            }, 0);
          }
        } else if (
          // Only auto-mark if editing an EXISTING line that had text when focused
          currentBlockFocusTextRef.current &&
          currentBlockFocusTextRef.current !== text &&
          !currentBlock.attrs.revisionMark &&
          currentBlock.type.name !== 'doc'
        ) {
          setTimeout(() => {
            editor.commands.updateAttributes(currentBlock.type.name, {
              revisionMark: true,
              revisionColor: activeColorRef.current,
            });
          }, 0);
        }
      }

      // Typewriter scrolling (Section 7)
      if (isTypewriterRef.current && transaction.docChanged) {
        setTimeout(() => {
          const domSelection = window.getSelection();
          if (domSelection && domSelection.focusNode) {
            const el = domSelection.focusNode.parentElement;
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }
        }, 30);
      }

      checkSmartType(editor);

      if (onUpdateRef.current) {
        onUpdateRef.current(editor.getHTML(), editor.getJSON());
      }
    },
  }, [ydoc, collabProvider]);
  const showOfflinePreview = isCollabActive && !isCollabSynced && Boolean(editor?.isEmpty);

  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.setEditable(isEditable);
    }
  }, [editor, isEditable]);

  useEffect(() => {
    editorRef.current = editor;
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor, onEditorReady]);

  useEffect(() => {
    setVoiceIsolatorCharacter(editor, isolatedCharacter ?? null);
  }, [editor, isolatedCharacter]);

  const hasSeededRef = useRef(false);
  const lastAppliedCollaborativeContentRevisionRef = useRef(0);

  useEffect(() => {
    hasSeededRef.current = false;
  }, [documentId]);

  // Sync initial content when document loads cleanly.
  // In collaborative mode, wait strictly for confirmed Hocuspocus `synced` before seeding
  // so Yjs never merges a premature client `setContent` with incoming `SyncStep2` state.
  useEffect(() => {
    if (!editor || !initialContent || editor.isDestroyed) return;

    if (ydoc && collabProvider) {
      const seedIfEmpty = () => {
        seedCollaborativeYdocIfEmpty({
          editor,
          ydoc,
          collabProvider,
          initialContent,
          hasSeededRef,
        });
      };

      if (collabProvider.isSynced) {
        seedIfEmpty();
        return;
      }

      collabProvider.on?.('synced', seedIfEmpty);

      return () => {
        try {
          collabProvider.off?.('synced', seedIfEmpty);
        } catch {}
      };
    }

    const currentHtml = editor.getHTML();
    if (initialContent && initialContent !== currentHtml && (!hasSeededRef.current || editor.isEmpty)) {
      hasSeededRef.current = true;
      editor.commands.setContent(initialContent);
    }
  }, [initialContent, editor, ydoc, collabProvider]);

  // Apply Fountain edits through this editor only after the Y.Doc is fully synced.
  useEffect(() => {
    if (!collaborativeContentRevision || collaborativeContentRevision <= lastAppliedCollaborativeContentRevisionRef.current) return;
    const applyPendingContent = () => {
      applyCollaborativeContentIfReady({ editor, collabProvider, content: initialContent, revision: collaborativeContentRevision, lastAppliedRevision: lastAppliedCollaborativeContentRevisionRef });
    };
    if (collabProvider?.isSynced) { applyPendingContent(); return; }
    collabProvider?.on?.('synced', applyPendingContent);
    return () => { try { collabProvider?.off?.('synced', applyPendingContent); } catch {} };
  }, [collaborativeContentRevision, initialContent, editor, collabProvider]);

  // Dynamic Pagination & Physical Page Break Slicing
  const [totalPages, setTotalPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const updatePagination = () => {
    if (!editor || !editor.state) return;
    const { doc, tr } = editor.state;
    if (!doc || doc.childCount === 0) {
      setTotalPages(1);
      return;
    }

    // Standard screenplay page content: 54 lines per page (9 inches of Courier Prime text)
    const PAGE_LINE_BUDGET = 54;
    let accumulatedLines = 0;
    let pageNum = 1;
    let currentSceneNum = 1;
    let sceneCounter = 0;
    let previousSceneActId: string | null = null;
    let hasChanges = false;

    doc.forEach((node: any, offset: number) => {
      let blockLines = 2;
      const text = node.textContent || '';
      const typeName = node.type.name;

      if (typeName === 'sceneHeading') {
        sceneCounter++;
        const numAttr = node.attrs.sceneNumber;
        if (numAttr) {
          const parsed = parseInt(String(numAttr), 10);
          currentSceneNum = !isNaN(parsed) && parsed > 0 ? parsed : sceneCounter;
        } else {
          currentSceneNum = sceneCounter;
        }
        blockLines = 3;
      } else if (typeName === 'action') {
        blockLines = Math.max(1, Math.ceil(text.length / 60)) + 1;
      } else if (typeName === 'character') {
        blockLines = 2;
      } else if (typeName === 'parenthetical') {
        blockLines = 1;
      } else if (typeName === 'dialogue') {
        blockLines = Math.max(1, Math.ceil(text.length / 35));
      } else if (typeName === 'transition') {
        blockLines = 2;
      } else if (typeName === 'shot') {
        blockLines = 2;
      }

      const actId = (sceneFolderMap && sceneFolderMap[currentSceneNum]) || 'unassigned';
      const isVisible = !selectedActId || actId === selectedActId;

      if (!isVisible) {
        if (node.attrs.pageBreak !== null || node.attrs.actBreak !== null) {
          tr.setNodeMarkup(offset, null, {
            ...node.attrs,
            pageBreak: null,
            actBreak: null,
          });
          hasChanges = true;
        }
        return;
      }

      const isSceneHeading = typeName === 'sceneHeading';
      const isShot = typeName === 'shot';
      const isActBreak = isSceneHeading && previousSceneActId !== null && actId && actId !== 'unassigned' && previousSceneActId !== 'unassigned' && actId !== previousSceneActId;
      if (isSceneHeading) {
        previousSceneActId = actId;
      }

      // Widow/orphan protection: Headings and shots shouldn't sit alone at bottom of page
      const isHeadingOrShot = isSceneHeading || isShot;
      const budget = isHeadingOrShot && accumulatedLines > PAGE_LINE_BUDGET - 4 ? 0 : PAGE_LINE_BUDGET;

      if ((isActBreak || accumulatedLines + blockLines > budget) && accumulatedLines > 0) {
        pageNum++;
        const pageStr = String(pageNum);
        const actStr = isActBreak ? 'true' : null;

        if (node.attrs.pageBreak !== pageStr || node.attrs.actBreak !== actStr) {
          tr.setNodeMarkup(offset, null, {
            ...node.attrs,
            pageBreak: pageStr,
            actBreak: actStr,
          });
          hasChanges = true;
        }
        accumulatedLines = blockLines;
      } else {
        if (node.attrs.pageBreak !== null || node.attrs.actBreak !== null) {
          tr.setNodeMarkup(offset, null, {
            ...node.attrs,
            pageBreak: null,
            actBreak: null,
          });
          hasChanges = true;
        }
        accumulatedLines += blockLines;
      }
    });

    if (hasChanges) {
      editor.view.dispatch(tr.setMeta('addToHistory', false));
    }

    const calculatedTotal = Math.max(1, pageNum);
    setTotalPages(calculatedTotal);
    if (onPageChange) {
      onPageChange(currentPage, calculatedTotal);
    }
  };

  const updatePaginationRef = useRef(updatePagination);
  updatePaginationRef.current = updatePagination;

  const paginationTimerRef = useRef<any>(null);

  useEffect(() => {
    if (!editor) return;

    const runPagination = () => {
      if (paginationTimerRef.current) {
        clearTimeout(paginationTimerRef.current);
      }
      // 300ms debounce: eliminates page jumping while typing by letting keystrokes flow smoothly
      paginationTimerRef.current = setTimeout(() => updatePaginationRef.current(), 1000);
    };

    runPagination();
    editor.on('update', runPagination);
    editor.on('create', runPagination);

    return () => {
      if (paginationTimerRef.current) {
        clearTimeout(paginationTimerRef.current);
      }
      editor.off('update', runPagination);
      editor.off('create', runPagination);
    };
  }, [editor]);

  useEffect(() => {
    const timer = setTimeout(() => updatePaginationRef.current(), 150);
    return () => clearTimeout(timer);
  }, [initialContent]);

  useEffect(() => {
    updatePaginationRef.current();
  }, [selectedActId, sceneFolderMap]);

  // Scroll Listener for Active Page Tracking
  useEffect(() => {
    const handleScroll = () => {
      if (!paperContainerRef.current) return;
      const pageBreaks = Array.from(
        paperContainerRef.current.querySelectorAll('[data-page-break]')
      ) as HTMLElement[];

      let activePage = 1;
      const scrollThreshold = window.innerHeight * 0.35;

      for (const el of pageBreaks) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= scrollThreshold) {
          const num = parseInt(el.getAttribute('data-page-break') || '1', 10);
          if (num > activePage) {
            activePage = num;
          }
        }
      }

      // Height-based scroll fallback for rock-solid page tracking
      const containerRect = paperContainerRef.current.getBoundingClientRect();
      const scrollOffset = scrollThreshold - containerRect.top;
      if (scrollOffset > 0) {
        const pageScale = parseFloat(paperContainerRef.current.parentElement?.style.getPropertyValue('--paper-scale') || '1');
        const pxPerPage = LETTER_HEIGHT * pageScale;
        const estimated = Math.min(totalPages, Math.floor(scrollOffset / pxPerPage) + 1);
        if (estimated > activePage) {
          activePage = estimated;
        }
      }

      setCurrentPage(activePage);
      if (onPageChange) {
        onPageChange(activePage, totalPages);
      }

      // Persist scroll offset keyed by document ID
      if (isRestoredRef.current) {
        const scrollContainerElem = paperContainerRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
        const currentTop = scrollContainerElem ? scrollContainerElem.scrollTop : window.scrollY;
        if (scrollSaveTimerRef.current) {
          clearTimeout(scrollSaveTimerRef.current);
        }
        scrollSaveTimerRef.current = setTimeout(() => {
          try {
            sessionStorage.setItem(scrollStorageKey, String(currentTop));
            localStorage.setItem(scrollStorageKey, String(currentTop));
          } catch {}
        }, 150);
      }
    };

    const scrollContainer = paperContainerRef.current?.closest('.overflow-y-auto') || window;
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => scrollContainer.removeEventListener('scroll', handleScroll);
  }, [totalPages, onPageChange, scrollStorageKey]);

  // Listen for user interaction to prioritize manual input over automatic restoration
  useEffect(() => {
    const handleUserInteraction = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'F5' || e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') return;
      }
      userInteractedRef.current = true;
      isRestoredRef.current = true;
    };

    window.addEventListener('wheel', handleUserInteraction, { passive: true });
    window.addEventListener('touchstart', handleUserInteraction, { passive: true });
    window.addEventListener('keydown', handleUserInteraction, { passive: true });

    return () => {
      window.removeEventListener('wheel', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
    };
  }, []);

  // Flush scroll and cursor to storage on beforeunload or component unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (!isRestoredRef.current) return;
      const scrollElem = paperContainerRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
      if (scrollElem) {
        try {
          sessionStorage.setItem(scrollStorageKey, String(scrollElem.scrollTop));
          localStorage.setItem(scrollStorageKey, String(scrollElem.scrollTop));
        } catch {}
      }
      if (userInteractedRef.current && editorRef.current && !editorRef.current.isDestroyed) {
        try {
          const pos = editorRef.current.state.selection.from;
          if (pos > 1) {
            sessionStorage.setItem(cursorStorageKey, String(pos));
            localStorage.setItem(cursorStorageKey, String(pos));
          }
        } catch {}
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (isRestoredRef.current && userInteractedRef.current) {
        const scrollElem = paperContainerRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
        if (scrollElem) {
          try {
            sessionStorage.setItem(scrollStorageKey, String(scrollElem.scrollTop));
            localStorage.setItem(scrollStorageKey, String(scrollElem.scrollTop));
          } catch {}
        }
        if (editorRef.current && !editorRef.current.isDestroyed) {
          try {
            const pos = editorRef.current.state.selection.from;
            if (pos > 1) {
              sessionStorage.setItem(cursorStorageKey, String(pos));
              localStorage.setItem(cursorStorageKey, String(pos));
            }
          } catch {}
        }
      }
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
      if (cursorSaveTimerRef.current) clearTimeout(cursorSaveTimerRef.current);
    };
  }, [scrollStorageKey, cursorStorageKey]);

  // Restore scroll position and cursor selection once editor is ready and content is mounted
  useEffect(() => {
    if (!editor) return;

    const savedScrollStr = sessionStorage.getItem(scrollStorageKey) ||
                           localStorage.getItem(scrollStorageKey);
    const savedCursorStr = sessionStorage.getItem(cursorStorageKey) ||
                           localStorage.getItem(cursorStorageKey);

    const targetScroll = savedScrollStr ? parseFloat(savedScrollStr) : 0;
    const targetCursor = savedCursorStr ? parseInt(savedCursorStr, 10) : null;

    const focusEditor = (): boolean => {
      if (!editor || editor.isDestroyed) return false;
      try {
        const docSize = editor.state.doc.content.size;

        if (targetCursor !== null && !isNaN(targetCursor) && targetCursor > 1) {
          if (docSize < targetCursor) {
            // Document content has not finished parsing or syncing yet; wait for it instead of resetting to line 1!
            return false;
          }
          const safePos = Math.min(targetCursor, Math.max(1, docSize - 1));
          editor.commands.setTextSelection(safePos);
        }

        const dom = editor.view?.dom;
        if (dom && typeof dom.focus === 'function') {
          dom.focus({ preventScroll: true });
        }
        return true;
      } catch {
        return false;
      }
    };

    let attempts = 0;
    const maxAttempts = 15;
    let restoreTimer: any = null;

    const attemptRestore = () => {
      attempts++;

      const scrollContainer = paperContainerRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
      let scrollSatisfied = false;

      if (scrollContainer && targetScroll > 0) {
        scrollContainer.scrollTop = targetScroll;
        const maxScroll = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
        if (Math.abs(scrollContainer.scrollTop - targetScroll) <= 5 || (maxScroll > 0 && Math.abs(scrollContainer.scrollTop - maxScroll) <= 5 && attempts >= 4)) {
          scrollSatisfied = true;
        }
      } else {
        scrollSatisfied = true;
      }

      const cursorSatisfied = focusEditor();

      if ((scrollSatisfied && (cursorSatisfied || attempts >= maxAttempts)) || attempts >= maxAttempts) {
        // Trigger page tracking and finalize restoration
        if (scrollContainer) {
          scrollContainer.dispatchEvent(new Event('scroll'));
        }
        focusEditor();
        setTimeout(() => {
          focusEditor();
          isRestoredRef.current = true;
        }, 80);
      } else {
        restoreTimer = setTimeout(attemptRestore, 50);
      }
    };

    restoreTimer = setTimeout(attemptRestore, 20);

    return () => {
      if (restoreTimer) clearTimeout(restoreTimer);
    };
  }, [editor, scrollStorageKey, cursorStorageKey]);

  // If collaborative provider syncs or updates after mount, re-apply the writer's position
  useEffect(() => {
    if (!collabProvider || !editor) return;
    const handleCollabSync = () => {
      const savedScrollStr = sessionStorage.getItem(scrollStorageKey) || localStorage.getItem(scrollStorageKey);
      const savedCursorStr = sessionStorage.getItem(cursorStorageKey) || localStorage.getItem(cursorStorageKey);
      const tScroll = savedScrollStr ? parseFloat(savedScrollStr) : 0;
      const tCursor = savedCursorStr ? parseInt(savedCursorStr, 10) : null;

      const scrollContainer = paperContainerRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
      if (scrollContainer && tScroll > 0) {
        scrollContainer.scrollTop = tScroll;
      }

      if (tCursor !== null && !isNaN(tCursor) && tCursor > 1 && !editor.isDestroyed) {
        const docSize = editor.state.doc.content.size;
        if (docSize >= tCursor) {
          const safePos = Math.min(tCursor, Math.max(1, docSize - 1));
          editor.commands.setTextSelection(safePos);
          const dom = editor.view?.dom;
          if (dom && typeof dom.focus === 'function') {
            dom.focus({ preventScroll: true });
          }
        }
      }
    };

    if (collabProvider.isSynced) {
      setTimeout(handleCollabSync, 100);
    }
    collabProvider.on('synced', handleCollabSync);
    return () => {
      collabProvider.off('synced', handleCollabSync);
    };
  }, [collabProvider, editor, scrollStorageKey, cursorStorageKey]);

  // Global typing catcher: If user begins typing after page reload, immediately focus the editor and accept the keystrokes without needing a mouse click
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (!editor || editor.isDestroyed) return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const activeEl = document.activeElement;
      const isInput = activeEl instanceof HTMLInputElement ||
                      activeEl instanceof HTMLTextAreaElement ||
                      activeEl?.getAttribute('contenteditable') === 'true';
      if (isInput) return;
      if (activeEl?.closest('[role="dialog"]') || document.querySelector('[role="dialog"]')) return;

      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') {
        const dom = editor.view?.dom;
        if (dom && typeof dom.focus === 'function') {
          dom.focus({ preventScroll: true });
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [editor]);

  // Font loading & resize pagination triggers
  useEffect(() => {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(() => {
        updatePaginationRef.current();
      });
    }
    const handleResize = () => {
      updatePaginationRef.current();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Extract known characters in the script for autocomplete
  const knownCharacters = useMemo(() => {
    if (!editor) return initialKnownChars;
    const characters = new Set<string>(initialKnownChars);
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'character') {
        const text = node.textContent.trim().toUpperCase().replace(/\s*\(.*\)$/, '');
        if (text) characters.add(text);
      }
    });
    const list = Array.from(characters);
    knownCharactersRef.current = list;
    return list;
  }, [editor?.state.doc, initialKnownChars]);

  useMemo(() => {
    if (!editor?.state?.doc) return [];
    const locations = new Set<string>();
    editor.state.doc.descendants((node: any) => {
      if (node.type.name === 'sceneHeading') {
        const text = node.textContent.trim();
        const prefix = SLUGLINE_PREFIXES.find((p) => text.toUpperCase().startsWith(p.toUpperCase()));
        if (prefix) {
          const afterPrefix = text.slice(prefix.length).trim();
          const dashIdx = afterPrefix.indexOf(' - ');
          const loc = dashIdx !== -1 ? afterPrefix.slice(0, dashIdx).trim() : afterPrefix;
          if (loc.length > 1) {
            locations.add(loc.toUpperCase());
          }
        }
      }
    });
    const list = Array.from(locations);
    knownLocationsRef.current = list;
    return list;
  }, [editor?.state.doc]);

  // Extract full scene headings for SmartType full-heading autocomplete (#108)
  const knownSceneHeadings = useMemo(() => {
    if (!editor) return [];
    const headings = new Set<string>();
    editor.state.doc.descendants((node: any) => {
      if (node.type.name === 'sceneHeading') {
        const text = node.textContent.trim().toUpperCase();
        if (text) headings.add(text);
      }
    });
    const list2 = Array.from(headings);
    knownSceneHeadingsRef.current = list2;
    return list2;
  }, [editor?.state.doc]);

  const handleApplySuggestion = (suggestion: string) => {
    if (!editor) return;
    commitSmartTypeChoice(editor.view, suggestion, true);
  };

  const handleInsertDualDialogue = () => {
    if (!editor) return;
    const dualHtml = `
      <div class="script-dual-dialogue">
        <div>
          <div class="script-character">CHARACTER 1</div>
          <div class="script-dialogue">Simultaneous speech.</div>
        </div>
        <div>
          <div class="script-character">CHARACTER 2</div>
          <div class="script-dialogue">Overlapping dialogue.</div>
        </div>
      </div>
    `;
    editor.chain().focus().insertContent(dualHtml).run();
  };

  if (!editor) {
    return (
      <div className="flex items-center justify-center p-12 text-gray-500 font-mono text-xs">
        Loading OpenScript Studio Engine...
      </div>
    );
  }

  const currentSelectionParent = editor.state.selection.$from.parent;
  const activeNodeType = currentSelectionParent.type.name;
  const isCurrentBlockMarked = Boolean(currentSelectionParent.attrs.revisionMark);
  const elementOptions = [
    { type: 'sceneHeading', label: 'Scene Heading', short: 'Scene', shortcut: '1' },
    { type: 'action', label: 'Action', short: 'Action', shortcut: '2' },
    { type: 'character', label: 'Character', short: 'Char', shortcut: '3' },
    { type: 'parenthetical', label: 'Parenthetical', short: 'Paren', shortcut: '4' },
    { type: 'dialogue', label: 'Dialogue', short: 'Dial', shortcut: '5' },
    { type: 'transition', label: 'Transition', short: 'Trans', shortcut: '6' },
    { type: 'shot', label: 'Shot', short: 'Shot', shortcut: '7' },
  ];
  const activeElementLabel = elementOptions.find((el) => el.type === activeNodeType)?.label ?? 'Action';

  return (
    <div
      className={`screenplay-stack flex flex-col items-center w-full min-w-0 min-h-full ${isMobile ? 'pb-32' : 'pb-24'}`}
      data-show-revision-marks={showRevisionMarks}
    >
      
      {/* Dynamic Act Filter Isolation Styles */}
      {selectedActId && (
        <style>{`
          .act-filter-active [data-act-id]:not([data-act-id="${selectedActId}"]) {
            display: none !important;
          }
        `}</style>
      )}
      {/* Dynamic Dialogue Isolator Styles */}
      {isolatedCharacter && (
        <style>{`
          .isolating-active .script-character,
          .isolating-active .script-dialogue,
          .isolating-active .script-parenthetical {
            opacity: 0.3 !important;
            filter: grayscale(80%);
            transition: all 0.2s ease;
          }
          .isolating-active .script-character.isolated-match,
          .isolating-active .script-dialogue.isolated-match,
          .isolating-active .script-parenthetical.isolated-match,
          .isolating-active [data-speaker="${isolatedCharacter.replace(/["\\]/g, '\\$&')}"],
          .isolating-active .isolated-match {
            opacity: 1.0 !important;
            filter: none !important;
            background-color: rgba(180, 83, 9, 0.08);
            border-radius: 4px;
          }
        `}</style>
      )}

      {/* 1. Mobile Sticky Virtual Keyboard Accessory Toolbar or Desktop Floating Element Pill (Stitch Spec) */}
      {canEditScreenplay(currentUserRole) && !isFocusMode && (
        isMobile ? (
          <div 
            data-tour="format-bar"
            data-testid="mobile-keyboard-accessory-toolbar"
            style={{
              position: 'fixed',
              left: isFocusMode ? 0 : '2.25rem',
              right: 0,
              bottom: viewportBottomOffset > 0 ? `${viewportBottomOffset}px` : '2rem',
              zIndex: 35,
              transform: isToolbarVisible ? 'translateY(0)' : 'translateY(120%)',
              opacity: isToolbarVisible ? 1 : 0,
              pointerEvents: isToolbarVisible ? 'auto' : 'none',
              transition: 'bottom 0.15s ease-out, transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease',
            }}
            className="no-print select-none bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-xl border-t border-light-outline-variant dark:border-dark-outline-variant shadow-[0_-8px_24px_rgba(24,24,27,0.12)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.6)] px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom,0px),8px)]"
          >
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 px-1 touch-pan-x">
              {elementOptions.map(({ type, label, short, shortcut }) => {
                const isActive = activeNodeType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    data-testid={`mobile-format-${type}`}
                    onClick={() => {
                      triggerHaptic(10);
                      editor.chain().focus().setNode(type).run();
                      setTimeout(scrollActiveLineIntoView, 50);
                    }}
                    title={`Switch to ${label} (Ctrl+${shortcut} / Alt+${shortcut} or Tab)`}
                    className={`min-h-[44px] min-w-[50px] px-3.5 py-2 rounded-xl text-xs font-medium transition-all flex items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95 touch-manipulation ${
                      isActive
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold shadow-sm'
                        : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                    }`}
                  >
                    <span>{short}</span>
                  </button>
                );
              })}

              <div className="h-6 w-[1px] bg-light-outline-variant dark:bg-dark-outline-variant mx-1 shrink-0" />

              {/* Dual Dialogue Quick Insert */}
              <button
                type="button"
                data-testid="mobile-format-dual"
                onClick={() => {
                  triggerHaptic(10);
                  handleInsertDualDialogue();
                  setTimeout(scrollActiveLineIntoView, 50);
                }}
                className="min-h-[44px] min-w-[48px] px-3 py-2 rounded-xl text-xs font-medium transition-all flex items-center justify-center gap-1.5 bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant shrink-0 cursor-pointer active:scale-95 touch-manipulation"
                title="Insert Dual Dialogue (Simultaneous Speech Columns)"
              >
                <Columns className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                <span>Dual</span>
              </button>

              {/* Revision Asterisk Toggle */}
              <button
                type="button"
                data-testid="mobile-format-revision"
                onClick={() => {
                  triggerHaptic(10);
                  editor.chain().focus().updateAttributes(activeNodeType, {
                    revisionMark: !isCurrentBlockMarked,
                    revisionColor: activeRevisionColor,
                  }).run();
                }}
                className={`min-h-[44px] min-w-[48px] px-3 py-2 rounded-xl text-xs font-mono font-medium transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 touch-manipulation ${
                  isCurrentBlockMarked
                    ? 'bg-revision-pink/15 text-revision-pink border border-revision-pink/40 shadow-sm font-bold'
                    : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                }`}
                title="Toggle revision asterisk (*) on current block"
              >
                <span className="text-revision-pink font-bold text-base leading-none">*</span>
                <span>Rev</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={elementDockRef}
            id="desktop-element-dock"
            data-tour="format-bar"
            style={{
              position: 'fixed',
              left: '50%',
              top: isHeaderVisible ? 54 : 14,
              transform: `translateX(-50%) translateY(${isToolbarVisible ? '0' : '-140%'})`,
              opacity: isToolbarVisible ? 1 : 0,
              pointerEvents: isToolbarVisible ? 'auto' : 'none',
              transition: 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease, top 0.22s ease',
              zIndex: 35,
            }}
            className="no-print select-none"
          >
            <div className="relative flex flex-col items-center">
              <div className="h-8 bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant rounded-full px-1.5 flex items-center gap-0.5 studio-card-shadow">
                <button
                  type="button"
                  id="element-dock-toggle"
                  onClick={() => setIsElementPaletteOpen((prev) => !prev)}
                  title="Change active screenplay element (Ctrl/Alt+1..7 or Tab)"
                  aria-expanded={isElementPaletteOpen}
                  className="h-6 pl-2.5 pr-1.5 rounded-full flex items-center gap-1 text-label-sm font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>{activeElementLabel}</span>
                  <span
                    className={`material-symbols-outlined text-[15px] text-light-on-surface-variant dark:text-dark-on-surface-variant transition-transform duration-150 ${
                      isElementPaletteOpen ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>
                <span className="h-3.5 w-[1px] bg-light-outline-variant dark:bg-dark-outline-variant mx-0.5" />
                <button
                  type="button"
                  onClick={() => {
                    editor.chain().focus().updateAttributes(activeNodeType, {
                      revisionMark: !isCurrentBlockMarked,
                      revisionColor: activeRevisionColor,
                    }).run();
                  }}
                  className={`h-6 px-2.5 rounded-full text-[11px] font-mono transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    isCurrentBlockMarked
                      ? 'bg-revision-pink/15 text-revision-pink font-semibold'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container'
                  }`}
                  title="Toggle revision asterisk (*) on current block (Alt+T)"
                >
                  <span className="text-revision-pink font-bold leading-none">*</span>
                  <span>Rev</span>
                </button>
              </div>

              {/* Expanded Element Palette Popover */}
              {isElementPaletteOpen && (
                <div
                  id="element-palette"
                  className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-xl p-1.5 studio-dialog-shadow flex items-center gap-1 whitespace-nowrap animate-fadeIn z-40"
                >
                  {elementOptions.map(({ type, label, short, shortcut }) => {
                    const isActive = activeNodeType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          editor.chain().focus().setNode(type).run();
                          setIsElementPaletteOpen(false);
                        }}
                        title={`Switch to ${label} (Ctrl+${shortcut} / Alt+${shortcut})`}
                        className={`px-2.5 py-1.5 rounded-lg text-label-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container'
                        }`}
                      >
                        <span>{short === 'Paren' ? 'Parenthetical' : label}</span>
                        <span
                          className={`text-[10px] font-mono ${
                            isActive
                              ? 'text-light-on-primary/75 dark:text-dark-on-primary/75'
                              : 'text-light-on-surface-variant/65 dark:text-dark-on-surface-variant/65'
                          }`}
                        >
                          ⌘{shortcut}
                        </span>
                      </button>
                    );
                  })}

                  <div className="h-4 w-[1px] bg-light-outline-variant dark:bg-dark-outline-variant mx-0.5" />

                  <button
                    type="button"
                    onClick={() => {
                      handleInsertDualDialogue();
                      setIsElementPaletteOpen(false);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-label-sm font-medium transition-colors flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container whitespace-nowrap cursor-pointer"
                    title="Insert Dual Dialogue (Simultaneous Speech Columns)"
                  >
                    <Columns className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                    <span>Dual</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Read-Only Mode Banner for Readers, Commenters and Guests */}
      {!canEditScreenplay(currentUserRole) && !isFocusMode && (
        isMobile ? (
          <div
            data-testid="mobile-readonly-banner"
            data-tour="format-bar"
            style={{
              position: 'fixed',
              left: isFocusMode ? 0 : '2.25rem',
              right: 0,
              bottom: '2rem',
              zIndex: 35,
            }}
            className="no-print select-none bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-xl border-t border-warning/35 shadow-lg px-4 py-3 pb-[max(env(safe-area-inset-bottom,0px),12px)] flex items-center justify-center gap-2"
          >
            <Eye className="w-4 h-4 text-warning shrink-0" />
            <span className="text-xs font-mono font-semibold text-warning">
              Read-Only Mode ({currentUserRole === 'commenter' ? 'Commenter' : currentUserRole === 'reader' ? 'Reader' : 'Guest'})
            </span>
          </div>
        ) : (
          <div data-tour="format-bar"
            style={{
              position: 'fixed',
              left: '50%',
              top: isHeaderVisible ? 54 : 14,
              transform: `translateX(-50%) translateY(${isToolbarVisible ? '0' : '-140%'})`,
              opacity: isToolbarVisible ? 1 : 0,
              pointerEvents: isToolbarVisible ? 'auto' : 'none',
              transition: 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease, top 0.22s ease',
              zIndex: 35,
            }}
            className="no-print select-none"
          >
            <div className="bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-md border border-warning/35 rounded-full px-4 py-1.5 studio-card-shadow flex items-center gap-2.5">
              <Eye className="w-4 h-4 text-warning" />
              <span className="text-xs font-mono font-semibold text-warning">
                Read-Only Mode ({currentUserRole === 'commenter' ? 'Commenter' : currentUserRole === 'reader' ? 'Reader' : 'Guest'})
              </span>
              <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-sans border-l border-light-outline-variant dark:border-dark-outline-variant pl-2.5">
                {currentUserRole === 'commenter' ? 'You can highlight text to add Comments & feedback' : 'Document editing is restricted'}
              </span>
            </div>
          </div>
        )
      )}

      {/* Mobile Horizontal SmartType Suggestion Ribbon (Issue #34) */}
      {isMobile && activeSuggestion && matchedSuggestions.length > 0 && (
        <div
          data-testid="mobile-smarttype-ribbon"
          style={{
            position: 'fixed',
            left: isFocusMode ? 0 : '2.25rem',
            right: 0,
            bottom: (viewportBottomOffset > 0 ? viewportBottomOffset : 0) + 56,
            zIndex: 36,
            transition: 'bottom 0.15s ease-out',
          }}
          className="no-print select-none bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-xl border-t border-b border-light-outline-variant dark:border-dark-outline-variant shadow-md px-2 py-1.5"
        >
          <div className="flex items-center gap-1.5">
            {/* Suggestion Type Badge & Dismiss */}
            <div className="flex items-center gap-1 shrink-0 pl-1 pr-1.5 border-r border-light-outline-variant dark:border-dark-outline-variant">
              <span className="flex items-center gap-1 text-[10px] font-mono font-semibold text-light-primary dark:text-dark-primary">
                <Sparkles className="w-3 h-3 text-light-primary dark:text-dark-primary" />
                <span className="hidden xs:inline">{currentSuggestionType.replace(' Match', '')}</span>
              </span>
              <button
                type="button"
                data-testid="mobile-smarttype-dismiss"
                onClick={() => {
                  triggerHaptic(5);
                  clearSmartTypeSuggestions();
                }}
                className="p-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                title="Dismiss suggestions"
              >
                <X className="w-3 h-3" />
              </button>
            </div>

            {/* Horizontal Scrollable Chips Carousel */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 touch-pan-x flex-1">
              {matchedSuggestions.map((suggestion, idx) => (
                <button
                  key={suggestion}
                  type="button"
                  data-testid={`mobile-smarttype-chip-${idx}`}
                  onClick={() => {
                    triggerHaptic(10);
                    handleApplySuggestion(suggestion);
                    setTimeout(scrollActiveLineIntoView, 60);
                  }}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 touch-manipulation whitespace-nowrap shadow-sm ${
                    idx === 0
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-bold'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  }`}
                >
                  {getSuggestionIcon(currentSuggestionType)}
                  <span>{suggestion}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Desktop Floating SmartType Autocomplete Popup positioned right at the typing cursor */}
      {!isMobile && activeSuggestion && (
        <div
          data-smarttype-popup="true"
          data-floating-ui="true"
          style={{
            position: 'fixed',
            top: suggestionCoords ? Math.min(window.innerHeight - 150, suggestionCoords.top) : 100,
            left: suggestionCoords ? Math.max(20, Math.min(window.innerWidth - 240, suggestionCoords.left - 20)) : '50%',
            transform: suggestionCoords ? undefined : 'translateX(-50%)',
            zIndex: 60,
          }}
          className="no-print animate-fadeIn select-none"
        >
          <div className="bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-high/95 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant rounded-xl studio-dialog-shadow p-1.5 flex flex-col gap-1 min-w-[230px]">
            <div className="flex items-center justify-between px-2 py-1 border-b border-light-outline-variant dark:border-dark-outline-variant text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="flex items-center gap-1 text-light-primary dark:text-dark-primary font-semibold">
                <Sparkles className="w-3 h-3" /> {currentSuggestionType}
              </span>
              <div className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-light-surface-container-low dark:bg-dark-surface-container rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-[9px]">Tab ⇥</kbd>
                <span className="text-[9px] opacity-60">or</span>
                <kbd className="px-1.5 py-0.5 bg-light-surface-container-low dark:bg-dark-surface-container rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-[9px]">Enter ⏎</kbd>
              </div>
            </div>

            <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto">
              {matchedSuggestions.map((suggestion, idx) => (
                <button
                  key={suggestion}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleApplySuggestion(suggestion);
                  }}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors text-left cursor-pointer ${
                    idx === selectedSuggestionIndex
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-bold'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="font-semibold">{suggestion}</span>
                  {idx === selectedSuggestionIndex && (
                    <span className="text-[10px] text-light-primary dark:text-dark-primary font-sans">Enter ⏎</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Industry Standard Title Page (if enabled) */}
      {metadata?.showTitlePage && !selectedActId && (
        <div className="screenplay-page screenplay-title-page font-screenplay select-text mb-8 relative flex flex-col justify-between print:break-after-page paper-sheet-shadow rounded-[2px]">
          {metadata.showWatermark && metadata.watermarkText && (
            <div className="screenplay-watermark">{metadata.watermarkText}</div>
          )}
          <div className="mt-[3.5in] flex flex-col items-center gap-6 text-center w-full">
            <h1 className="text-xl font-bold uppercase tracking-wider font-screenplay text-black">
              {metadata.title || DEFAULT_STARTER_TITLE}
            </h1>
            <div className="text-sm italic text-gray-700">
              {metadata.credit || 'written by'}
            </div>
            <div className="text-base font-semibold font-screenplay text-gray-900">
              {metadata.author || 'Author Name'}
            </div>
            {metadata.basedOn && (
              <div className="text-xs text-gray-600 max-w-md mx-auto mt-2 italic">
                {metadata.basedOn}
              </div>
            )}
          </div>

          <div className="mt-auto w-full flex justify-between items-end text-[10pt] text-gray-700 pb-4 pt-4">
            <div className="whitespace-pre-line text-left leading-relaxed">
              {metadata.contact || ''}
            </div>
            <div className="text-right leading-relaxed">
              <div className="font-semibold text-gray-900">{metadata.draftLabel || 'First Draft'}</div>
              <div>{metadata.draftDate || new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</div>
            </div>
          </div>
        </div>
      )}

      
      {!isFocusMode && (currentUserRole === 'guest' || currentUserRole === 'commenter') && (
        <div className="w-full max-w-[8.5in] mb-3 px-4 py-2 bg-purple-500/10 border border-purple-500/30 rounded-xl flex items-center justify-between text-xs text-purple-800 dark:text-purple-300 font-mono no-print">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>Viewing in Guest Mode — Screenplay is in Comment-Only mode. Highlight text to add a Comment.</span>
          </div>
        </div>
      )}

      {!isFocusMode && currentUserRole === 'reader' && (
        <div className="w-full max-w-[8.5in] mb-3 px-4 py-2 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center justify-between text-xs text-red-600 dark:text-red-300 font-mono no-print">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-red-500 dark:text-red-400" />
            <span>Viewing in Read-Only Mode (Reader Role) — Editing and formatting controls are disabled.</span>
          </div>
        </div>
      )}

      {showOfflinePreview && (
        <div role="status" className="w-full max-w-[8.5in] mb-3 px-4 py-2 bg-warning/10 border border-warning/30 rounded-xl text-xs text-warning font-mono">
          Collaboration is not synced. This cached screenplay preview is read-only and will not modify the shared document.
        </div>
      )}

      {!isFocusMode && isRevisionsModeReadOnly && (
        <div className="w-full max-w-[8.5in] mb-3 px-4 py-2 bg-warning-container/70 dark:bg-amber-500/15 border border-warning/30 dark:border-amber-500/30 rounded-xl flex items-center justify-between gap-3 text-xs text-light-on-surface dark:text-amber-200 font-mono no-print">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-warning dark:text-amber-400 shrink-0" />
            <span>Revisions Mode — Main script is Owner-controlled. Submit edits as Scene Takes for review.</span>
          </div>
          {onOpenCollaborativeTakes && (
            <button
              type="button"
              onClick={() => onOpenCollaborativeTakes()}
              className="px-2.5 py-1 rounded-lg bg-light-primary dark:bg-amber-500 hover:bg-light-primary-container dark:hover:bg-amber-400 text-light-on-primary dark:text-black font-semibold shrink-0 transition-colors"
            >
              Write / View Takes
            </button>
          )}
        </div>
      )}

      {!isFocusMode && blockedSceneLock && collabMode === 'live' && (
        <div className="w-full max-w-[8.5in] mb-3 px-4 py-2 bg-warning-container/70 dark:bg-amber-500/15 border border-warning/40 dark:border-amber-500/40 rounded-xl flex items-center justify-between gap-3 text-xs text-light-on-surface dark:text-amber-200 font-mono no-print">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-warning dark:text-amber-400 shrink-0" />
            <span>
              Scene is currently locked by <strong>{blockedSceneLock.holderDisplayName}</strong>.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenCollaborativeTakes && (
              <button
                type="button"
                onClick={() => {
                  const sid = blockedSceneLock.sceneId;
                  setBlockedSceneLock(null);
                  onOpenCollaborativeTakes(sid);
                }}
                className="px-2.5 py-1 rounded-lg bg-light-primary dark:bg-amber-500 hover:bg-light-primary-container dark:hover:bg-amber-400 text-light-on-primary dark:text-black font-semibold transition-colors"
              >
                Write Separate Take
              </button>
            )}
            <button
              type="button"
              onClick={() => setBlockedSceneLock(null)}
              className="p-1 text-light-on-surface-variant dark:text-gray-400 hover:text-light-on-surface dark:hover:text-white"
              aria-label="Dismiss lock notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3. Authentic Screenplay Paper Canvas */}
      
      {/* Active Act Focus Banner */}
      {selectedActId && (
        <div className="no-print w-full max-w-[8.5in] mb-4 px-3.5 py-2.5 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary/30 dark:border-dark-primary/30 flex items-center justify-between text-xs font-mono studio-card-shadow select-none">
          <div className="flex items-center gap-2.5 text-light-primary dark:text-dark-primary">
            <span className="w-2 h-2 rounded-full bg-light-primary dark:bg-dark-primary animate-pulse" />
            <span>
              Focused View:{' '}
              <strong className="text-light-on-surface dark:text-dark-on-surface uppercase font-bold tracking-wide">
                {folders.find((f: { id: string; name: string }) => f.id === selectedActId)?.name || (selectedActId === 'unassigned' ? 'Unassigned Scenes' : selectedActId)}
              </strong>
            </span>
          </div>
          {onClearActFilter && (
            <button
              onClick={onClearActFilter}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold transition-colors cursor-pointer"
              title="Return to viewing the full screenplay across all acts"
            >
              <span>Show All Acts</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
      <div 
        ref={paperContainerRef} 
        onClick={(e) => {
          const target = e.target as HTMLElement;
          const markerBlock = target?.closest('.revision-marker');
          if (markerBlock && onOpenSceneTakesForBlock) {
            const rect = markerBlock.getBoundingClientRect();
            // If click was near the right margin (asterisk zone)
            if (e.clientX >= rect.right - 60) {
              e.stopPropagation();
              onOpenSceneTakesForBlock(markerBlock.textContent || '');
            }
          }
        }}
        style={{
          minHeight: `${Math.max(1, totalPages) * 11.0}in`,
          height: 'auto',
          backgroundColor: '#ffffff',
          color: '#000000',
          paddingBottom: isMobile ? (activeSuggestion && matchedSuggestions.length > 0 ? 'calc(9.5rem + env(safe-area-inset-bottom, 16px))' : 'calc(6rem + env(safe-area-inset-bottom, 16px))') : undefined,
        }}
        data-tour="paper-canvas"
        className={`screenplay-page font-screenplay select-text relative shrink-0 paper-sheet-shadow rounded-[2px] ${isolatedCharacter ? 'isolating-active' : ''} ${selectedActId ? 'act-filter-active' : ''}`}
      >
        {(metadata?.showWatermark && metadata?.watermarkText) ? (
          <div className="screenplay-watermark">{metadata.watermarkText}</div>
        ) : isWatermarkRequired(currentUserRole) ? (
          <div className="screenplay-watermark">CONFIDENTIAL • FOR CAST/CREW READING ONLY</div>
        ) : null}

        {/* Page Top Running Header */}
        {!isFocusMode && (
          <div className="text-right text-[10pt] text-light-on-surface-variant/70 mb-6 border-b border-light-outline-variant/60 pb-2 select-none no-print flex justify-between items-center gap-2 sm:gap-4">
            <span className="italic uppercase tracking-wider min-w-0 text-left truncate">
              {metadata?.title ? `${metadata.title} — ${metadata.draftLabel || 'DRAFT'}` : 'OPENSCRIPT — FIRST DRAFT'}
            </span>
            <span className="font-mono text-xs font-medium text-light-on-surface-variant bg-light-surface-container-low px-2.5 py-0.5 rounded border border-light-outline-variant shrink-0 whitespace-nowrap">
              Page {currentPage} of {totalPages}
            </span>
          </div>
        )}
        {/* Render cached screenplay text as inert React text until the Y.Doc is synced. */}
        {showOfflinePreview ? (
          <div aria-label="Read-only cached screenplay preview" aria-readonly="true">
            {offlinePreviewBlocks.map((block, index) => (
              <div key={index} className={block.className}>{block.text}</div>
            ))}
          </div>
        ) : (
          <EditorContent editor={editor} />
        )}
      </div>

      <PaperZoomControls paper={paperContainerRef} host={zoomHost} toolbarVisible={isToolbarVisible} focusMode={isFocusMode} mobile={isMobile} />

      {/* Floating Selection -> Add ScriptNote Action Trigger */}
      {selectionCoords && canAddNotes(currentUserRole) && (
        <div
          data-floating-ui="true"
          style={{
            position: 'fixed',
            top: selectionCoords.top,
            left: selectionCoords.left,
            transform: 'translateX(-50%)',
            zIndex: 65,
          }}
          className="no-print animate-in fade-in zoom-in-95 duration-100 select-none pointer-events-auto"
        >
          {!isCommentInputOpen ? (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setIsCommentInputOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary rounded-full studio-card-shadow text-xs font-medium tracking-wide transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Add Comment</span>
            </button>
          ) : (
            <div 
              onMouseDown={(e) => e.stopPropagation()}
              className="w-80 p-3.5 bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-high/95 backdrop-blur-md border border-light-outline-variant dark:border-dark-outline-variant rounded-xl studio-dialog-shadow flex flex-col gap-2.5 animate-fadeIn"
            >
              <div className="flex items-center justify-between border-b border-light-outline-variant dark:border-dark-outline-variant pb-2">
                <span className="text-label-sm font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                  <span>ScriptNote on Selection</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsCommentInputOpen(false);
                    setSelectionCoords(null);
                  }}
                  className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface text-xs px-1 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Quoted Text Preview */}
              <div className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant italic bg-light-surface-container-low dark:bg-dark-surface-container p-2 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant max-h-16 overflow-y-auto line-clamp-2">
                "{selectedTextSnippet}"
              </div>

              {/* Category Selector */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Category:</span>
                <select
                  value={inlineCommentCategory}
                  onChange={(e) => setInlineCommentCategory(e.target.value as ScriptNoteCategory)}
                  className="px-2 py-1 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md text-[11px] text-light-on-surface dark:text-dark-on-surface font-medium focus:outline-none"
                >
                  <option value="general">General</option>
                  <option value="dialogue">Dialogue</option>
                  <option value="action">Action</option>
                  <option value="production">Production</option>
                  <option value="director">Director</option>
                  <option value="legal">Legal</option>
                </select>
              </div>

              {/* Comment Input */}
              <textarea
                value={inlineCommentText}
                onChange={(e) => setInlineCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handlePostInlineNote();
                  }
                  if (e.key === 'Escape') {
                    setIsCommentInputOpen(false);
                    setSelectionCoords(null);
                  }
                }}
                autoFocus
                placeholder="Type your note or feedback (Enter to post)..."
                rows={2}
                className="w-full px-2.5 py-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary resize-none font-sans"
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">Press Enter to save</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCommentInputOpen(false);
                      setSelectionCoords(null);
                    }}
                    className="px-2.5 py-1 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePostInlineNote()}
                    disabled={!inlineCommentText.trim()}
                    className="px-3 py-1 bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-medium rounded-lg shadow-sm transition-opacity cursor-pointer"
                  >
                    Post Comment
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
};
