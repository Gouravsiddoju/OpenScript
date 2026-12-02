import { describe, it, expect } from 'vitest';
import {
  ScriptNoteSchema,
  ScriptNoteReplySchema,
  ScriptNoteCategorySchema,
  canAddNotes,
  canAddComments,
  CommentSchema,
  CommentReplySchema,
  CommentCategorySchema,
} from '../packages/screenplay-schema/src';

describe('Script Notes / Comments & Collaborative Annotations', () => {
  const sampleDocId = '11111111-1111-4111-8111-111111111111';
  const sampleBlockId = '22222222-2222-4222-8222-222222222222';
  const noteId = '33333333-3333-4333-8333-333333333333';

  it('validates all recognized note categories', () => {
    const categories = ['general', 'dialogue', 'action', 'legal', 'production', 'director'];

    for (const cat of categories) {
      expect(ScriptNoteCategorySchema.parse(cat)).toBe(cat);
    }
  });

  it('creates and parses a structured ScriptNote attached to a screenplay block', () => {
    const note = ScriptNoteSchema.parse({
      id: noteId,
      blockId: sampleBlockId,
      documentId: sampleDocId,
      authorName: 'David Fincher',
      authorColor: '#ef4444',
      category: 'director',
      content: 'Needs lower key lighting and tighter camera framing on actor reactions.',
      selectedText: 'The suspect enters the dim alley.',
      createdAt: new Date().toISOString(),
      resolved: false,
    });

    expect(note.id).toBe(noteId);
    expect(note.blockId).toBe(sampleBlockId);
    expect(note.category).toBe('director');
    expect(note.resolved).toBe(false);
    expect(note.replies).toEqual([]);
  });

  it('supports threaded discussion replies on a note', () => {
    const reply = ScriptNoteReplySchema.parse({
      id: '44444444-4444-4444-4444-444444444444',
      authorName: 'Cinematographer',
      authorColor: '#3b82f6',
      content: 'Noted. We will rig a top softbox for the close-up.',
      createdAt: new Date().toISOString(),
    });

    const note = ScriptNoteSchema.parse({
      id: noteId,
      blockId: sampleBlockId,
      documentId: sampleDocId,
      authorName: 'Director',
      category: 'production',
      content: 'Lighting setup adjustment.',
      createdAt: new Date().toISOString(),
      replies: [reply],
    });

    expect(note.replies.length).toBe(1);
    expect(note.replies[0].authorName).toBe('Cinematographer');
    expect(note.replies[0].content).toContain('top softbox');
  });

  it('manages note resolution state and timestamp', () => {
    const resolvedTimestamp = new Date().toISOString();
    const resolvedNote = ScriptNoteSchema.parse({
      id: noteId,
      blockId: sampleBlockId,
      documentId: sampleDocId,
      authorName: 'Legal Dept',
      category: 'legal',
      content: 'Ensure brand logo is cleared for production.',
      createdAt: '2026-11-20T00:00:00Z',
      resolved: true,
      resolvedAt: resolvedTimestamp,
    });

    expect(resolvedNote.resolved).toBe(true);
    expect(resolvedNote.resolvedAt).toBe(resolvedTimestamp);
  });

  it('permits owners, co-writers, and commenters to add notes (canAddNotes)', () => {
    expect(canAddNotes('owner')).toBe(true);
    expect(canAddNotes('co-writer')).toBe(true);
    expect(canAddNotes('commenter')).toBe(true);
    expect(canAddNotes('reader')).toBe(false);
  });

  it('canAddComments is an alias for canAddNotes (closes #76)', () => {
    expect(canAddComments('owner')).toBe(true);
    expect(canAddComments('co-writer')).toBe(true);
    expect(canAddComments('commenter')).toBe(true);
    expect(canAddComments('reader')).toBe(false);
  });

  it('CommentSchema is an alias for ScriptNoteSchema', () => {
    const note = CommentSchema.parse({
      id: '33333333-3333-4333-8333-333333333333',
      blockId: '22222222-2222-4222-8222-222222222222',
      documentId: '11111111-1111-4111-8111-111111111111',
      authorName: 'Director',
      category: 'general',
      content: 'Rename test comment.',
      createdAt: new Date().toISOString(),
    });
    expect(note.content).toBe('Rename test comment.');
  });
});
