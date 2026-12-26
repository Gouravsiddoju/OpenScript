import { HoldButton } from './HoldButton';
import React, { useState } from 'react';
import { 
  X, 
  MessageSquare, 
  Plus, 
  Check, 
  RotateCcw, 
  Trash2, 
  Send, 
  Filter, 
  Tag, 
  Clock, 
  User,
  AlertCircle
} from 'lucide-react';
import { ScriptNote, ScriptNoteCategory } from '@openscript/screenplay-schema';

interface ScriptNotesPanelProps {
  isOpen: boolean;
  onClose: () => void;
  notes: ScriptNote[];
  onAddNote: (category: ScriptNoteCategory, content: string, blockId?: string, selectedText?: string) => void;
  onAddReply: (noteId: string, content: string) => void;
  onToggleResolve: (noteId: string, currentStatus: boolean) => void;
  onDeleteNote: (noteId: string) => void;
  onJumpToBlock?: (blockId: string) => void;
  canEdit: boolean;
  activeBlockId?: string | null;
}

const CATEGORY_COLORS: Record<ScriptNoteCategory, { bg: string; text: string; border: string }> = {
  general: { bg: 'bg-light-secondary-container dark:bg-dark-secondary-container', text: 'text-light-primary dark:text-dark-primary', border: 'border-light-primary/25 dark:border-dark-primary/25' },
  dialogue: { bg: 'bg-collab-1/10', text: 'text-collab-1', border: 'border-collab-1/25' },
  action: { bg: 'bg-success/10', text: 'text-success', border: 'border-success/25' },
  production: { bg: 'bg-light-secondary-container dark:bg-dark-secondary-container', text: 'text-light-secondary dark:text-dark-secondary', border: 'border-light-secondary/25 dark:border-dark-secondary/25' },
  director: { bg: 'bg-revision-pink/10', text: 'text-revision-pink', border: 'border-revision-pink/25' },
  legal: { bg: 'bg-warning/10', text: 'text-warning', border: 'border-warning/25' },
};

export const ScriptNotesPanel: React.FC<ScriptNotesPanelProps> = ({
  isOpen,
  onClose,
  notes,
  onAddNote,
  onAddReply,
  onToggleResolve,
  onDeleteNote,
  onJumpToBlock,
  canEdit,
  activeBlockId,
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'open' | 'resolved'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // New note form state
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [newCategory, setNewCategory] = useState<ScriptNoteCategory>('general');
  const [newContent, setNewContent] = useState('');

  // Active reply inputs: noteId -> replyText
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});

  if (!isOpen) return null;

  const filteredNotes = notes.filter((n) => {
    if (filterCategory !== 'all' && n.category !== filterCategory) return false;
    if (filterStatus === 'open' && n.resolved) return false;
    if (filterStatus === 'resolved' && !n.resolved) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inContent = n.content.toLowerCase().includes(q);
      const inAuthor = n.authorName.toLowerCase().includes(q);
      const inReplies = n.replies?.some((r) => r.content.toLowerCase().includes(q));
      if (!inContent && !inAuthor && !inReplies) return false;
    }
    return true;
  });

  const handleCreateNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    onAddNote(newCategory, newContent.trim(), activeBlockId || undefined);
    setNewContent('');
    setIsAddingNote(false);
  };

  const handleSendReply = (noteId: string) => {
    const text = replyInputs[noteId]?.trim();
    if (!text) return;
    onAddReply(noteId, text);
    setReplyInputs((prev) => ({ ...prev, [noteId]: '' }));
  };

  return (
    <aside className="no-print fixed top-[calc(var(--studio-banner-height,0px)+2.75rem)] right-0 bottom-0 md:bottom-7 w-full md:w-96 max-w-full pb-[env(safe-area-inset-bottom,0px)] bg-light-surface-container-low dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant studio-dialog-shadow flex flex-col z-40 animate-fadeIn">
      {/* Panel Header */}
      <div className="p-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between bg-light-surface-container-lowest dark:bg-dark-surface-container">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-light-primary dark:text-dark-primary" />
          <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">Comments &amp; Feedback</h2>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary font-semibold">
            {notes.filter((n) => !n.resolved).length} Open
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          title="Close Comments Panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex flex-col gap-2">
        <input
          type="text"
          placeholder="Filter comments by keyword..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full px-3 py-1.5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
        />

        <div className="flex items-center justify-between text-xs font-mono">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setFilterStatus('all')}
              className={`px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                filterStatus === 'all'
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary font-semibold'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              All ({notes.length})
            </button>
            <button
              onClick={() => setFilterStatus('open')}
              className={`px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                filterStatus === 'open'
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary font-semibold'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              Open
            </button>
            <button
              onClick={() => setFilterStatus('resolved')}
              className={`px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer ${
                filterStatus === 'resolved'
                  ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary font-semibold'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              Resolved
            </button>
          </div>

          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-2 py-1 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md text-[11px] text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          >
            <option value="all">All Categories</option>
            <option value="general">General</option>
            <option value="dialogue">Dialogue</option>
            <option value="action">Action</option>
            <option value="director">Director</option>
            <option value="production">Production</option>
            <option value="legal">Legal</option>
          </select>
        </div>
      </div>

      {/* Note Creation Trigger / Form */}
      {canEdit && (
        <div className="p-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest/60 dark:bg-dark-surface-container/60">
          {!isAddingNote ? (
            <button
              onClick={() => setIsAddingNote(true)}
              className="w-full py-2 px-3 bg-light-secondary-container dark:bg-dark-secondary-container hover:opacity-90 text-light-primary dark:text-dark-primary border border-light-primary/25 dark:border-dark-primary/25 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-opacity cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Comment on Selection</span>
            </button>
          ) : (
            <form onSubmit={handleCreateNote} className="flex flex-col gap-2 bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">New Comment</span>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ScriptNoteCategory)}
                  className="px-2 py-0.5 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded text-[11px] text-light-primary dark:text-dark-primary focus:outline-none"
                >
                  <option value="general">General</option>
                  <option value="dialogue">Dialogue</option>
                  <option value="action">Action</option>
                  <option value="director">Director</option>
                  <option value="production">Production</option>
                  <option value="legal">Legal</option>
                </select>
              </div>

              <textarea
                placeholder="Type note or production feedback..."
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                rows={3}
                autoFocus
                className="w-full px-2.5 py-1.5 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-lg text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary resize-none font-sans"
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddingNote(false)}
                  className="px-2.5 py-1 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newContent.trim()}
                  className="px-3 py-1 bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold rounded-lg transition-opacity cursor-pointer"
                >
                  Post Comment
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Notes List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {filteredNotes.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <MessageSquare className="w-8 h-8 stroke-1 opacity-40 mb-2" />
            <p className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface">No comments found</p>
            <p className="text-[11px] opacity-75 mt-1">
              Add inline comments to collaborate on scenes, dialogue tweaks, and director cues.
            </p>
          </div>
        ) : (
          filteredNotes.map((note) => {
            const catStyle = CATEGORY_COLORS[note.category] || CATEGORY_COLORS.general;
            const isResolved = note.resolved;

            return (
              <div
                key={note.id}
                className={`rounded-xl border transition-all studio-card-shadow ${
                  isResolved
                    ? 'bg-light-surface-container-low/70 dark:bg-dark-surface-container-low/60 border-light-outline-variant dark:border-dark-outline-variant opacity-70'
                    : 'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline'
                }`}
              >
                {/* Note Header */}
                <div className="p-3 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                      style={{ backgroundColor: note.authorColor || '#0B57D0' }}
                    >
                      {note.authorName.charAt(0).toUpperCase()}
                    </span>
                    <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate">{note.authorName}</span>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}>
                      {note.category}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {/* Resolve / Unresolve Toggle */}
                    <button
                      onClick={() => onToggleResolve(note.id, note.resolved)}
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        isResolved
                          ? 'text-success hover:bg-success/10'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-success hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high'
                      }`}
                      title={isResolved ? 'Mark as unresolved' : 'Mark as resolved'}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>

                    {/* Delete Note */}
                    {canEdit && (
                      <HoldButton
                        onHold={() => onDeleteNote(note.id)}
                        holdTime={800}
                        title="Hold to Delete Note"
                        className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </HoldButton>
                    )}
                  </div>
                </div>

                {/* Note Content */}
                <div className="p-3">
                  <p className={`text-xs leading-relaxed ${isResolved ? 'line-through text-light-on-surface-variant dark:text-dark-on-surface-variant' : 'text-light-on-surface dark:text-dark-on-surface'}`}>
                    {note.content}
                  </p>

                  {note.blockId && onJumpToBlock && (
                    <button
                      onClick={() => onJumpToBlock(note.blockId!)}
                      className="mt-2 text-[10px] font-mono text-light-primary dark:text-dark-primary hover:underline underline-offset-2 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Jump to script line →</span>
                    </button>
                  )}
                </div>

                {/* Replies Thread */}
                {note.replies && note.replies.length > 0 && (
                  <div className="border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/60 dark:bg-dark-surface-container-low/60 p-2.5 space-y-2">
                    {note.replies.map((reply) => (
                      <div key={reply.id} className="flex items-start gap-2 text-xs">
                        <span
                          className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-white shrink-0 mt-0.5"
                          style={{ backgroundColor: reply.authorColor || '#0B57D0' }}
                        >
                          {reply.authorName.charAt(0).toUpperCase()}
                        </span>
                        <div className="flex-1 bg-light-surface-container-lowest dark:bg-dark-surface-container p-2 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant">
                          <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                            <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">{reply.authorName}</span>
                          </div>
                          <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-[11px] leading-tight">{reply.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reply Input Box */}
                {!isResolved && canEdit && (
                  <div className="border-t border-light-outline-variant dark:border-dark-outline-variant p-2 bg-light-surface-container-low/40 dark:bg-dark-surface-container-low/40 flex items-center gap-1.5 rounded-b-xl">
                    <input
                      type="text"
                      placeholder="Reply to thread..."
                      value={replyInputs[note.id] || ''}
                      onChange={(e) =>
                        setReplyInputs((prev) => ({ ...prev, [note.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSendReply(note.id);
                        }
                      }}
                      className="flex-1 px-2.5 py-1 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md text-[11px] text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                    <button
                      onClick={() => handleSendReply(note.id)}
                      disabled={!replyInputs[note.id]?.trim()}
                      className="p-1.5 rounded-md bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-30 text-light-on-primary dark:text-dark-on-primary transition-opacity cursor-pointer"
                      title="Send reply"
                    >
                      <Send className="w-3 h-3 stroke-[2.5]" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
