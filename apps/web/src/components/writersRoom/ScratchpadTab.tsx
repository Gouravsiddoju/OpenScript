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
  idea: { label: 'Idea', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  cut_snippet: { label: 'Cut Snippet', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  research: { label: 'Research', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  dialogue_alt: { label: 'Alt Dialogue', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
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
        <div className="px-4 py-2.5 rounded-xl bg-[#131519] border border-[#23262f] text-xs text-gray-400 flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Private project <strong className="text-gray-200">Scratchpad &amp; Cuts Bin</strong> for stray scene ideas, alternate lines, and research — kept separate from inline team collaboration threads.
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
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                categoryFilter === cat
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#131519] border-[#23262f] text-gray-400 hover:text-gray-200'
              }`}
            >
              {cat === 'all' ? `All (${notes.length})` : CATEGORY_META[cat].label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search scratchpad..."
            className="pl-8 pr-3 py-1.5 rounded-lg bg-[#131519] border border-[#23262f] text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500/60 w-full sm:w-48"
          />
        </div>
      </div>

      {/* Quick Composer */}
      {canEdit && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-xl bg-[#131519] border border-[#23262f] space-y-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ScratchpadCategory)}
              className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none"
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
              className="flex-1 rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
            />
          </div>
          <AutoResizeTextarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={compact ? 2 : 3}
            placeholder="Jot down a stray scene beat, cut dialogue block, or research snippet..."
            className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Save to Scratchpad
            </button>
          </div>
        </form>
      )}

      {/* Notes Grid */}
      {filtered.length === 0 ? (
        <div className="p-8 rounded-xl bg-[#131519] border border-dashed border-[#262933] text-center text-xs text-gray-500">
          No scratchpad notes match your filter yet.
        </div>
      ) : (
        <div className={compact ? 'space-y-3' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {filtered.map((note) => {
            const cat = CATEGORY_META[note.category];
            return (
              <div
                key={note.id}
                className={`p-4 rounded-xl bg-[#131519] border space-y-2 ${
                  note.pinned ? 'border-amber-500/50' : 'border-[#23262f]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${cat.badge}`}>
                    {cat.label}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(note)}
                      className="p-1 rounded text-gray-400 hover:text-white hover:bg-[#1e2129]"
                      title="Copy text"
                    >
                      {copiedId === note.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateNote(note.id, { pinned: !note.pinned })}
                          className={`p-1 rounded hover:bg-[#1e2129] ${
                            note.pinned ? 'text-amber-400' : 'text-gray-500 hover:text-gray-200'
                          }`}
                          title={note.pinned ? 'Unpin' : 'Pin note'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onChange(notes.filter((n) => n.id !== note.id))}
                          className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-[#1e2129]"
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
                  className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                />
                <AutoResizeTextarea
                  value={note.body}
                  onChange={(e) => updateNote(note.id, { body: e.target.value })}
                  readOnly={!canEdit}
                  rows={3}
                  className="w-full rounded-lg bg-[#0d0e12] border border-[#22252e] px-2.5 py-1.5 text-xs text-gray-300 focus:outline-none focus:border-amber-500/60"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
