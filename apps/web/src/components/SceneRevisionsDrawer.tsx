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
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-[#111317] border-l border-[#2b2e36] shadow-2xl flex flex-col text-gray-200">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#2b2e36] bg-[#181a1f]">
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">Scene Revisions (Takes)</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#22252c]"
          aria-label="Close Scene Revisions Drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scene Selector & Tabs */}
      <div className="px-4 py-2.5 border-b border-[#2b2e36] space-y-2 bg-[#14161b]">
        <div className="flex items-center gap-2">
          <select
            value={activeSceneId || ''}
            onChange={(e) => onSelectSceneId(e.target.value)}
            className="flex-1 bg-[#181a1f] border border-[#2b2e36] rounded-lg px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500/60"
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
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold transition-colors"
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
              activeTab === 'takes' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-gray-400 hover:text-white'
            }`}
          >
            Takes ({takes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('snapshots')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium ${
              activeTab === 'snapshots' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-gray-400 hover:text-white'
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
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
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
              className="w-full bg-[#181a1f] border border-[#2b2e36] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500/60"
            />
            <input
              type="text"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Optional note for the Owner..."
              className="w-full bg-[#181a1f] border border-[#2b2e36] rounded-lg px-3 py-1.5 text-xs text-gray-300 focus:outline-none focus:border-amber-500/60"
            />

            <div className="space-y-2">
              {draftBlocks.map((block, idx) => (
                <div key={block.id} className="bg-[#181a1f] border border-[#2b2e36] rounded-lg p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={block.type}
                      disabled={idx === 0}
                      onChange={(e) => {
                        const next = [...draftBlocks];
                        next[idx] = { ...next[idx], type: e.target.value as ScreenplayBlock['type'] };
                        setDraftBlocks(next);
                      }}
                      className="bg-[#111317] border border-[#2b2e36] rounded px-2 py-0.5 text-[11px] text-amber-300"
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
                        className="text-[11px] text-gray-500 hover:text-red-400"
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
                    className="w-full bg-[#111317] border border-[#2b2e36] rounded px-2.5 py-1.5 text-xs font-mono text-gray-100 focus:outline-none focus:border-amber-500/50"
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
                className="w-full py-1.5 rounded-lg border border-dashed border-[#2b2e36] text-xs text-gray-400 hover:text-white hover:border-amber-500/40"
              >
                + Add Block
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="px-3 py-1.5 rounded-lg bg-[#181a1f] border border-[#2b2e36] text-xs text-gray-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveNewTake(false)}
                className="px-3 py-1.5 rounded-lg bg-[#22252c] border border-[#2b2e36] text-xs text-white"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={() => handleSaveNewTake(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold"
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
                className="text-xs text-amber-400 hover:underline"
              >
                ← Back to Takes
              </button>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#181a1f] border border-[#2b2e36] uppercase">
                {selectedTake.status}
              </span>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white">{selectedTake.label}</h3>
              <p className="text-xs text-gray-400">
                By {selectedTake.author.displayName} • Base v{selectedTake.baseSceneVersion}
              </p>
            </div>

            {selectedTake.isStale && (
              <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Canonical scene changed (now v{selectedTake.currentSceneVersion}). Review carefully before promoting.</span>
              </div>
            )}

            {/* Side-by-side comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-[#181a1f] border border-[#2b2e36] rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-gray-400 flex items-center gap-1">
                  <Columns className="w-3 h-3" /> Current Main Script
                </div>
                {(selectedTake.canonicalSceneBlocks || []).map((b) => (
                  <div key={b.id} className="text-xs font-mono text-gray-300">
                    <span className="text-[10px] text-gray-500 mr-1.5">[{b.type}]</span>
                    {b.text}
                  </div>
                ))}
              </div>
              <div className="bg-[#181a1f] border border-amber-500/30 rounded-lg p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-amber-300">Proposed Take</div>
                {selectedTake.blocksJson.map((b) => (
                  <div key={b.id} className="text-xs font-mono text-white">
                    <span className="text-[10px] text-amber-400/70 mr-1.5">[{b.type}]</span>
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
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs text-red-300"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => handlePromoteTake(selectedTake)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accept & Use This Version
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'takes' ? (
          isLoading ? (
            <p className="text-xs text-gray-400">Loading scene takes…</p>
          ) : takes.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p className="text-xs text-gray-400">No Takes for this scene yet.</p>
              {canCreateTake && activeSceneId && (
                <button
                  type="button"
                  onClick={startNewTake}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs"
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
                className="w-full text-left p-3 rounded-lg bg-[#181a1f] hover:bg-[#1e2128] border border-[#2b2e36] space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{t.label}</span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#111317] text-amber-300 border border-[#2b2e36]">
                    {t.status}
                  </span>
                </div>
                <div className="text-[11px] text-gray-400 flex items-center justify-between">
                  <span>By {t.author.displayName}</span>
                  {t.isStale && <span className="text-amber-400">Stale (v{t.baseSceneVersion})</span>}
                </div>
              </button>
            ))
          )
        ) : snapshots.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-8">No rollback snapshots yet for this scene.</p>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="p-3 rounded-lg bg-[#181a1f] border border-[#2b2e36] flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-xs font-semibold text-white">
                  Scene v{snap.sceneVersion} ({snap.sourceType})
                </div>
                <div className="text-[11px] text-gray-400">
                  {new Date(snap.createdAt).toLocaleString()}
                </div>
              </div>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => handleRollback(snap)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs text-amber-300"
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
