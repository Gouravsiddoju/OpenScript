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
} from 'lucide-react';
import { CollaboratorRole, ScreenplayBlock, createScreenplayBlock } from '@openscript/screenplay-schema';
import { EditorSceneSummary } from '../utils/sceneRevisionSync';

export interface SceneTakeSummary {
  id: string;
  documentId: string;
  sceneId: string;
  sceneHeading: string;
  label: string;
  description?: string | null;
  status: 'draft' | 'submitted' | 'accepted' | 'rejected' | 'superseded';
  author: { id?: string | null; displayName: string };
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
  const [isCreating, setIsCreating] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftBlocks, setDraftBlocks] = useState<ScreenplayBlock[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const activeSceneId = selectedSceneId || scenes[0]?.sceneId || null;
  const isOwner = currentUserRole === 'owner';
  const canCreateTake = currentUserRole === 'owner' || currentUserRole === 'co-writer';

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
      }
    } catch {
      // ignore transient network errors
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
      }
    } catch {
      // ignore
    }
  }, [documentId, activeSceneId]);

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
    const res = await fetch(`/api/v1/scene-revisions/${takeId}`, { headers: authHeaders() });
    if (res.ok) {
      const data = await res.json();
      setSelectedTake(data.take);
      setIsCreating(false);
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
    if (!activeSceneId) return;
    setFeedback(null);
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
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Failed to save Take' });
        return;
      }

      if (submitImmediately && data.take?.id) {
        await fetch(`/api/v1/scene-revisions/${data.take.id}/submit`, {
          method: 'POST',
          headers: authHeaders(),
        });
      }

      setIsCreating(false);
      setFeedback({
        type: 'success',
        message: submitImmediately ? 'Take submitted for Owner review.' : 'Draft Take saved.',
      });
      await loadTakes();
    } catch {
      setFeedback({ type: 'error', message: 'Network error saving Take.' });
    }
  };

  const handlePromoteTake = async (take: SceneTakeDetail) => {
    if (!isOwner) return;
    setFeedback(null);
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
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Could not promote Take' });
        return;
      }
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
    }
  };

  const handleRejectTake = async (takeId: string) => {
    if (!isOwner) return;
    const res = await fetch(`/api/v1/scene-revisions/${takeId}/review`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ decision: 'rejected' }),
    });
    if (res.ok) {
      setFeedback({ type: 'success', message: 'Take marked as rejected.' });
      await loadTakes();
      setSelectedTake(null);
    }
  };

  const handleRollback = async (snap: SceneSnapshotItem) => {
    if (!isOwner || !activeSceneId) return;
    setFeedback(null);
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
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Rollback failed' });
        return;
      }
      if (Array.isArray(data.blocks)) {
        onApplySceneBlocks(activeSceneId, data.blocks);
      }
      setFeedback({ type: 'success', message: 'Scene restored from snapshot.' });
      await loadTakes();
      await loadSnapshots();
    } catch {
      setFeedback({ type: 'error', message: 'Network error rolling back scene.' });
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant shadow-2xl flex flex-col text-light-on-surface dark:text-dark-on-surface">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-light-primary dark:text-dark-primary" />
          <h2 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">Scene Revisions (Takes)</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
          aria-label="Close Scene Revisions Drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scene Selector & Tabs */}
      <div className="px-4 py-2.5 border-b border-light-outline-variant dark:border-dark-outline-variant space-y-2 bg-light-surface dark:bg-dark-surface">
        <div className="flex items-center gap-2">
          <select
            value={activeSceneId || ''}
            onChange={(e) => onSelectSceneId(e.target.value)}
            className="flex-1 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          >
            {scenes.map((s, idx) => (
              <option key={s.sceneId} value={s.sceneId}>
                {s.sceneNumber ? `${s.sceneNumber}. ` : `Scene ${idx + 1}: `}
                {s.heading}
              </option>
            ))}
          </select>
          {canCreateTake && activeSceneId && (
            <button
              type="button"
              onClick={startNewTake}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:bg-light-primary-container dark:hover:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              New Take
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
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
                onClick={() => setIsCreating(false)}
                className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveNewTake(false)}
                className="px-3 py-1.5 rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={() => handleSaveNewTake(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:bg-light-primary-container dark:hover:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                Submit for Review
              </button>
            </div>
          </div>
        ) : selectedTake ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSelectedTake(null)}
                className="text-xs text-light-primary dark:text-dark-primary hover:underline"
              >
                ← Back to Takes
              </button>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant uppercase">
                {selectedTake.status}
              </span>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">{selectedTake.label}</h3>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                By {selectedTake.author.displayName} • Base v{selectedTake.baseSceneVersion}
              </p>
            </div>

            {selectedTake.isStale && (
              <div className="px-3 py-2 rounded-lg bg-warning-container/70 dark:bg-amber-500/10 border border-warning/30 dark:border-amber-500/30 text-xs text-warning dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Canonical scene changed (now v{selectedTake.currentSceneVersion}). Review carefully before promoting.</span>
              </div>
            )}

            {/* Side-by-side comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1">
                  <Columns className="w-3 h-3" /> Current Main Script
                </div>
                {(selectedTake.canonicalSceneBlocks || []).map((b) => (
                  <div key={b.id} className="text-xs font-mono text-light-on-surface dark:text-dark-on-surface">
                    <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant mr-1.5">[{b.type}]</span>
                    {b.text}
                  </div>
                ))}
              </div>
              <div className="bg-light-surface-container-low dark:bg-dark-surface-container border border-light-primary/40 dark:border-dark-primary/40 rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-light-primary dark:text-dark-primary">Proposed Take</div>
                {selectedTake.blocksJson.map((b) => (
                  <div key={b.id} className="text-xs font-mono text-light-on-surface dark:text-dark-on-surface">
                    <span className="text-[10px] text-light-primary/80 dark:text-dark-primary/80 mr-1.5">[{b.type}]</span>
                    {b.text}
                  </div>
                ))}
              </div>
            </div>

            {isOwner && selectedTake.status !== 'rejected' && (
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleRejectTake(selectedTake.id)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-light-error-container/70 dark:bg-red-500/10 hover:bg-light-error-container dark:hover:bg-red-500/20 border border-light-error/30 dark:border-red-500/30 text-xs text-light-error dark:text-red-300"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => handlePromoteTake(selectedTake)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-success hover:bg-success/90 text-white text-xs font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accept & Use This Version
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'takes' ? (
          isLoading ? (
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading scene takes…</p>
          ) : takes.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">No Takes for this scene yet.</p>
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
                onClick={() => openTakeDetail(t.id)}
                className="w-full text-left p-3 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">{t.label}</span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant">
                    {t.status}
                  </span>
                </div>
                <div className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center justify-between">
                  <span>By {t.author.displayName}</span>
                  {t.isStale && <span className="text-warning dark:text-amber-400">Stale (v{t.baseSceneVersion})</span>}
                </div>
              </button>
            ))
          )
        ) : snapshots.length === 0 ? (
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant text-center py-8">No rollback snapshots yet for this scene.</p>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="p-3 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Scene v{snap.sceneVersion} ({snap.sourceType})
                </div>
                <div className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {new Date(snap.createdAt).toLocaleString()}
                </div>
              </div>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => handleRollback(snap)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container hover:bg-light-primary/20 dark:hover:bg-dark-primary/20 border border-light-primary/30 dark:border-dark-primary/30 text-xs text-light-on-secondary-container dark:text-dark-on-secondary-container"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restore
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
