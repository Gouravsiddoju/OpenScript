import React, { useState } from 'react';
import { ScratchpadCategory, ScratchpadNote } from '@openscript/screenplay-schema';
import { StickyNote, Plus, Pin, Search, Trash2, Copy, Check } from 'lucide-react';
import { sortScratchpadNotes } from '../../utils/writersRoomSync';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface ScratchpadTabProps {
  notes: ScratchpadNote[];
  onChange: (next: ScratchpadNote[]) => void;
  canEdit: boolean;
  compact?: boolean;
}

const CATEGORY_META: Record<ScratchpadCategory, { label: string; badge: string }> = {
  idea: { label: 'Idea', badge: 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary' },
  cut_snippet: { label: 'Cut Snippet', badge: 'bg-revision-pink/15 text-revision-pink' },
  research: { label: 'Research', badge: 'bg-collab-1/10 text-collab-1' },
  dialogue_alt: { label: 'Alt Dialogue', badge: 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary' },
};

export const ScratchpadTab: React.FC<ScratchpadTabProps> = ({
  notes,
  onChange,
  canEdit,
  compact = false,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ScratchpadCategory>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<ScratchpadCategory>('idea');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sorted = sortScratchpadNotes(notes);
  const filtered = sorted.filter((n) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q);
    const matchesCat = categoryFilter === 'all' || n.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!newTitle.trim() && !newBody.trim()) return;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `pad-${crypto.randomUUID()}`
        : `pad-${Date.now()}`;
    const created: ScratchpadNote = {
      id,
      title: newTitle.trim() || 'Untitled Note',
      body: newBody.trim(),
      category: newCategory,
      pinned: false,
      updatedAt: new Date().toISOString(),
    };
    onChange([created, ...notes]);
    setNewTitle('');
    setNewBody('');
  };

  const updateNote = (id: string, patch: Partial<ScratchpadNote>) => {
    if (!canEdit) return;
    onChange(
      notes.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n
      )
    );
  };

  const handleCopy = (note: ScratchpadNote) => {
    try {
      navigator.clipboard?.writeText(note.body || note.title);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 1500);
    } catch {}
  };

  return (
    <div className="space-y-4">
      {/* Info Banner separating Scratchpad from inline Comments */}
      {!compact && (
        <div className="px-4 py-2.5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
          <span>
            Private project <strong className="text-light-on-surface dark:text-dark-on-surface">Scratchpad &amp; Cuts Bin</strong> for stray scene ideas, alternate lines, and research — kept separate from inline team collaboration threads.
          </span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'idea', 'cut_snippet', 'research', 'dialogue_alt'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-light-primary-container dark:bg-dark-primary-container border-light-primary/40 dark:border-dark-primary/40 text-light-primary dark:text-dark-primary font-semibold'
                  : 'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              {cat === 'all' ? `All (${notes.length})` : CATEGORY_META[cat].label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search scratchpad..."
            className="pl-8 pr-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary w-full sm:w-48"
          />
        </div>
      </div>

      {/* Quick Composer */}
      {canEdit && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ScratchpadCategory)}
              className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none"
            >
              {Object.entries(CATEGORY_META).map(([k, meta]) => (
                <option key={k} value={k}>
                  {meta.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Note title..."
              className="flex-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            />
          </div>
          <AutoResizeTextarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={compact ? 2 : 3}
            placeholder="Jot down a stray scene beat, cut dialogue block, or research snippet..."
            className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold shadow-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save to Scratchpad
            </button>
          </div>
        </form>
      )}

      {/* Notes Grid */}
      {filtered.length === 0 ? (
        <div className="p-8 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-dashed border-light-outline-variant dark:border-dark-outline-variant text-center text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          No scratchpad notes match your filter yet.
        </div>
      ) : (
        <div className={compact ? 'space-y-3' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {filtered.map((note) => {
            const cat = CATEGORY_META[note.category];
            return (
              <div
                key={note.id}
                className={`p-4 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border studio-card-shadow space-y-2 ${
                  note.pinned ? 'border-light-primary dark:border-dark-primary' : 'border-light-outline-variant dark:border-dark-outline-variant'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${cat.badge}`}>
                    {cat.label}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(note)}
                      className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high cursor-pointer"
                      title="Copy text"
                    >
                      {copiedId === note.id ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateNote(note.id, { pinned: !note.pinned })}
                          className={`p-1 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high cursor-pointer ${
                            note.pinned ? 'text-light-primary dark:text-dark-primary' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                          }`}
                          title={note.pinned ? 'Unpin' : 'Pin note'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onChange(notes.filter((n) => n.id !== note.id))}
                          className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high cursor-pointer"
                          title="Delete note"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  value={note.title}
                  onChange={(e) => updateNote(note.id, { title: e.target.value })}
                  readOnly={!canEdit}
                  className="w-full bg-transparent text-xs font-semibold text-light-on-surface dark:text-dark-on-surface focus:outline-none"
                />
                <AutoResizeTextarea
                  value={note.body}
                  onChange={(e) => updateNote(note.id, { body: e.target.value })}
                  readOnly={!canEdit}
                  rows={3}
                  className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
