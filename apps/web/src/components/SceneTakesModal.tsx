import React, { useState } from 'react';
import { X, Film, CheckCircle, Plus, Star, Lock, User, Clock } from 'lucide-react';
import { CollaboratorRole, SceneTake, canFinalizeSceneTake, canProposeSceneTakes } from '@openscript/screenplay-schema';
import { SceneItem } from './SceneNavigator';

interface SceneTakesModalProps {
  isOpen: boolean;
  onClose: () => void;
  scene: SceneItem | null;
  takes: SceneTake[];
  currentUserRole: CollaboratorRole;
  currentUserName: string;
  onFinalizeTake: (take: SceneTake) => void;
  onProposeTake: (sceneId: number, title: string, content: string) => void;
}

export const SceneTakesModal: React.FC<SceneTakesModalProps> = ({
  isOpen,
  onClose,
  scene,
  takes,
  currentUserRole,
  currentUserName,
  onFinalizeTake,
  onProposeTake,
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [takeTitle, setTakeTitle] = useState('');
  const [takeContent, setTakeContent] = useState('');

  if (!isOpen || !scene) return null;

  const canFinalize = canFinalizeSceneTake(currentUserRole);
  const canPropose = canProposeSceneTakes(currentUserRole);

  const sceneTakes = takes.filter((t) => t.sceneId === scene.id);

  const handleStartCreate = () => {
    setIsCreating(true);
    setTakeTitle(`Take ${sceneTakes.length + 1} (Alternate Cut)`);
    setTakeContent(scene.fountainText || '');
  };

  const handleSaveTake = (e: React.FormEvent) => {
    e.preventDefault();
    if (!takeTitle.trim() || !takeContent.trim()) return;
    onProposeTake(scene.id, takeTitle.trim(), takeContent.trim());
    setIsCreating(false);
    setTakeTitle('');
    setTakeContent('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 dark:bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl w-full max-w-2xl studio-dialog-shadow overflow-hidden flex flex-col max-h-[85vh] text-light-on-surface dark:text-dark-on-surface">
        {/* Header */}
        <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-light-primary dark:text-dark-primary uppercase tracking-wider">
                  Scene {scene.id} Alternate Takes
                </span>
                <span className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant">
                  {sceneTakes.length} {sceneTakes.length === 1 ? 'Take' : 'Takes'}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface truncate max-w-md">
                {scene.slugline || 'Scene Heading'}
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Action Bar */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {canFinalize
                ? 'Review takes below and select the winning take to activate in the master script.'
                : 'Co-writers can propose alternate scene drafts for the Owner to finalize.'}
            </p>
            {canPropose && !isCreating && (
              <button
                onClick={handleStartCreate}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary text-xs font-mono font-semibold transition-opacity hover:opacity-90 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Propose Take</span>
              </button>
            )}
          </div>

          {scene.hasRevisions && (
            <div className="flex items-center gap-2.5 p-3 rounded-xl bg-revision-pink/10 border border-revision-pink/30 text-xs text-revision-pink font-mono">
              <span className="text-base font-bold leading-none">*</span>
              <span><strong>Active Revision Draft:</strong> This scene contains lines revised with right-margin asterisks (*). Compare with Take 1 Baseline below.</span>
            </div>
          )}

          {/* Create New Take Form */}
          {isCreating && (
            <form onSubmit={handleSaveTake} className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-primary/40 dark:border-dark-primary/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-light-primary dark:text-dark-primary font-mono">Propose New Alternate Scene Take</span>
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div>
                <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant block mb-1">Take Title / Variation Name</label>
                <input
                  type="text"
                  value={takeTitle}
                  onChange={(e) => setTakeTitle(e.target.value)}
                  placeholder="e.g., Take 2 (Faster Action Beat)"
                  className="w-full px-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant block mb-1">Fountain Script Content</label>
                <textarea
                  rows={6}
                  value={takeContent}
                  onChange={(e) => setTakeContent(e.target.value)}
                  className="w-full px-3 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs font-mono text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary resize-y"
                  placeholder="Write alternate dialogue or action blocks here..."
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!takeTitle.trim() || !takeContent.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-mono font-semibold bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary shadow-sm disabled:opacity-40 cursor-pointer"
                >
                  Save &amp; Propose Take
                </button>
              </div>
            </form>
          )}

          {/* Takes Roster */}
          <div className="space-y-3">
            {sceneTakes.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-dashed border-light-outline-variant dark:border-dark-outline-variant space-y-2">
                <Film className="w-8 h-8 text-light-on-surface-variant/50 dark:text-dark-on-surface-variant/50 mx-auto" />
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">No alternate takes recorded for this scene yet.</p>
                {canPropose && (
                  <button
                    onClick={handleStartCreate}
                    className="px-3 py-1.5 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary text-xs font-mono font-semibold transition-opacity hover:opacity-90 cursor-pointer"
                  >
                    + Create First Alternate Take
                  </button>
                )}
              </div>
            ) : (
              sceneTakes.map((take) => (
                <div
                  key={take.id}
                  className={`p-4 rounded-xl border transition-all space-y-3 ${
                    take.isFinalized
                      ? 'bg-light-primary-container/25 dark:bg-dark-primary-container/25 border-light-primary dark:border-dark-primary ring-1 ring-light-primary/20 dark:ring-dark-primary/20'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-light-primary dark:bg-dark-primary"></span>
                      <h4 className="text-xs font-bold text-light-on-surface dark:text-dark-on-surface font-mono">{take.title}</h4>
                    </div>

                    {take.isFinalized ? (
                      <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-[10px] font-mono font-bold shadow-sm">
                        <Star className="w-3 h-3 fill-current" />
                        <span>WINNING TAKE (ACTIVE)</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant text-[10px] font-mono">
                        Alternate Draft
                      </span>
                    )}
                  </div>

                  {/* Script Preview Snippet with Revision Highlights */}
                  <div className="p-3 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant max-h-40 overflow-y-auto font-mono text-[11px] leading-relaxed text-light-on-surface dark:text-dark-on-surface space-y-1">
                    {take.fountainText.split('\n').map((line, lineIdx) => {
                      const isLineRevised = line.includes(' *') || line.endsWith('*');
                      return (
                        <div
                          key={lineIdx}
                          className={`flex items-center justify-between ${
                            isLineRevised
                              ? 'bg-revision-pink/10 text-revision-pink font-semibold px-2 py-0.5 rounded border-l-2 border-revision-pink'
                              : ''
                          }`}
                        >
                          <span>{line}</span>
                          {isLineRevised && (
                            <span className="px-1.5 py-0.5 rounded bg-revision-pink text-white text-[9px] font-bold font-mono tracking-wider shrink-0 ml-2">
                              REVISED *
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Metadata and Controls */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <User className="w-3 h-3 text-light-primary dark:text-dark-primary" />
                        <span>{take.authorName} ({take.authorRole})</span>
                      </span>
                      <span className="flex items-center gap-1 opacity-75">
                        <Clock className="w-3 h-3" />
                        <span>{new Date(take.createdAt).toLocaleDateString()}</span>
                      </span>
                    </div>

                    <div>
                      {take.isFinalized ? (
                        <span className="text-success font-semibold flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>Currently Live in Script</span>
                        </span>
                      ) : canFinalize ? (
                        <button
                          onClick={() => onFinalizeTake(take)}
                          className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs shadow-sm transition-opacity cursor-pointer"
                        >
                          <Star className="w-3 h-3" />
                          <span>Set as Winning Take ⭐</span>
                        </button>
                      ) : (
                        <span className="opacity-70 text-[10px] italic flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>Owner Finalization Required</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-xs font-mono rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
