import { describe, it, expect } from 'vitest';
import {
  ScreenplayBlockSchema,
  createScreenplayBlock,
  isSceneHeadingCandidate,
  isShotCandidate,
  isNonCharacterCue,
  isGenuineParenthetical,
  isDateOrDraftStamp,
} from '../packages/screenplay-schema/src';

describe('Screenplay Elements & Schema Validation', () => {
  describe('Scene Headings (Sluglines)', () => {
    it('recognizes standard INT., EXT., INT./EXT., and I/E prefixes as scene heading candidates', () => {
      expect(isSceneHeadingCandidate('INT. COFFEE SHOP - DAY')).toBe(true);
      expect(isSceneHeadingCandidate('EXT. CITY PARK - NIGHT')).toBe(true);
      expect(isSceneHeadingCandidate('INT/EXT. CAR - CONTINUOUS')).toBe(true);
      expect(isSceneHeadingCandidate('INT./EXT. POLICE STATION - DAWN')).toBe(true);
      expect(isSceneHeadingCandidate('I/E TRAIN CABIN - SUNSET')).toBe(true);
      expect(isSceneHeadingCandidate('EST. MANHATTAN SKYLINE - DUSK')).toBe(true);
    });

    it('recognizes super titles and title cards as scene heading candidates', () => {
      expect(isSceneHeadingCandidate('SUPER TITLE: THREE YEARS LATER')).toBe(true);
      expect(isSceneHeadingCandidate('SUPER: PARIS, 1942')).toBe(true);
      expect(isSceneHeadingCandidate('TITLE CARD: EPILOGUE')).toBe(true);
    });

    it('creates valid sceneHeading blocks conforming to schema', () => {
      const block = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'sceneHeading',
        text: 'INT. SUBWAY CAR - NIGHT',
        sceneNumber: '1',
        sceneMeta: {
          setting: 'INT',
          location: 'SUBWAY CAR',
          timeOfDay: 'NIGHT',
          act: 'Act I',
        },
      });

      expect(block.type).toBe('sceneHeading');
      expect(block.text).toBe('INT. SUBWAY CAR - NIGHT');
      expect(block.sceneMeta?.setting).toBe('INT');
      expect(block.sceneMeta?.location).toBe('SUBWAY CAR');
    });
  });

  describe('Character & Dialogue Cues', () => {
    it('correctly discriminates between character names and non-character technical cues', () => {
      expect(isNonCharacterCue('CUT TO:')).toBe(true);
      expect(isNonCharacterCue('FADE OUT')).toBe(true);
      expect(isNonCharacterCue('CLOSE UP')).toBe(true);
      expect(isNonCharacterCue('MONTAGE')).toBe(true);
      expect(isNonCharacterCue('THE END')).toBe(true);

      // Real character names
      expect(isNonCharacterCue('SARAH CONNOR')).toBe(false);
      expect(isNonCharacterCue('DETECTIVE MILLER')).toBe(false);
      expect(isNonCharacterCue('WAITER')).toBe(false);
    });

    it('creates character and dialogue blocks and preserves actor modifiers', () => {
      const characterBlock = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'character',
        text: 'DETECTIVE MILLER (V.O.)',
      });

      const dialogueBlock = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dialogue',
        text: 'The city was cold, colder than the case on my desk.',
      });

      expect(characterBlock.type).toBe('character');
      expect(characterBlock.text).toContain('(V.O.)');
      expect(dialogueBlock.type).toBe('dialogue');
    });

    it('validates parentheticals and verifies enclosing parentheses', () => {
      expect(isGenuineParenthetical('(whispering)')).toBe(true);
      expect(isGenuineParenthetical('(beat)')).toBe(true);
      expect(isGenuineParenthetical('(into phone)')).toBe(true);
      expect(isGenuineParenthetical('regular text without parens')).toBe(false);

      const parenBlock = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'parenthetical',
        text: '(sarcastic)',
      });
      expect(parenBlock.type).toBe('parenthetical');
      expect(parenBlock.text).toBe('(sarcastic)');
    });
  });

  describe('Camera Shots & Transitions', () => {
    it('identifies camera shot candidates accurately', () => {
      expect(isShotCandidate('CLOSE UP ON THE BRIEFCASE')).toBe(true);
      expect(isShotCandidate('WIDE ANGLE - TRAIN TRACKS')).toBe(true);
      expect(isShotCandidate('POV: THE SNIPER')).toBe(true);
      expect(isShotCandidate('AERIAL SHOT OF THE CITY')).toBe(true);
      expect(isShotCandidate('Sarah walks down the stairs.')).toBe(false);
    });

    it('creates shot and transition blocks', () => {
      const shot = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'shot',
        text: 'INSERT: CLOCK TICKING',
      });
      const transition = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'transition',
        text: 'SMASH CUT TO:',
      });

      expect(shot.type).toBe('shot');
      expect(transition.type).toBe('transition');
      expect(transition.text).toBe('SMASH CUT TO:');
    });
  });

  describe('Dual Dialogue Blocks', () => {
    it('validates dual dialogue block with simultaneous left and right character dialogues', () => {
      const dual = createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dualDialogue',
        text: 'SIMULTANEOUS',
        dualDialogue: {
          leftCharacter: 'ROMEO',
          leftDialogue: 'Lady, by yonder blessed moon I vow...',
          rightCharacter: 'JULIET',
          rightDialogue: 'O, swear not by the moon, the inconstant moon!',
        },
      });

      expect(dual.type).toBe('dualDialogue');
      expect(dual.dualDialogue?.leftCharacter).toBe('ROMEO');
      expect(dual.dualDialogue?.rightCharacter).toBe('JULIET');
    });
  });

  describe('Date and Draft Stamp Detection', () => {
    it('identifies header/footer dates to avoid polluting script content', () => {
      expect(isDateOrDraftStamp('11/20/2026')).toBe(true);
      expect(isDateOrDraftStamp('NOVEMBER 20, 2026')).toBe(true);
      expect(isDateOrDraftStamp('FIRST REVISED DRAFT - 10/12/2026')).toBe(true);
      expect(isDateOrDraftStamp('EXT. HIGHWAY - NIGHT')).toBe(false);
    });
  });
});
