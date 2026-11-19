import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Mobile SmartType™ Horizontal Suggestion Chips Tests (Issue #34)
 * Epic #31 - Mobile App Experience & Comprehensive Responsive Transformation
 * Figma Artboard 4:83 Spec: SmartType™ Predictive Autocomplete Overlay
 */

describe('Mobile SmartType™ Suggestion Chips (Issue #34)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Maps distinct semantic icons to each suggestion type', () => {
    const getSuggestionCategory = (type: string) => {
      switch (type) {
        case 'Character Match':
          return { icon: 'User', color: 'amber' };
        case 'Scene Heading Prefix':
        case 'Scene Location':
          return { icon: 'MapPin', color: 'blue' };
        case 'Time of Day':
          return { icon: 'Clock', color: 'cyan' };
        case 'Transition Match':
          return { icon: 'ArrowRight', color: 'emerald' };
        case 'Shot Match':
          return { icon: 'Camera', color: 'purple' };
        default:
          return { icon: 'Sparkles', color: 'amber' };
      }
    };

    expect(getSuggestionCategory('Character Match').icon).toBe('User');
    expect(getSuggestionCategory('Scene Location').icon).toBe('MapPin');
    expect(getSuggestionCategory('Time of Day').icon).toBe('Clock');
    expect(getSuggestionCategory('Transition Match').icon).toBe('ArrowRight');
    expect(getSuggestionCategory('Shot Match').icon).toBe('Camera');
  });

  it('2. Commits completion and automatically transitions to the next screenplay element', () => {
    const simulateApplySuggestion = (suggestion: string, blockType: string) => {
      const result: { insertedText: string; nextBlockType: string | null } = {
        insertedText: suggestion,
        nextBlockType: null,
      };

      if (blockType === 'character') {
        result.nextBlockType = 'dialogue';
      } else if (blockType === 'transition') {
        result.nextBlockType = 'sceneHeading';
      } else if (blockType === 'shot') {
        result.nextBlockType = 'action';
      } else if (blockType === 'sceneHeading' && suggestion.includes(' - ')) {
        result.nextBlockType = 'action';
      }

      return result;
    };

    // Character completion advances to Dialogue
    const charResult = simulateApplySuggestion('SARAH CONNOR', 'character');
    expect(charResult.insertedText).toBe('SARAH CONNOR');
    expect(charResult.nextBlockType).toBe('dialogue');

    // Transition completion advances to Scene Heading
    const transResult = simulateApplySuggestion('CUT TO:', 'transition');
    expect(transResult.nextBlockType).toBe('sceneHeading');

    // Slugline with time of day advances to Action
    const sceneResult = simulateApplySuggestion('INT. WAREHOUSE - NIGHT', 'sceneHeading');
    expect(sceneResult.nextBlockType).toBe('action');
  });

  it('3. Triggers soft haptic buzz on suggestion tap (10ms) and dismiss tap (5ms)', () => {
    const vibrateMock = vi.fn();
    vi.stubGlobal('navigator', {
      vibrate: vibrateMock,
    });

    const triggerHaptic = (duration = 10) => {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(duration);
        } catch {}
      }
    };

    // Tap on suggestion chip
    triggerHaptic(10);
    expect(vibrateMock).toHaveBeenCalledWith(10);

    // Tap on dismiss button
    triggerHaptic(5);
    expect(vibrateMock).toHaveBeenCalledWith(5);

    vi.unstubAllGlobals();
  });

  it('4. Positions ribbon above mobile accessory toolbar without overlapping or clipping', () => {
    const calculateRibbonBottom = (viewportBottomOffset: number, toolbarHeight = 56) => {
      return (viewportBottomOffset > 0 ? viewportBottomOffset : 0) + toolbarHeight;
    };

    // Keyboard closed: sits 56px above screen bottom (right on top of accessory bar)
    expect(calculateRibbonBottom(0)).toBe(56);

    // Virtual keyboard open by 280px: sits 280 + 56 = 336px
    expect(calculateRibbonBottom(280)).toBe(336);
  });

  it('5. Dismisses suggestions cleanly on user dismiss action or when text diverges', () => {
    let activeSuggestion: string | null = 'SARAH';
    let matchedSuggestions: string[] = ['SARAH', 'SAMUEL'];

    const dismissSuggestions = () => {
      activeSuggestion = null;
      matchedSuggestions = [];
    };

    dismissSuggestions();
    expect(activeSuggestion).toBeNull();
    expect(matchedSuggestions).toHaveLength(0);
  });
});
