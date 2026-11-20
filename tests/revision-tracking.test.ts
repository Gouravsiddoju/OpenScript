import { describe, it, expect } from 'vitest';
import {
  HOLLYWOOD_REVISION_SEQUENCE,
  calculateLockedSceneNumber,
  SaveDocumentPayloadSchema,
  SaveDocumentResponseSchema,
  createScreenplayBlock,
} from '../packages/screenplay-schema/src';

describe('Hollywood Production Revision Tracking & Page Locking', () => {
  describe('Standard Hollywood Revision Sequence', () => {
    it('contains all 9 canonical Hollywood production revision drafts in exact sequence', () => {
      expect(HOLLYWOOD_REVISION_SEQUENCE.length).toBe(9);

      const colors = HOLLYWOOD_REVISION_SEQUENCE.map((r) => r.color);
      expect(colors).toEqual([
        'white',
        'blue',
        'pink',
        'yellow',
        'green',
        'goldenrod',
        'buff',
        'salmon',
        'cherry',
      ]);

      expect(HOLLYWOOD_REVISION_SEQUENCE[0].name).toContain('White');
      expect(HOLLYWOOD_REVISION_SEQUENCE[1].name).toContain('Blue');
      expect(HOLLYWOOD_REVISION_SEQUENCE[8].name).toContain('Cherry');
    });

    it('provides valid hex color codes for UI theme highlights', () => {
      for (const draft of HOLLYWOOD_REVISION_SEQUENCE) {
        expect(draft.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(draft.bgClass).toBeDefined();
        expect(draft.borderClass).toBeDefined();
      }
    });
  });

  describe('Locked Scene Numbering Calculations (A-Page / Scene Inserts)', () => {
    it('returns "1" when inserting into an empty script', () => {
      expect(calculateLockedSceneNumber([], 0)).toBe('1');
    });

    it('returns consecutive integer when appending at the end', () => {
      expect(calculateLockedSceneNumber(['1', '2', '3'], 3)).toBe('4');
      expect(calculateLockedSceneNumber(['1', '2', '3', '4'], 4)).toBe('5');
    });

    it('inserts "1A" between scene 1 and scene 2', () => {
      expect(calculateLockedSceneNumber(['1', '2'], 1)).toBe('1A');
    });

    it('increments letter suffix when inserting between 1A and 2 ("1B")', () => {
      expect(calculateLockedSceneNumber(['1', '1A', '2'], 2)).toBe('1B');
      expect(calculateLockedSceneNumber(['1', '1A', '1B', '2'], 3)).toBe('1C');
    });

    it('prepends "A1" when inserting before the first scene', () => {
      expect(calculateLockedSceneNumber(['1', '2'], 0)).toBe('A1');
    });
  });

  describe('Revision Block Attributes & Payload Validation', () => {
    it('attaches revisionMark and revisionColor to altered blocks', () => {
      const block = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dialogue',
        text: 'This line was revised during table read.',
        revisionMark: true,
        revisionColor: 'blue',
      });

      expect(block.revisionMark).toBe(true);
      expect(block.revisionColor).toBe('blue');
    });

    it('validates SaveDocumentPayload schema', () => {
      const validPayload = {
        revisionNumber: 4,
        content: [{ id: crypto.randomUUID(), type: 'action', text: 'New action' }],
        title: 'Draft Four',
      };

      const parsed = SaveDocumentPayloadSchema.parse(validPayload);
      expect(parsed.revisionNumber).toBe(4);
      expect(parsed.title).toBe('Draft Four');
    });

    it('validates SaveDocumentResponse schema', () => {
      const response = {
        success: true,
        newRevisionNumber: 5,
        updatedAt: new Date().toISOString(),
      };

      const parsed = SaveDocumentResponseSchema.parse(response);
      expect(parsed.success).toBe(true);
      expect(parsed.newRevisionNumber).toBe(5);
    });
  });
});
