import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  GitBranch,
  Plus,
  RotateCcw,
  AlertTriangle,
  History,
  Columns,
  Loader2,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import { BottomSheetModal } from './BottomSheetModal';
import { UpgradeModal } from './UpgradeModal';
import {
  canCreateCheckpoint,
  hasAiQuotaRemaining,
  featureUnlockMessage,
  planLabel,
  PLAN_TIER_ORDER,
} from '../utils/entitlements';
import { ScreenplayBlock } from '@openscript/screenplay-schema';
import { blocksToHtml, parseFountain } from '@openscript/fountain';

export interface DraftCheckpoint {
  id: string;
  documentId: string;
  revisionNumber: number;
  name: string;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
  contentSnapshot?: unknown;
}

export interface DraftCheckpointDetail extends DraftCheckpoint {
  contentSnapshot: unknown;
}

export interface DraftCheckpointListResult {
  checkpoints: DraftCheckpoint[];
}

interface DraftHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
  authHeaders: (extra?: Record<string, string>) => Record<string, string>;
  planTier: 'free' | 'pro' | 'studio';
  bonusAiCredits?: number;
  aiCreditsUsed?: number;
  onCheckpointCreated?: (checkpoint: DraftCheckpoint) => void;
  onCheckpointRestored?: (result: { revisionNumber: number; preRestoreSnapshotId: string }) => void;
  onPreviewCheckpoint?: (checkpointId: string) => void;
  currentFountainText?: string;
  /** Canonical current document payload (blocks + metadata) as held by the client, including unsaved edits. */
  currentContent?: unknown;
  /** Revision the client last observed the document at; sent to the API for optimistic concurrency. */
  currentRevision?: number;
}

interface RestoreState {
  checkpoint: DraftCheckpoint | null;
  isRestoring: boolean;
  isPrecedingSnapshotCreated: boolean;
  preRestoreSnapshotId: string | null;
  error: string | null;
  success: string | null;
}

const formatDate = (iso: string | null | undefined): string => {
  if (!iso) return 'Unknown date';
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown date';
  }
};

const extractFirstBlocks = (snapshot: unknown): ScreenplayBlock[] => {
  try {
    if (Array.isArray(snapshot)) return snapshot as ScreenplayBlock[];
    if (snapshot && typeof snapshot === 'object' && 'content' in snapshot) {
      const inner = (snapshot as any).content;
      if (Array.isArray(inner)) return inner as ScreenplayBlock[];
    }
  } catch {}
  return [];
};

interface BlockDiff {
  added: ScreenplayBlock[];
  removed: ScreenplayBlock[];
  modified: { current: ScreenplayBlock; checkpoint: ScreenplayBlock }[];
  common: number;
}

const blockFingerprint = (b: ScreenplayBlock): string => {
  const anyB = b as any;
  return `${anyB?.type ?? 'unknown'}|${JSON.stringify(anyB?.text ?? anyB?.content ?? '')}`;
};

// Real block-level diff between the current screenplay and a checkpoint snapshot.
// Aligns blocks by index and classifies each as added / removed / modified so the
// preview shows actual content changes, not just totals or a truncated HTML render.
const diffBlocks = (current: ScreenplayBlock[], checkpoint: ScreenplayBlock[]): BlockDiff => {
  const added: ScreenplayBlock[] = [];
  const removed: ScreenplayBlock[] = [];
  const modified: { current: ScreenplayBlock; checkpoint: ScreenplayBlock }[] = [];
  const common = Math.min(current.length, checkpoint.length);
  for (let i = 0; i < common; i++) {
    if (blockFingerprint(current[i]) !== blockFingerprint(checkpoint[i])) {
      modified.push({ current: current[i], checkpoint: checkpoint[i] });
    }
  }
  for (let i = common; i < checkpoint.length; i++) added.push(checkpoint[i]);
  for (let i = common; i < current.length; i++) removed.push(current[i]);
  return { added, removed, modified, common };
};

const blockText = (b: ScreenplayBlock): string => {
  const anyB = b as any;
  const text = anyB?.text ?? anyB?.content;
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.map((t: any) => (typeof t === 'string' ? t : JSON.stringify(t))).join(' ');
  return '';
};

const previewSnapshotAsHtml = (snapshot: unknown): string => {
  const blocks = extractFirstBlocks(snapshot);
  try {
    return blocksToHtml(blocks);
  } catch {
    return '';
  }
};

export const DraftHistoryDrawer: React.FC<DraftHistoryDrawerProps> = ({
  isOpen,
  onClose,
  documentId,
  authHeaders,
  planTier,
  bonusAiCredits = 0,
  aiCreditsUsed = 0,
  onCheckpointCreated,
  onCheckpointRestored,
  onPreviewCheckpoint,
  currentFountainText,
  currentContent,
  currentRevision,
}) => {
  const [checkpoints, setCheckpoints] = useState<DraftCheckpoint[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [checkpointName, setCheckpointName] = useState('');
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<DraftCheckpointDetail | null>(null);
  const [selectedCheckpointContent, setSelectedCheckpointContent] = useState<string | null>(null);
  const [previewDiff, setPreviewDiff] = useState<BlockDiff | null>(null);
  const [restoreState, setRestoreState] = useState<RestoreState>({
    checkpoint: null,
    isRestoring: false,
    isPrecedingSnapshotCreated: false,
    preRestoreSnapshotId: null,
    error: null,
    success: null,
  });
  const [upgradeFeature, setUpgradeFeature] = useState<'checkpoint' | 'ai' | null>(null);

  const planLabelStr = planLabel(planTier);
  const canCheckpoint = canCreateCheckpoint(planTier);
  const hasAiQuota = hasAiQuotaRemaining(planTier, aiCreditsUsed, bonusAiCredits);

  const extractErrorMessage = async (res: Response, fallback: string) => {
    try {
      const errBody = await res.json();
      if (errBody?.error) return String(errBody.error);
    } catch {}
    if (res.status === 401) return 'Sign in to sync and manage Draft Checkpoints across collaborators.';
    if (res.status === 403) return 'Draft Checkpoints require a Pro Writer or Co-Write Room plan.';
    return fallback;
  };

  const loadCheckpoints = useCallback(async () => {
    if (!documentId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/checkpoints`,
        { headers: authHeaders() }
      );
      if (res.ok) {
        const data: DraftCheckpointListResult = await res.json();
        setCheckpoints(Array.isArray(data.checkpoints) ? data.checkpoints : []);
      } else if (res.status === 401) {
        setError('Sign in to sync and manage Draft Checkpoints.');
      } else {
        const msg = await extractErrorMessage(res, 'Could not load draft checkpoints.');
        setError(msg);
      }
    } catch {
      setError('Unable to reach backend draft checkpoints service.');
    } finally {
      setIsLoading(false);
    }
  }, [documentId, authHeaders]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedCheckpoint(null);
    setSelectedCheckpointContent(null);
    setPreviewDiff(null);
    setCheckpointName('');
    setSuccess(null);
    loadCheckpoints();
  }, [isOpen, documentId, loadCheckpoints]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const openCheckpointPreview = async (checkpoint: DraftCheckpoint) => {
    setSelectedCheckpoint(checkpoint as DraftCheckpointDetail);
    setIsLoadingDetail(true);
    setPreviewDiff(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/checkpoints/${checkpoint.id}`,
        { headers: authHeaders() }
      );
      if (res.ok) {
        const data: { checkpoint: DraftCheckpointDetail } = await res.json();
        setSelectedCheckpoint(data.checkpoint);
        const html = previewSnapshotAsHtml(data.checkpoint.contentSnapshot);
        setSelectedCheckpointContent(html);
        // Real diff: current client content vs the checkpoint snapshot (block level).
        const currentBlocks = currentContent
          ? extractFirstBlocks(currentContent)
          : (currentFountainText ? parseFountain(currentFountainText) : []);
        const checkpointBlocks = extractFirstBlocks(data.checkpoint.contentSnapshot);
        setPreviewDiff(diffBlocks(currentBlocks, checkpointBlocks));
      } else if (res.status === 401) {
        setError('Sign in to view draft checkpoints.');
      } else {
        const msg = await extractErrorMessage(res, 'Could not load checkpoint preview.');
        setError(msg);
      }
    } catch {
      setError('Network error loading checkpoint preview.');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const createCheckpoint = async () => {
    const name = checkpointName.trim();
    if (!name) return;
    setIsCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/checkpoints`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name }),
      });
      if (res.ok) {
        const data: { checkpoint: DraftCheckpoint } = await res.json();
        setCheckpointName('');
        setSuccess(`Checkpoint "${data.checkpoint.name}" saved.`);
        onCheckpointCreated?.(data.checkpoint);
        await loadCheckpoints();
      } else if (res.status === 403) {
        setUpgradeFeature('checkpoint');
      } else {
        const msg = await extractErrorMessage(res, 'Could not create checkpoint.');
        setError(msg);
      }
    } catch {
      setError('Network error creating checkpoint.');
    } finally {
      setIsCreating(false);
    }
  };

  const requestRestore = (checkpoint: DraftCheckpoint) => {
    setRestoreState({
      checkpoint,
      isRestoring: false,
      isPrecedingSnapshotCreated: false,
      preRestoreSnapshotId: null,
      error: null,
      success: null,
    });
  };

  const performRestore = async () => {
    const checkpoint = restoreState.checkpoint;
    if (!checkpoint) return;
    setRestoreState((prev) => ({ ...prev, isRestoring: true }));
    try {
      const res = await fetch(
        `/api/v1/documents/${documentId}/checkpoints/${checkpoint.id}/restore`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          // Send the client's observed revision (optimistic concurrency) and the true
          // current content (including unsaved edits) so the server snapshots it before
          // overwriting and refuses to clobber a concurrent modification.
          body: JSON.stringify({
            expectedRevision: currentRevision,
            currentContent: currentContent,
          }),
        }
      );
      if (res.ok) {
        const data: {
          restored: { revisionNumber: number; preRestoreSnapshotId: string };
        } = await res.json();
        setRestoreState((prev) => ({
          ...prev,
          isRestoring: false,
          isPrecedingSnapshotCreated: true,
          preRestoreSnapshotId: data.restored.preRestoreSnapshotId,
          success: 'Checkpoint restored. Current work was saved as a recoverable snapshot before restoration.',
        }));
        onCheckpointRestored?.(data.restored);
        setSelectedCheckpoint(null);
        setSelectedCheckpointContent(null);
        setPreviewDiff(null);
        await loadCheckpoints();
      } else if (res.status === 409) {
        setRestoreState((prev) => ({
          ...prev,
          isRestoring: false,
          error: 'Restore failed: a concurrent revision conflict occurred. Reload and try again. Your current work is intact.',
        }));
      } else if (res.status === 403) {
        setRestoreState((prev) => ({ ...prev, isRestoring: false }));
        setUpgradeFeature('checkpoint');
      } else {
        const msg = await extractErrorMessage(res, 'Could not restore checkpoint.');
        setRestoreState((prev) => ({ ...prev, isRestoring: false, error: msg }));
      }
    } catch {
      setRestoreState((prev) => ({
        ...prev,
        isRestoring: false,
        error: 'Network error during restore. Your current work was preserved.',
      }));
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <BottomSheetModal onClose={onClose} sheetClassName="max-w-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 dark:bg-dark-primary/10 flex items-center justify-center text-primary dark:text-dark-primary">
              <GitBranch className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-light-on-surface dark:text-dark-on-surface">Draft History</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                Checkpoints &amp; versions for this screenplay
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!canCheckpoint && (
            <div className="p-4 rounded-xl bg-warning/10 dark:bg-warning/10 border border-warning/30 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-warning" />
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-warning dark:text-warning">Plan Required</h3>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Draft Checkpoints are available on Pro Writer and Co-Write Room plans. You are currently on {planLabelStr}.
                </p>
                <button
                  onClick={() => setUpgradeFeature('checkpoint')}
                  className="mt-2 min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-primary dark:bg-dark-primary hover:opacity-90 text-xs font-mono text-on-primary dark:text-on-dark-primary transition-colors cursor-pointer"
                >
                  Upgrade to Unlock
                </button>
              </div>
            </div>
          )}

          {/* Draft Checkpoints are local snapshots and do not consume AI credits. */}

          <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <div className="flex-1 space-y-1.5">
              <label className="text-[11px] font-mono uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Checkpoint Name
              </label>
              <input
                type="text"
                value={checkpointName}
                onChange={(e) => setCheckpointName(e.target.value)}
                disabled={!canCheckpoint || isCreating}
                placeholder={canCheckpoint ? 'e.g. Act 3 final polish' : 'Upgrade to create checkpoints'}
                className="w-full px-3 py-2 text-sm bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/50 focus:outline-none focus:border-primary dark:focus:border-dark-primary disabled:opacity-50"
                maxLength={100}
              />
            </div>
            <button
              onClick={createCheckpoint}
              disabled={!canCheckpoint || isCreating || !checkpointName.trim()}
              className="min-h-[44px] sm:min-h-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-primary dark:bg-dark-primary hover:opacity-90 active:scale-[0.98] disabled:opacity-40 text-on-primary dark:text-on-dark-primary font-semibold text-xs font-mono shadow-sm transition-all cursor-pointer"
            >
              {isCreating ? (
                <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...</>
              ) : (
                <><Plus className="w-3.5 h-3.5" /> Save Checkpoint</>
              )}
            </button>
          </div>

          {error && (
            <div className="p-3 bg-red-500/10 dark:bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5 text-xs text-red-500 font-mono">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-success/10 dark:bg-success/10 border border-success/30 rounded-xl flex items-start gap-2.5 text-xs text-success font-mono">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="ml-2 text-xs font-mono">Loading checkpoints...</span>
            </div>
          ) : checkpoints.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <History className="w-10 h-10 mx-auto text-light-on-surface-variant/40 dark:text-dark-on-surface-variant/40" />
              <p className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">No checkpoints yet</p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Save a checkpoint to capture this version of your screenplay.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {checkpoints.map((cp) => (
                <li key={cp.id} className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                        {cp.name}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        rev {cp.revisionNumber}
                      </span>
                    </div>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 font-mono">
                      {formatDate(cp.createdAt)}
                      {cp.createdBy ? ` · ${cp.createdBy}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => openCheckpointPreview(cp)}
                      className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-primary dark:hover:text-dark-primary hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                      title="Preview version"
                      aria-label={`Preview version: ${cp.name}`}
                    >
                      <Columns className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => requestRestore(cp)}
                      className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-warning dark:hover:text-warning hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                      title="Restore this checkpoint"
                      aria-label={`Restore checkpoint: ${cp.name}`}
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {(selectedCheckpoint || selectedCheckpointContent) && (
            <div className="space-y-3 border-t border-light-outline-variant dark:border-dark-outline-variant pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-light-on-surface dark:text-dark-on-surface">Version Preview</h3>
                <button
                  onClick={() => { setSelectedCheckpoint(null); setSelectedCheckpointContent(null); setPreviewDiff(null); }}
                  className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                  title="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                    <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">Current</span>
                  </div>
                  <pre className="mt-2 text-[11px] font-mono whitespace-pre-wrap text-light-on-surface-variant dark:text-dark-on-surface-variant max-h-40 overflow-auto">
                    {currentFountainText ? currentFountainText.slice(0, 400) : 'No content loaded'}
                  </pre>
                </div>
                <div className="p-3 rounded-xl bg-primary/5 dark:bg-dark-primary/5 border border-primary/20">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-primary dark:text-dark-primary" />
                    <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">Checkpoint</span>
                  </div>
                  <pre className="mt-2 text-[11px] font-mono whitespace-pre-wrap text-light-on-surface-variant dark:text-dark-on-surface-variant max-h-40 overflow-auto">
                    {selectedCheckpointContent ? selectedCheckpointContent.slice(0, 400) : (isLoadingDetail ? 'Loading...' : 'Preview unavailable')}
                  </pre>
                </div>
              </div>
              {previewDiff && (
                <div className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <p className="mb-1">
                    Blocks: +{previewDiff.added.length} added / -{previewDiff.removed.length} removed / ~{previewDiff.modified.length} modified / {previewDiff.common} common
                  </p>
                  {(previewDiff.added.length > 0 || previewDiff.removed.length > 0 || previewDiff.modified.length > 0) && (
                    <ul className="space-y-1 max-h-48 overflow-auto">
                      {previewDiff.modified.map((m, i) => (
                        <li key={`mod-${i}`} className="pl-2 border-l-2 border-warning">
                          <span className="text-warning">~ modified</span>{' '}
                          <span className="text-light-on-surface dark:text-dark-on-surface">{blockText(m.checkpoint).slice(0, 120) || '(empty)'}</span>
                        </li>
                      ))}
                      {previewDiff.added.map((b, i) => (
                        <li key={`add-${i}`} className="pl-2 border-l-2 border-success">
                          <span className="text-success">+ added</span>{' '}
                          <span className="text-light-on-surface dark:text-dark-on-surface">{blockText(b).slice(0, 120) || '(empty)'}</span>
                        </li>
                      ))}
                      {previewDiff.removed.map((b, i) => (
                        <li key={`rem-${i}`} className="pl-2 border-l-2 border-red-500">
                          <span className="text-red-500">- removed</span>{' '}
                          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{blockText(b).slice(0, 120) || '(empty)'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <p className="text-[10px] font-mono text-light-on-surface-variant/70 dark:text-dark-on-surface-variant/70">
                Preview only — your current draft is not modified.
              </p>
            </div>
          )}

          {restoreState.checkpoint && (
            <div className="space-y-3 border-t border-light-outline-variant dark:border-dark-outline-variant pt-4">
              <div className="p-4 rounded-xl bg-warning/10 dark:bg-warning/10 border border-warning/30">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 shrink-0 text-warning" />
                  <h3 className="text-sm font-bold text-warning dark:text-warning">Restore Confirmation</h3>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-2">
                  Restore &ldquo;{restoreState.checkpoint.name}&rdquo; (rev {restoreState.checkpoint.revisionNumber})?
                  <br />
                  Your current work will be saved as a recoverable snapshot before restoration.
                </p>
                {restoreState.error && (
                  <p className="mt-2 text-xs text-red-500 font-mono">{restoreState.error}</p>
                )}
                {restoreState.success && (
                  <p className="mt-2 text-xs text-success font-mono">{restoreState.success}</p>
                )}
                <div className="mt-3 flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => setRestoreState((prev) => ({ ...prev, checkpoint: null, error: null, success: null }))}
                    disabled={restoreState.isRestoring}
                    className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high text-xs font-mono text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={performRestore}
                    disabled={restoreState.isRestoring}
                    className="min-h-[44px] sm:min-h-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-warning hover:bg-warning/90 active:scale-[0.98] disabled:opacity-40 text-warning-foreground font-semibold text-xs font-mono shadow-sm transition-all cursor-pointer"
                  >
                    {restoreState.isRestoring ? (
                      <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Restoring...</>
                    ) : (
                      <><RotateCcw className="w-3.5 h-3.5" /> Restore</>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </BottomSheetModal>

      <UpgradeModal
        isOpen={upgradeFeature === 'checkpoint' || upgradeFeature === 'ai'}
        onClose={() => setUpgradeFeature(null)}
        feature={upgradeFeature === 'ai' ? 'ai' : 'checkpoint'}
        currentPlan={planTier}
      />
    </>
  );
};
