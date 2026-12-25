import React from 'react';
import {
  StructureBeat,
  StructureTemplateType,
  TreatmentOutline,
} from '@openscript/screenplay-schema';
import { Layers, FileText, Plus, Trash2, Clock } from 'lucide-react';
import { SceneFolder } from '../SceneNavigator';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface TreatmentTabProps {
  treatment: TreatmentOutline;
  onChange: (next: TreatmentOutline) => void;
  canEdit: boolean;
  isImported?: boolean;
  folders?: SceneFolder[];
  scriptWordCount?: number;
  scriptEstimatedPages?: number;
}

const TEMPLATE_LABELS: Record<StructureTemplateType, string> = {
  blank: 'Freeform Treatment',
  'three-act': '3-Act Classic (8 Beats)',
  'save-the-cat': 'Save the Cat (15 Beats)',
  'tv-episodic': 'TV Episodic (Teaser + 5 Acts + Tag)',
};

export const TreatmentTab: React.FC<TreatmentTabProps> = ({
  treatment,
  onChange,
  canEdit,
  isImported = false,
  folders = [],
  scriptWordCount = 0,
  scriptEstimatedPages = 1,
}) => {
  const treatmentWords = treatment.treatmentProse.trim().split(/\s+/).filter(Boolean).length;
  const hasChosenStructure =
    !isImported && (treatment.templateType !== 'blank' || treatment.beats.length > 0);
  const showBeatsSection = hasChosenStructure || (isImported && treatment.beats.length > 0);

  const addBeat = () => {
    if (!canEdit || isImported) return;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `beat-${crypto.randomUUID()}`
        : `beat-${Date.now()}`;
    onChange({
      ...treatment,
      beats: [
        ...treatment.beats,
        {
          id,
          actLabel: 'Act II',
          title: 'New Story Beat',
          description: '',
        },
      ],
    });
  };

  const updateBeat = (id: string, patch: Partial<StructureBeat>) => {
    if (!canEdit) return;
    onChange({
      ...treatment,
      beats: treatment.beats.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const removeBeat = (id: string) => {
    if (!canEdit) return;
    onChange({
      ...treatment,
      beats: treatment.beats.filter((b) => b.id !== id),
    });
  };

  return (
    <div className="space-y-5">
      {/* Metrics & Runtime Comparison Bar */}
      <div className="p-4 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-4 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span>
            Treatment: <strong className="text-light-primary dark:text-dark-primary">{treatmentWords}</strong> words
          </span>
          <span className="opacity-40">·</span>
          <span>
            Screenplay Draft: <strong className="text-light-on-surface dark:text-dark-on-surface">{scriptWordCount}</strong> words
          </span>
          <span className="opacity-40">·</span>
          <span className="inline-flex items-center gap-1 text-success">
            <Clock className="w-3.5 h-3.5" />≈ {scriptEstimatedPages} min screenplay runtime
          </span>
        </div>
        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {isImported ? 'Imported Script — Narrative Treatment Only' : 'Non-destructive outline (script pages untouched)'}
        </span>
      </div>

      {/* Treatment Prose Editor */}
      <section className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-light-primary dark:text-dark-primary" />
          <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Narrative Treatment &amp; Step Outline</h3>
        </div>
        <AutoResizeTextarea
          value={treatment.treatmentProse}
          onChange={(e) => canEdit && onChange({ ...treatment, treatmentProse: e.target.value })}
          readOnly={!canEdit}
          rows={8}
          placeholder="Draft the flowing prose story treatment from opening hook to climax alongside your screenplay..."
          className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 text-sm text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary leading-relaxed"
        />
      </section>

      {/* Story Structure & Beats (Only shown if selected during New Project creation; never selectable later or on imported scripts) */}
      {showBeatsSection && (
        <section className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-light-secondary dark:text-dark-secondary" />
              <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Act Structure &amp; Story Beat Sheet</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-[11px] font-mono text-light-secondary dark:text-dark-secondary">
                {TEMPLATE_LABELS[treatment.templateType] || treatment.templateType}
              </span>
            </div>

            {canEdit && !isImported && (
              <button
                type="button"
                onClick={addBeat}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Beat
              </button>
            )}
          </div>

          <div className="space-y-3">
            {treatment.beats.map((beat, idx) => (
              <div
                key={beat.id}
                className="p-3.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant w-6">#{idx + 1}</span>
                  <input
                    type="text"
                    value={beat.actLabel}
                    onChange={(e) => updateBeat(beat.id, { actLabel: e.target.value })}
                    readOnly={!canEdit}
                    placeholder="Act I"
                    className="w-24 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-[11px] font-mono text-light-primary dark:text-dark-primary focus:outline-none"
                  />
                  <input
                    type="text"
                    value={beat.title}
                    onChange={(e) => updateBeat(beat.id, { title: e.target.value })}
                    readOnly={!canEdit}
                    placeholder="Beat Milestone Title"
                    className="flex-1 min-w-[160px] rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 text-xs font-semibold text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                  {folders.length > 0 && (
                    <select
                      value={beat.linkedFolderId || ''}
                      onChange={(e) => updateBeat(beat.id, { linkedFolderId: e.target.value || undefined })}
                      disabled={!canEdit}
                      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-[11px] text-light-on-surface dark:text-dark-on-surface focus:outline-none"
                      title="Link beat to Act Folder in Scene Navigator"
                    >
                      <option value="">No linked Act folder</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          Act Folder: {f.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => removeBeat(beat.id)}
                      className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 cursor-pointer"
                      title="Delete beat"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <AutoResizeTextarea
                  value={beat.description}
                  onChange={(e) => updateBeat(beat.id, { description: e.target.value })}
                  readOnly={!canEdit}
                  rows={2}
                  placeholder="Describe the story turn or emotional payoff here..."
                  className="w-full rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
