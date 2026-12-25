import React, { useState } from 'react';
import { StoryPitch } from '@openscript/screenplay-schema';
import { Sparkles, Plus, X, Tag, MessageSquareQuote, Target } from 'lucide-react';
import { countLoglineWords } from '../../utils/writersRoomSync';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface PitchTabProps {
  pitch: StoryPitch;
  onChange: (next: StoryPitch) => void;
  canEdit: boolean;
}

const SUGGESTED_GENRES = [
  'Thriller',
  'Drama',
  'Sci-Fi',
  'Mystery',
  'Crime',
  'Comedy',
  'Horror',
  'Action',
  'Romance',
];

export const PitchTab: React.FC<PitchTabProps> = ({ pitch, onChange, canEdit }) => {
  const [genreInput, setGenreInput] = useState('');
  const guidance = countLoglineWords(pitch.logline);

  const badgeColor =
    guidance.status === 'ideal'
      ? 'bg-success/10 text-success border-success/30'
      : guidance.status === 'long'
      ? 'bg-warning/10 text-warning border-warning/30'
      : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border-light-outline-variant dark:border-dark-outline-variant';

  const updateField = <K extends keyof StoryPitch>(key: K, value: StoryPitch[K]) => {
    if (!canEdit) return;
    onChange({ ...pitch, [key]: value });
  };

  const addGenre = (tag: string) => {
    if (!canEdit) return;
    const clean = tag.trim();
    if (!clean) return;
    if (pitch.genreTags.some((g) => g.toLowerCase() === clean.toLowerCase())) return;
    updateField('genreTags', [...pitch.genreTags, clean]);
    setGenreInput('');
  };

  const removeGenre = (tag: string) => {
    if (!canEdit) return;
    updateField(
      'genreTags',
      pitch.genreTags.filter((g) => g !== tag)
    );
  };

  return (
    <div className="space-y-5">
      {/* Logline Card */}
      <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Logline</h3>
          </div>
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${badgeColor}`}>
            {guidance.words} {guidance.words === 1 ? 'word' : 'words'}
          </span>
        </div>

        <AutoResizeTextarea
          value={pitch.logline}
          onChange={(e) => updateField('logline', e.target.value)}
          readOnly={!canEdit}
          rows={3}
          placeholder="When [inciting incident], a [flawed protagonist] must [active goal] before [ticking clock / stakes]..."
          className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2.5 text-sm text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary leading-relaxed"
        />
        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">{guidance.hint}</p>
      </div>

      {/* Genres, Tone & Comps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-3">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-light-primary dark:text-dark-primary" />
            <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Genres</h3>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {pitch.genreTags.length === 0 && (
              <span className="text-xs italic text-light-on-surface-variant dark:text-dark-on-surface-variant">No genres tagged yet.</span>
            )}
            {pitch.genreTags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-xs font-medium text-light-primary dark:text-dark-primary"
              >
                {tag}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => removeGenre(tag)}
                    className="hover:opacity-70 cursor-pointer"
                    aria-label={`Remove ${tag}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>

          {canEdit && (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={genreInput}
                  onChange={(e) => setGenreInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addGenre(genreInput);
                    }
                  }}
                  placeholder="Add custom genre..."
                  className="flex-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                />
                <button
                  type="button"
                  onClick={() => addGenre(genreInput)}
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTED_GENRES.filter((g) => !pitch.genreTags.includes(g)).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => addGenre(g)}
                    className="px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                  >
                    + {g}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-3">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-light-secondary dark:text-dark-secondary" />
            <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Tone &amp; Market Positioning</h3>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">TONE</label>
              <input
                type="text"
                value={pitch.tone}
                onChange={(e) => updateField('tone', e.target.value)}
                readOnly={!canEdit}
                placeholder="e.g. Claustrophobic, atmospheric, wryly darkly comic"
                className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1">COMP TITLES</label>
              <input
                type="text"
                value={pitch.compTitles}
                onChange={(e) => updateField('compTitles', e.target.value)}
                readOnly={!canEdit}
                placeholder='e.g. "Prisoners meets Arrival"'
                className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Theme & Dramatic Question */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-2">
          <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">Central Theme</label>
          <input
            type="text"
            value={pitch.theme}
            onChange={(e) => updateField('theme', e.target.value)}
            readOnly={!canEdit}
            placeholder="Truth vs. comfort; the cost of silence..."
            className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          />
        </div>

        <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-2">
          <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">Dramatic Question</label>
          <input
            type="text"
            value={pitch.dramaticQuestion}
            onChange={(e) => updateField('dramaticQuestion', e.target.value)}
            readOnly={!canEdit}
            placeholder="Will Maya expose the conspiracy before her team disappears?"
            className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          />
        </div>
      </div>

      {/* Short Synopsis */}
      <div className="p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquareQuote className="w-4 h-4 text-success" />
            <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Short Synopsis / Pitch Summary</h3>
          </div>
          <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {pitch.shortSynopsis.trim().split(/\s+/).filter(Boolean).length} words
          </span>
        </div>
        <AutoResizeTextarea
          value={pitch.shortSynopsis}
          onChange={(e) => updateField('shortSynopsis', e.target.value)}
          readOnly={!canEdit}
          rows={5}
          placeholder="Write a crisp one-paragraph pitch capturing Act I hook, Act II escalation, and Act III climax..."
          className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2.5 text-sm text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary leading-relaxed"
        />
      </div>
    </div>
  );
};
