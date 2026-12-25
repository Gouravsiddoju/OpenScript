import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  shouldToggleFocusModeOnDoubleClick,
  shouldExitFocusModeOnEscape,
} from '../../utils/focusMode';

function mockElementWithClosest(matchedSelector: string | null) {
  return {
    closest: (selector: string) => {
      if (!matchedSelector) return null;
      return selector.includes(matchedSelector) ? ({} as Element) : null;
    },
  } as unknown as EventTarget;
}

describe('Issue #74: True Distraction-Free Fullscreen Writing Mode', () => {
  it('allows double-clicking the calm desk backdrop outside paper and floating controls', () => {
    const deskTarget = mockElementWithClosest(null);
    expect(shouldToggleFocusModeOnDoubleClick(deskTarget)).toBe(true);
    expect(shouldToggleFocusModeOnDoubleClick(null)).toBe(false);
  });

  it('ignores double-clicks inside screenplay paper, title page, floating UI, or buttons', () => {
    expect(shouldToggleFocusModeOnDoubleClick(mockElementWithClosest('.screenplay-page'))).toBe(false);
    expect(shouldToggleFocusModeOnDoubleClick(mockElementWithClosest('.screenplay-title-page'))).toBe(false);
    expect(shouldToggleFocusModeOnDoubleClick(mockElementWithClosest('[data-floating-ui]'))).toBe(false);
    expect(shouldToggleFocusModeOnDoubleClick(mockElementWithClosest('button'))).toBe(false);
    expect(shouldToggleFocusModeOnDoubleClick(mockElementWithClosest('[role="dialog"]'))).toBe(false);
  });

  it('exits focus mode on Escape only when focus mode is active and no modal/popup blocks it', () => {
    expect(shouldExitFocusModeOnEscape({ focusMode: true, hasBlockingOverlay: false })).toBe(true);
    expect(shouldExitFocusModeOnEscape({ focusMode: true, hasBlockingOverlay: true })).toBe(false);
    expect(shouldExitFocusModeOnEscape({ focusMode: false, hasBlockingOverlay: false })).toBe(false);
  });

  it('wires distraction-free toggles, hidden chrome, and double-click handler in App and ScreenplayEditor', () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');
    const editorSrc = fs.readFileSync(path.resolve(__dirname, '../ScreenplayEditor.tsx'), 'utf-8');

    expect(appSrc).toContain('!focusMode && isHeaderVisible');
    expect(appSrc).toContain('{!focusMode && (');
    expect(appSrc).toContain('data-testid="focus-mode-toggle"');
    expect(appSrc).toContain('data-testid="exit-focus-mode"');
    expect(appSrc).toContain('shouldToggleFocusModeOnDoubleClick');
    expect(appSrc).toContain('shouldExitFocusModeOnEscape');
    expect(appSrc).toContain('isFocusMode={focusMode}');

    expect(editorSrc).toContain('canEditScreenplay(currentUserRole) && !isFocusMode');
    expect(editorSrc).toContain('{!isFocusMode && (');
    expect(editorSrc).toContain('data-smarttype-popup="true"');
  });
});
