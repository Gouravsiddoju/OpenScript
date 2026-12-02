import React, { useState } from 'react';
import {
  StructureBeat,
  StructureTemplateType,
  TreatmentOutline,
} from '@openscript/screenplay-schema';
import { Layers, FileText, Plus, Trash2, Clock } from 'lucide-react';
import { generateStructureTemplate } from '../../utils/writersRoomSync';
import { SceneFolder } from '../SceneNavigator';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface TreatmentTabProps {
  treatment: TreatmentOutline;
  onChange: (next: TreatmentOutline) => void;
  canEdit: boolean;
  folders?: SceneFolder[];
  scriptWordCount?: number;
  scriptEstimatedPages?: number;
}

const TEMPLATE_LABELS: Record<StructureTemplateType, string> = {
  blank: 'Blank Custom Structure',
  'three-act': '3-Act Classic (8 Beats)',
  'save-the-cat': 'Save the Cat (15 Beats)',
  'tv-episodic': 'TV Episodic (Teaser + 5 Acts + Tag)',
};

export const TreatmentTab: React.FC<TreatmentTabProps> = ({
  treatment,
  onChange,
  canEdit,
  folders = [],
  scriptWordCount = 0,
  scriptEstimatedPages = 1,
}) => {
  const [pendingTemplate, setPendingTemplate] = useState<StructureTemplateType | null>(null);
  const treatmentWords = treatment.treatmentProse.trim().split(/\s+/).filter(Boolean).length;

  const applyTemplate = (templateType: StructureTemplateType, bypassConfirm = false) => {
    if (!canEdit) return;
    if (!bypassConfirm && treatment.beats.length > 0) {
      setPendingTemplate(templateType);
      return;
    }
    setPendingTemplate(null);
    onChange({
      ...treatment,
      templateType,
      beats: generateStructureTemplate(templateType),
    });
  };

  const addBeat = () => {
    if (!canEdit) return;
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
    <div className="space-y-6">
      {/* Metrics & Runtime Comparison Bar */}
      <div className="p-4 rounded-xl bg-[#131519] border border-[#23262f] flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-4 text-gray-300">
          <span>
            Treatment: <strong className="text-amber-400">{treatmentWords}</strong> words
          </span>
          <span className="text-gray-600">·</span>
          <span>
            Screenplay Draft: <strong className="text-sky-300">{scriptWordCount}</strong> words
          </span>
          <span className="text-gray-600">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <Clock className="w-3.5 h-3.5" />≈ {scriptEstimatedPages} min screenplay runtime
          </span>
        </div>
        <span className="text-[11px] text-gray-500">Non-destructive outline (script pages untouched)</span>
      </div>

      {/* Treatment Prose Editor */}
      <section className="p-5 rounded-xl bg-[#131519] border border-[#23262f] space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-white">Narrative Treatment & Step Outline</h3>
        </div>
        <AutoResizeTextarea
          value={treatment.treatmentProse}
          onChange={(e) => canEdit && onChange({ ...treatment, treatmentProse: e.target.value })}
          readOnly={!canEdit}
          rows={8}
          placeholder="Draft the flowing prose story treatment from opening hook to climax before or alongside screenplay formatting..."
          className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-4 py-3 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60 leading-relaxed"
        />
      </section>

      {/* Act Structure & Story Beat Framework */}
      <section className="p-5 rounded-xl bg-[#131519] border border-[#23262f] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Act Structure & Story Beat Sheet</h3>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={treatment.templateType}
                onChange={(e) => applyTemplate(e.target.value as StructureTemplateType)}
                className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500/60"
              >
                {Object.entries(TEMPLATE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={addBeat}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Beat
              </button>
            </div>
          )}
        </div>

        {pendingTemplate && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-200">
              Replace current beat sheet with <strong>{TEMPLATE_LABELS[pendingTemplate]}</strong>? (Your screenplay pages and treatment prose will not be altered.)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyTemplate(pendingTemplate, true)}
                className="px-2.5 py-1 rounded bg-amber-500 text-black font-semibold"
              >
                Replace Beats
              </button>
              <button
                type="button"
                onClick={() => setPendingTemplate(null)}
                className="px-2.5 py-1 rounded bg-[#181b22] text-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {treatment.beats.length === 0 ? (
          <div className="p-6 rounded-lg bg-[#0d0e12] border border-dashed border-[#262933] text-center space-y-2">
            <p className="text-xs text-gray-400">
              No structural beats yet. Load an optional framework (3-Act, Save the Cat, TV Episodic) or add your own custom beats.
            </p>
            {canEdit && (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {(['three-act', 'save-the-cat', 'tv-episodic'] as StructureTemplateType[]).map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => applyTemplate(tpl, true)}
                    className="px-2.5 py-1 rounded-lg bg-[#161920] hover:bg-[#1e222b] border border-[#2b2f3c] text-xs text-sky-300"
                  >
                    Load {TEMPLATE_LABELS[tpl]}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {treatment.beats.map((beat, idx) => (
              <div
                key={beat.id}
                className="p-3.5 rounded-lg bg-[#0d0e12] border border-[#22252e] space-y-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono text-gray-500 w-6">#{idx + 1}</span>
                  <input
                    type="text"
                    value={beat.actLabel}
                    onChange={(e) => updateBeat(beat.id, { actLabel: e.target.value })}
                    readOnly={!canEdit}
                    placeholder="Act I"
                    className="w-24 rounded bg-[#151820] border border-[#262933] px-2 py-1 text-[11px] font-mono text-amber-300 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={beat.title}
                    onChange={(e) => updateBeat(beat.id, { title: e.target.value })}
                    readOnly={!canEdit}
                    placeholder="Beat Milestone Title"
                    className="flex-1 min-w-[160px] rounded bg-[#151820] border border-[#262933] px-2.5 py-1 text-xs font-semibold text-white focus:outline-none focus:border-amber-500/60"
                  />
                  {folders.length > 0 && (
                    <select
                      value={beat.linkedFolderId || ''}
                      onChange={(e) => updateBeat(beat.id, { linkedFolderId: e.target.value || undefined })}
                      disabled={!canEdit}
                      className="rounded bg-[#151820] border border-[#262933] px-2 py-1 text-[11px] text-gray-300 focus:outline-none"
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
                      className="p-1 text-gray-500 hover:text-rose-400"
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
                  className="w-full rounded bg-[#131519] border border-[#22252e] px-3 py-1.5 text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
