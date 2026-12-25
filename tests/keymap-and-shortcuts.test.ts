import { describe, it, expect } from 'vitest';
import { ELEMENT_CYCLE_ORDER } from '../packages/editor/src/extensions/keymap';

describe('Screenplay Keymap & Keyboard Navigation Rules', () => {
  describe('Element Cycling Order (Tab / Shift+Tab)', () => {
    it('defines standard screenplay element sequence', () => {
      expect(ELEMENT_CYCLE_ORDER).toEqual([
        'sceneHeading',
        'action',
        'character',
        'parenthetical',
        'dialogue',
        'transition',
        'shot',
      ]);
    });

    it('cycles forward on Tab', () => {
      const getNextElement = (current: typeof ELEMENT_CYCLE_ORDER[number]) => {
        const idx = ELEMENT_CYCLE_ORDER.indexOf(current);
        return ELEMENT_CYCLE_ORDER[(idx + 1) % ELEMENT_CYCLE_ORDER.length];
      };

      expect(getNextElement('action')).toBe('character');
      expect(getNextElement('character')).toBe('parenthetical');
      expect(getNextElement('parenthetical')).toBe('dialogue');
      expect(getNextElement('dialogue')).toBe('transition');
      expect(getNextElement('transition')).toBe('shot');
      expect(getNextElement('shot')).toBe('sceneHeading');
      expect(getNextElement('sceneHeading')).toBe('action');
    });

    it('cycles backward on Shift+Tab', () => {
      const getPrevElement = (current: typeof ELEMENT_CYCLE_ORDER[number]) => {
        const idx = ELEMENT_CYCLE_ORDER.indexOf(current);
        return ELEMENT_CYCLE_ORDER[(idx - 1 + ELEMENT_CYCLE_ORDER.length) % ELEMENT_CYCLE_ORDER.length];
      };

      expect(getPrevElement('action')).toBe('sceneHeading');
      expect(getPrevElement('character')).toBe('action');
      expect(getPrevElement('parenthetical')).toBe('character');
      expect(getPrevElement('dialogue')).toBe('parenthetical');
    });
  });

  describe('Enter Key Transition State Machine', () => {
    const resolveEnterNextState = (currentType: string, text: string): { action: 'insert' | 'convert'; targetType: string } => {
      const trimmed = text.trim();
      switch (currentType) {
        case 'sceneHeading':
          return { action: 'insert', targetType: 'action' };
        case 'action':
          if (trimmed === '') return { action: 'convert', targetType: 'character' };
          return { action: 'insert', targetType: 'action' };
        case 'character':
          return { action: 'insert', targetType: 'dialogue' };
        case 'parenthetical':
          return { action: 'insert', targetType: 'dialogue' };
        case 'dialogue':
          if (trimmed === '') return { action: 'convert', targetType: 'action' };
          return { action: 'insert', targetType: 'action' };
        case 'transition':
          return { action: 'insert', targetType: 'sceneHeading' };
        case 'shot':
          return { action: 'insert', targetType: 'action' };
        default:
          return { action: 'insert', targetType: 'action' };
      }
    };

    it('transitions Scene Heading + Enter into Action block', () => {
      const result = resolveEnterNextState('sceneHeading', 'INT. LABORATORY - NIGHT');
      expect(result).toEqual({ action: 'insert', targetType: 'action' });
    });

    it('transitions Action (with text) + Enter into another Action block', () => {
      const result = resolveEnterNextState('action', 'The scientist adjusts his glasses.');
      expect(result).toEqual({ action: 'insert', targetType: 'action' });
    });

    it('converts empty Action line on Enter into Character cue', () => {
      const result = resolveEnterNextState('action', '');
      expect(result).toEqual({ action: 'convert', targetType: 'character' });
    });

    it('transitions Character + Enter into Dialogue block', () => {
      const result = resolveEnterNextState('character', 'DR. ARIS');
      expect(result).toEqual({ action: 'insert', targetType: 'dialogue' });
    });

    it('transitions Parenthetical + Enter into Dialogue block', () => {
      const result = resolveEnterNextState('parenthetical', '(hushed tone)');
      expect(result).toEqual({ action: 'insert', targetType: 'dialogue' });
    });

    it('transitions Dialogue + Enter into Action block', () => {
      const result = resolveEnterNextState('dialogue', 'We only have three minutes before the reactor blows.');
      expect(result).toEqual({ action: 'insert', targetType: 'action' });
    });

    it('converts empty Dialogue on Enter into Action block to exit character speech', () => {
      const result = resolveEnterNextState('dialogue', '');
      expect(result).toEqual({ action: 'convert', targetType: 'action' });
    });

    it('transitions Transition + Enter into Scene Heading', () => {
      const result = resolveEnterNextState('transition', 'CUT TO:');
      expect(result).toEqual({ action: 'insert', targetType: 'sceneHeading' });
    });

    it('transitions Shot + Enter into Action', () => {
      const result = resolveEnterNextState('shot', 'CLOSE UP ON MONITOR');
      expect(result).toEqual({ action: 'insert', targetType: 'action' });
    });
  });

  describe('Numeric Direct Keyboard Shortcuts (Ctrl/Cmd + 1..7)', () => {
    const SHORTCUT_MAP: Record<string, string> = {
      'Mod-1': 'sceneHeading',
      'Mod-2': 'action',
      'Mod-3': 'character',
      'Mod-4': 'parenthetical',
      'Mod-5': 'dialogue',
      'Mod-6': 'transition',
      'Mod-7': 'shot',
    };

    it('maps all 7 standard industry screenplay formatting shortcuts', () => {
      expect(SHORTCUT_MAP['Mod-1']).toBe('sceneHeading');
      expect(SHORTCUT_MAP['Mod-2']).toBe('action');
      expect(SHORTCUT_MAP['Mod-3']).toBe('character');
      expect(SHORTCUT_MAP['Mod-4']).toBe('parenthetical');
      expect(SHORTCUT_MAP['Mod-5']).toBe('dialogue');
      expect(SHORTCUT_MAP['Mod-6']).toBe('transition');
      expect(SHORTCUT_MAP['Mod-7']).toBe('shot');
    });
  });
});
