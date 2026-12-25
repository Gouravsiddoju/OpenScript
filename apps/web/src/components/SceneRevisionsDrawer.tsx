import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  GitBranch,
  Plus,
  Send,
  CheckCircle2,
  XCircle,
  RotateCcw,
  AlertTriangle,
  History,
  Columns,
  RefreshCw,
  Loader2,
  Wifi,
  FileText,
  ArrowLeft,
} from 'lucide-react';
import { CollaboratorRole, ScreenplayBlock, createScreenplayBlock } from '@openscript/screenplay-schema';
import { EditorSceneSummary } from '../utils/sceneRevisionSync';
import { ScreenplayPaperScene } from './ScreenplayPaperScene';

export interface SceneTakeSummary {
  id: string;
  documentId: string;
  sceneId: string;
  sceneHeading: string;
  label: string;
  description?: string | null;
  status: 'draft' | 'submitted' | 'accepted' | 'rejected' | 'superseded';
  author?: { id?: string | null; displayName: string };
  authorDisplayName?: string | null;
  baseSceneVersion: number;
  currentSceneVersion: number | null;
  isStale: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SceneTakeDetail extends SceneTakeSummary {
  blocksJson: ScreenplayBlock[];
  canonicalSceneBlocks?: ScreenplayBlock[] | null;
}

export interface SceneSnapshotItem {
  id: string;
  sceneId: string;
  sourceType: string;
  canonicalVersion: number;
  sceneVersion: number;
  blocksJson: ScreenplayBlock[];
  createdAt: string;
}

interface SceneRevisionsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
  authHeaders: (extra?: Record<string, string>) => Record<string, string>;
  currentUserRole: CollaboratorRole;
  scenes: EditorSceneSummary[];
  selectedSceneId: string | null;
  onSelectSceneId: (sceneId: string) => void;
  getCanonicalSceneBlocks: (sceneId: string) => ScreenplayBlock[];
  onApplySceneBlocks: (sceneId: string, blocks: ScreenplayBlock[]) => void;
}

const BLOCK_TYPE_LABELS: Record<string, string> = {
  sceneHeading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  parenthetical: 'Parenthetical',
  dialogue: 'Dialogue',
  transition: 'Transition',
  shot: 'Shot',
};

export const SceneRevisionsDrawer: React.FC<SceneRevisionsDrawerProps> = ({
  isOpen,
  onClose,
  documentId,
  authHeaders,
  currentUserRole,
  scenes,
  selectedSceneId,
  onSelectSceneId,
  getCanonicalSceneBlocks,
  onApplySceneBlocks,
}) => {
  const [activeTab, setActiveTab] = useState<'takes' | 'snapshots'>('takes');
  const [takes, setTakes] = useState<SceneTakeSummary[]>([]);
  const [snapshots, setSnapshots] = useState<SceneSnapshotItem[]>([]);
  const [selectedTake, setSelectedTake] = useState<SceneTakeDetail | null>(null);
  const [paperCompareMode, setPaperCompareMode] = useState<'cowriter' | 'side-by-side'>('cowriter');
  const [expandedSnapshotId, setExpandedSnapshotId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftBlocks, setDraftBlocks] = useState<ScreenplayBlock[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [connectionState, setConnectionState] = useState<'idle' | 'connected' | 'auth-required' | 'error'>('idle');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const activeSceneId = selectedSceneId || scenes[0]?.sceneId || null;
  const isOwner = currentUserRole === 'owner';
  const canCreateTake = currentUserRole === 'co-writer';

  const extractErrorMessage = async (res: Response, fallback: string) => {
    try {
      const errBody = await res.json();
      if (errBody?.error) return String(errBody.error);
    } catch {
      // ignore non-JSON body
    }
    if (res.status === 401) return 'Sign in to sync and manage Scene Takes across collaborators.';
    return fallback;
  };

  const loadTakes = useCallback(async () => {
    if (!documentId || !activeSceneId) return;
    setIsLoading(true);
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/scene-revisions?sceneId=${encodeURIComponent(activeSceneId)}`,
        { headers: authHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        setTakes(Array.isArray(data.items) ? data.items : []);
        setConnectionState('connected');
      } else {
        setConnectionState(res.status === 401 ? 'auth-required' : 'error');
        const msg = await extractErrorMessage(res, 'Could not load scene takes.');
        setFeedback({ type: 'error', message: msg });
      }
    } catch {
      setConnectionState('error');
      setFeedback({ type: 'error', message: 'Unable to reach backend scene revisions service.' });
    } finally {
      setIsLoading(false);
    }
  }, [documentId, activeSceneId]);

  const loadSnapshots = useCallback(async () => {
    if (!documentId || !activeSceneId) return;
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/scenes/${encodeURIComponent(activeSceneId)}/snapshots`,
        { headers: authHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        setSnapshots(Array.isArray(data.items) ? data.items : []);
      } else if (res.status !== 401) {
        const msg = await extractErrorMessage(res, 'Could not load rollback snapshots.');
        setFeedback((prev) => prev || { type: 'error', message: msg });
      }
    } catch {
      // loadTakes already reports network outages
    }
  }, [documentId, activeSceneId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !activeSceneId) return;
    setSelectedTake(null);
    setIsCreating(false);
    setFeedback(null);
    loadTakes();
    loadSnapshots();
  }, [isOpen, activeSceneId, loadTakes, loadSnapshots]);

  if (!isOpen) return null;

  const openTakeDetail = async (takeId: string) => {
    setFeedback(null);
    setIsBusy(true);
    try {
      const res = await fetch(`/api/v1/scene-revisions/${takeId}`, { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setSelectedTake(data.take);
        setIsCreating(false);
      } else {
        const msg = await extractErrorMessage(res, 'Could not load Take details.');
        setFeedback({ type: 'error', message: msg });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Network error loading Take details.' });
    } finally {
      setIsBusy(false);
    }
  };

  const startNewTake = () => {
    if (!activeSceneId) return;
    const baseBlocks = getCanonicalSceneBlocks(activeSceneId);
    setDraftBlocks(
      baseBlocks.length > 0
        ? baseBlocks.map((b) => ({ ...b, id: crypto.randomUUID() }))
        : [
            createScreenplayBlock({
              id: crypto.randomUUID(),
              type: 'sceneHeading',
              text: scenes.find((s) => s.sceneId === activeSceneId)?.heading || 'INT. SCENE - DAY',
              sceneId: activeSceneId,
            }),
          ]
    );
    setDraftLabel('');
    setDraftDescription('');
    setSelectedTake(null);
    setIsCreating(true);
    setFeedback(null);
  };

  const handleSaveNewTake = async (submitImmediately: boolean) => {
    if (!activeSceneId || isBusy) return;
    setFeedback(null);
    setIsBusy(true);
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/scene-revisions`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sceneId: activeSceneId,
          label: draftLabel.trim() || 'Alternate Scene Take',
          description: draftDescription.trim() || undefined,
          blocksJson: draftBlocks,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      if (!res.ok) {
        const msg = await extractErrorMessage(res, 'Failed to save Take');
        setFeedback({ type: 'error', message: msg });
        return;
      }
      const data = await res.json();

      if (submitImmediately && data.take?.id) {
        const submitRes = await fetch(`/api/v1/scene-revisions/${data.take.id}/submit`, {
          method: 'POST',
          headers: authHeaders(),
        });
        if (!submitRes.ok) {
          const msg = await extractErrorMessage(submitRes, 'Draft saved, but submitting for review failed.');
          setFeedback({ type: 'error', message: msg });
          await loadTakes();
          return;
        }
      }

      setIsCreating(false);
      setFeedback({
        type: 'success',
        message: submitImmediately ? 'Take submitted for Owner review.' : 'Draft Take saved.',
      });
      await loadTakes();
    } catch {
      setFeedback({ type: 'error', message: 'Network error saving Take.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handlePromoteTake = async (take: SceneTakeDetail) => {
    if (!isOwner || isBusy) return;
    setFeedback(null);
    setIsBusy(true);
    const expectedVersion = take.currentSceneVersion ?? take.baseSceneVersion;
    try {
      const res = await fetch(`/api/v1/scene-revisions/${take.id}/promote`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          expectedSceneVersion: expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      if (!res.ok) {
        const msg = await extractErrorMessage(res, 'Could not promote Take');
        setFeedback({ type: 'error', message: msg });
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.blocks)) {
        onApplySceneBlocks(take.sceneId, data.blocks);
      }
      setFeedback({
        type: 'success',
        message: 'Take promoted to main script. Previous version archived for rollback.',
      });
      await loadTakes();
      await loadSnapshots();
      setSelectedTake(null);
    } catch {
      setFeedback({ type: 'error', message: 'Network error promoting Take.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRejectTake = async (takeId: string) => {
    if (!isOwner || isBusy) return;
    setFeedback(null);
    setIsBusy(true);
    try {
      const res = await fetch(`/api/v1/scene-revisions/${takeId}/review`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ decision: 'rejected' }),
      });
      if (!res.ok) {
        const msg = await extractErrorMessage(res, 'Could not reject Take');
        setFeedback({ type: 'error', message: msg });
        return;
      }
      setFeedback({ type: 'success', message: 'Take marked as rejected.' });
      await loadTakes();
      setSelectedTake(null);
    } catch {
      setFeedback({ type: 'error', message: 'Network error updating Take status.' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleRollback = async (snap: SceneSnapshotItem) => {
    if (!isOwner || !activeSceneId || isBusy) return;
    setFeedback(null);
    setIsBusy(true);
    const currentVersion = takes[0]?.currentSceneVersion ?? snap.sceneVersion + 1;
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/scenes/${encodeURIComponent(activeSceneId)}/rollback`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            snapshotId: snap.id,
            expectedSceneVersion: currentVersion,
            idempotencyKey: crypto.randomUUID(),
          }),
        }
      );
      if (!res.ok) {
        const msg = await extractErrorMessage(res, 'Rollback failed');
        setFeedback({ type: 'error', message: msg });
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.blocks)) {
        onApplySceneBlocks(activeSceneId, data.blocks);
      }
      setFeedback({ type: 'success', message: 'Scene restored from snapshot.' });
      await loadTakes();
      await loadSnapshots();
    } catch {
      setFeedback({ type: 'error', message: 'Network error rolling back scene.' });
    } finally {
      setIsBusy(false);
    }
  };

  const statusBadgeClass = (status: SceneTakeSummary['status']) => {
    switch (status) {
      case 'accepted':
        return 'bg-success-container/80 dark:bg-emerald-500/15 text-success dark:text-emerald-300 border-success/30 dark:border-emerald-500/30';
      case 'rejected':
        return 'bg-light-error-container/80 dark:bg-red-500/15 text-light-error dark:text-red-300 border-light-error/30 dark:border-red-500/30';
      case 'submitted':
        return 'bg-warning-container/80 dark:bg-amber-500/15 text-warning dark:text-amber-300 border-warning/30 dark:border-amber-500/30';
      default:
        return 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary border-light-outline-variant dark:border-dark-outline-variant';
    }
  };

  const activeSceneSummary = scenes.find((s) => s.sceneId === activeSceneId);

  if (selectedTake) {
    const authorName =
      selectedTake.author?.displayName || selectedTake.authorDisplayName || 'Co-Writer';
    return (
      <div
        className="no-print fixed inset-0 z-[70] bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col animate-fadeIn"
        role="dialog"
        aria-modal="true"
        aria-label={`Viewing ${authorName}'s Paper`}
      >
        {/* Top Paper Review Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedTake(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to My Paper</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-title text-title-sm truncate">
                  {authorName}&apos;s Paper — {selectedTake.label}
                </h2>
                <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border shrink-0 ${statusBadgeClass(selectedTake.status)}`}>
                  {selectedTake.status}
                </span>
              </div>
              <p className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {activeSceneSummary?.heading || selectedTake.sceneHeading} · Base v{selectedTake.baseSceneVersion}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPaperCompareMode('cowriter')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                  paperCompareMode === 'cowriter'
                    ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Co-Writer Paper</span>
              </button>
              <button
                type="button"
                onClick={() => setPaperCompareMode('side-by-side')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                  paperCompareMode === 'side-by-side'
                    ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>Compare Side-by-Side</span>
              </button>
            </div>

            {isOwner && selectedTake.status !== 'rejected' && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleRejectTake(selectedTake.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-error-container/70 dark:bg-red-500/10 hover:bg-light-error-container dark:hover:bg-red-500/20 border border-light-error/30 dark:border-red-500/30 text-xs font-medium text-light-error dark:text-red-300 disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Ignore</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handlePromoteTake(selectedTake)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-success hover:bg-success/90 text-white text-xs font-semibold disabled:opacity-50 shadow-sm"
                >
                  {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Replace Scene in My Paper</span>
                </button>
              </>
            )}
          </div>
        </header>

        {selectedTake.isStale && (
          <div className="mx-auto mt-4 max-w-3xl px-4 py-2 rounded-lg bg-warning-container/70 dark:bg-amber-500/10 border border-warning/30 dark:border-amber-500/30 text-xs text-warning dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Your main scene changed since this branch was created (now v{selectedTake.currentSceneVersion}). Review before replacing.</span>
          </div>
        )}

        {selectedTake.description && (
          <div className="mx-auto mt-4 max-w-3xl px-4 py-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">{authorName} note:</span>{' '}
            {selectedTake.description}
          </div>
        )}

        {/* Screenplay Paper Canvas */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-8 bg-light-surface-container-low/60 dark:bg-dark-surface-container-lowest">
          {paperCompareMode === 'cowriter' ? (
            <ScreenplayPaperScene
              blocks={selectedTake.blocksJson}
              authorLabel={`${authorName}'s Branch`}
              sceneHeading={activeSceneSummary?.heading || selectedTake.sceneHeading}
            />
          ) : (
            <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <ScreenplayPaperScene
                compact
                blocks={selectedTake.canonicalSceneBlocks || []}
                authorLabel="Your Main Paper (Current)"
                sceneHeading={activeSceneSummary?.heading || selectedTake.sceneHeading}
              />
              <ScreenplayPaperScene
                compact
                blocks={selectedTake.blocksJson}
                authorLabel={`${authorName}'s Paper (Proposed)`}
                sceneHeading={activeSceneSummary?.heading || selectedTake.sceneHeading}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="no-print fixed inset-0 z-[60] bg-light-on-surface/25 dark:bg-black/50 backdrop-blur-[2px] flex justify-end animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Scene Revisions (Takes)"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl h-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant shadow-2xl flex flex-col text-light-on-surface dark:text-dark-on-surface"
      >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0">
            <GitBranch className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {isOwner ? 'Co-Writer Changes' : 'Scene Revisions (Takes)'}
              </h2>
              {connectionState === 'connected' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-success-container/70 dark:bg-emerald-500/15 text-success dark:text-emerald-300 font-mono text-[10px] shrink-0">
                  <Wifi className="w-2.5 h-2.5" />
                  Live API
                </span>
              )}
            </div>
            {activeSceneSummary && (
              <p className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {activeSceneSummary.sceneNumber ? `Scene ${activeSceneSummary.sceneNumber} · ` : ''}
                {activeSceneSummary.heading}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
          aria-label="Close Scene Revisions Drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scene Selector & Tabs */}
      <div className="px-4 py-2.5 border-b border-light-outline-variant dark:border-dark-outline-variant space-y-2 bg-light-surface dark:bg-dark-surface">
        <div className="flex items-center gap-2">
          <select
            aria-label="Select scene for revisions"
            disabled={scenes.length === 0}
            value={activeSceneId || ''}
            onChange={(e) => onSelectSceneId(e.target.value)}
            className="flex-1 min-w-0 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary disabled:opacity-60"
          >
            {scenes.length === 0 ? (
              <option value="">No scenes in script yet</option>
            ) : (
              scenes.map((s, idx) => (
                <option key={s.sceneId} value={s.sceneId}>
                  {s.sceneNumber ? `${s.sceneNumber}. ` : `Scene ${idx + 1}: `}
                  {s.heading}
                </option>
              ))
            )}
          </select>
          {canCreateTake && activeSceneId && (
            <button
              type="button"
              disabled={isBusy}
              onClick={startNewTake}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:bg-light-primary-container dark:hover:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary text-xs font-semibold transition-colors disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              New Take
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('takes')}
              className={`px-2.5 py-1 rounded-md font-medium ${
                activeTab === 'takes'
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border border-light-primary/30 dark:border-dark-primary/30'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              Takes ({takes.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('snapshots')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium ${
                activeTab === 'snapshots'
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border border-light-primary/30 dark:border-dark-primary/30'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <History className="w-3 h-3" />
              Snapshots ({snapshots.length})
            </button>
          </div>
          {activeSceneId && (
            <button
              type="button"
              onClick={() => {
                loadTakes();
                loadSnapshots();
              }}
              disabled={isLoading || isBusy}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high disabled:opacity-50"
              title="Refresh Takes & Snapshots"
              aria-label="Refresh Takes and Snapshots"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`mx-4 mt-3 px-3 py-2 rounded-lg text-xs border flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-success-container/70 dark:bg-emerald-500/10 border-success/30 dark:border-emerald-500/30 text-success dark:text-emerald-300'
              : 'bg-light-error-container dark:bg-dark-error-container border-light-error/30 dark:border-dark-error/30 text-light-on-error-container dark:text-dark-on-error-container'
          }`}
        >
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {isCreating ? (
          <div className="space-y-3">
            <input
              type="text"
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder="Take title (e.g., Tighter ending dialogue)"
              className="w-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            />
            <input
              type="text"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Optional note for the Owner..."
              className="w-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg px-3 py-1.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            />

            <div className="space-y-2">
              {draftBlocks.map((block, idx) => (
                <div key={block.id} className="bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={block.type}
                      disabled={idx === 0}
                      onChange={(e) => {
                        const next = [...draftBlocks];
                        next[idx] = { ...next[idx], type: e.target.value as ScreenplayBlock['type'] };
                        setDraftBlocks(next);
                      }}
                      className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded px-2 py-0.5 text-[11px] text-light-primary dark:text-dark-primary"
                    >
                      {Object.entries(BLOCK_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => setDraftBlocks(draftBlocks.filter((_, i) => i !== idx))}
                        className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={block.text}
                    onChange={(e) => {
                      const next = [...draftBlocks];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setDraftBlocks(next);
                    }}
                    className="w-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded px-2.5 py-1.5 text-xs font-mono text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setDraftBlocks([
                    ...draftBlocks,
                    createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: '' }),
                  ])
                }
                className="w-full py-1.5 rounded-lg border border-dashed border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary"
              >
                + Add Block
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setIsCreating(false)}
                className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSaveNewTake(false)}
                className="px-3 py-1.5 rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface disabled:opacity-50"
              >
                {isBusy ? 'Saving…' : 'Save Draft'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleSaveNewTake(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:bg-light-primary-container dark:hover:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary text-xs font-semibold disabled:opacity-50"
              >
                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Submit for Review
              </button>
            </div>
          </div>
        ) : !activeSceneId ? (
          <div className="text-center py-10 space-y-2">
            <GitBranch className="w-6 h-6 mx-auto text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60" />
            <p className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
              No scene headings detected yet
            </p>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xs mx-auto">
              Add a Scene Heading (such as INT. OFFICE - DAY) to your script first, then create or review alternate Takes here.
            </p>
          </div>
        ) : activeTab === 'takes' ? (
          isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Loader2 className="w-4 h-4 animate-spin text-light-primary dark:text-dark-primary" />
              <span>Loading scene takes…</span>
            </div>
          ) : takes.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isOwner
                  ? 'No co-writer changes for this scene yet. When a co-writer submits a scene change from their paper, click it here to read it directly on paper.'
                  : 'No Takes for this scene yet.'}
              </p>
              {canCreateTake && activeSceneId && (
                <button
                  type="button"
                  onClick={startNewTake}
                  className="px-3 py-1.5 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border border-light-primary/30 dark:border-dark-primary/30 text-xs"
                >
                  Write First Take
                </button>
              )}
            </div>
          ) : (
            takes.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={isBusy}
                onClick={() => openTakeDetail(t.id)}
                className="w-full text-left p-3 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant space-y-1 transition-colors disabled:opacity-60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate">{t.label}</span>
                  <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${statusBadgeClass(t.status)}`}>
                    {t.status}
                  </span>
                </div>
                {t.description && (
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-1">
                    {t.description}
                  </p>
                )}
                <div className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center justify-between">
                  <span>By {t.author?.displayName || t.authorDisplayName || 'Collaborator'}</span>
                  {t.isStale ? (
                    <span className="text-warning dark:text-amber-400">Stale (v{t.baseSceneVersion})</span>
                  ) : (
                    <span>{new Date(t.updatedAt).toLocaleDateString()}</span>
                  )}
                </div>
              </button>
            ))
          )
        ) : snapshots.length === 0 ? (
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant text-center py-8">No rollback snapshots yet for this scene.</p>
        ) : (
          snapshots.map((snap) => {
            const isExpanded = expandedSnapshotId === snap.id;
            return (
              <div
                key={snap.id}
                className="p-3 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                      Scene v{snap.sceneVersion} ({snap.sourceType})
                    </div>
                    <div className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {new Date(snap.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setExpandedSnapshotId(isExpanded ? null : snap.id)}
                      className="px-2 py-1 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                    >
                      {isExpanded ? 'Hide Paper' : 'View Paper'}
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRollback(snap)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container hover:bg-light-primary/20 dark:hover:bg-dark-primary/20 border border-light-primary/30 dark:border-dark-primary/30 text-xs text-light-on-secondary-container dark:text-dark-on-secondary-container disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Rollback Scene
                      </button>
                    )}
                  </div>
                </div>
                {isExpanded && (
                  <ScreenplayPaperScene
                    compact
                    blocks={snap.blocksJson}
                    authorLabel={`Snapshot v${snap.sceneVersion}`}
                  />
                )}
              </div>
            );
          })
        )}
      </div>
      </div>
    </div>
  );
};
