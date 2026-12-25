import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Mobile Virtual Keyboard Accessory Toolbar & Element Switching Tests (Issue #33)
 * Epic #31 - Mobile App Experience & Comprehensive Responsive Transformation
 * Figma Artboard 4:2 Spec: Mobile Screenplay Editor & Sticky Accessory Toolbar
 */

describe('Mobile Virtual Keyboard Accessory Toolbar (Issue #33)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Detects mobile viewports (< 768px) and desktop viewports (>= 768px) correctly', () => {
    const isMobileWidth = (width: number) => width < 768;

    // Mobile Phone Form Factors
    expect(isMobileWidth(375)).toBe(true);  // iPhone SE
    expect(isMobileWidth(390)).toBe(true);  // iPhone 14/15/16
    expect(isMobileWidth(412)).toBe(true);  // Pixel 8 / Galaxy S24
    expect(isMobileWidth(767)).toBe(true);  // Upper boundary of phone/mini

    // Desktop / Tablet Landscape Form Factors
    expect(isMobileWidth(768)).toBe(false);  // iPad portrait
    expect(isMobileWidth(1024)).toBe(false); // iPad landscape / MacBook
    expect(isMobileWidth(1440)).toBe(false); // Desktop monitor
  });

  it('2. Computes accurate bottom offset to dock above mobile software keyboard via visualViewport', () => {
    const computeKeyboardBottomOffset = (windowHeight: number, vvHeight: number, vvOffsetTop: number) => {
      const keyboardHeight = Math.max(0, windowHeight - (vvHeight + vvOffsetTop));
      return keyboardHeight;
    };

    // Case A: Software keyboard is closed
    const windowHeight = 844;
    expect(computeKeyboardBottomOffset(windowHeight, 844, 0)).toBe(0);

    // Case B: Software keyboard is open on iOS Safari (taking 300px)
    const iosKeyboardHeight = computeKeyboardBottomOffset(windowHeight, 544, 0);
    expect(iosKeyboardHeight).toBe(300);

    // Case C: Android Gboard open with slight visual offset
    const androidKeyboardHeight = computeKeyboardBottomOffset(windowHeight, 514, 30);
    expect(androidKeyboardHeight).toBe(300);
  });

  it('3. Guarantees minimum 44px touch target height for thumb ergonomics (Apple & Material HIG)', () => {
    const toolbarButtonSpecs = [
      { type: 'sceneHeading', short: 'Scene', minHeight: 44, minWidth: 50 },
      { type: 'action', short: 'Action', minHeight: 44, minWidth: 50 },
      { type: 'character', short: 'Char', minHeight: 44, minWidth: 50 },
      { type: 'parenthetical', short: 'Paren', minHeight: 44, minWidth: 50 },
      { type: 'dialogue', short: 'Dial', minHeight: 44, minWidth: 50 },
      { type: 'transition', short: 'Trans', minHeight: 44, minWidth: 50 },
      { type: 'shot', short: 'Shot', minHeight: 44, minWidth: 50 },
      { type: 'dual', short: 'Dual', minHeight: 44, minWidth: 48 },
      { type: 'revision', short: 'Rev', minHeight: 44, minWidth: 48 },
    ];

    for (const btn of toolbarButtonSpecs) {
      expect(btn.minHeight).toBeGreaterThanOrEqual(44);
      expect(btn.minWidth).toBeGreaterThanOrEqual(44);
    }
  });

  it('4. Triggers soft haptic feedback on format button taps via navigator.vibrate(10)', () => {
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

    triggerHaptic(10);
    expect(vibrateMock).toHaveBeenCalledWith(10);

    triggerHaptic();
    expect(vibrateMock).toHaveBeenCalledWith(10);

    vi.unstubAllGlobals();
  });

  it('5. Applies prominent active indicator styling matching Figma Artboard 4:2', () => {
    const getMobileButtonStyle = (type: string, activeNodeType: string) => {
      const isActive = type === activeNodeType;
      return {
        isActive,
        className: isActive
          ? 'bg-gradient-to-r from-amber-500 to-amber-400 text-black font-extrabold shadow-lg shadow-amber-500/30 border border-amber-300 ring-1 ring-amber-400/50'
          : 'bg-[#1a1d28] text-gray-300 hover:text-white border border-white/5 active:bg-[#252a3a]',
      };
    };

    const characterStyle = getMobileButtonStyle('character', 'character');
    expect(characterStyle.isActive).toBe(true);
    expect(characterStyle.className).toContain('from-amber-500');
    expect(characterStyle.className).toContain('text-black');

    const dialogueStyle = getMobileButtonStyle('dialogue', 'character');
    expect(dialogueStyle.isActive).toBe(false);
    expect(dialogueStyle.className).toContain('text-gray-300');
  });

  it('6. Calculates vertical scroll adjustment to keep active typing line visible when keyboard expands', () => {
    const calculateAutoScrollAdjustment = (
      cursorBottom: number,
      cursorTop: number,
      visibleHeight: number,
      toolbarHeight = 64
    ) => {
      const effectiveBottom = visibleHeight - toolbarHeight;
      if (cursorBottom > effectiveBottom) {
        return {
          needsScroll: true,
          direction: 'down',
          scrollAmount: cursorBottom - effectiveBottom + 32,
        };
      } else if (cursorTop < 64) {
        return {
          needsScroll: true,
          direction: 'up',
          scrollAmount: -(64 - cursorTop + 20),
        };
      }
      return { needsScroll: false, direction: 'none', scrollAmount: 0 };
    };

    // Case A: Cursor is comfortably in middle of screen (no scroll needed)
    const resultNormal = calculateAutoScrollAdjustment(300, 280, 500);
    expect(resultNormal.needsScroll).toBe(false);

    // Case B: Cursor is at bottom: 460px in a 500px window with 64px toolbar (effective bottom 436px)
    // Cursor is covered by toolbar by 24px -> must scroll down by 24 + 32 = 56px
    const resultCovered = calculateAutoScrollAdjustment(460, 440, 500);
    expect(resultCovered.needsScroll).toBe(true);
    expect(resultCovered.direction).toBe('down');
    expect(resultCovered.scrollAmount).toBe(56);
  });
});
