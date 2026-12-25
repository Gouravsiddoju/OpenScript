import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getNextBlockAfterSmartTypeAccept } from '../ScreenplayEditor';

describe('Issue #104: SmartType Enter/Tab Autocomplete Acceptance', () => {
  it('stays on sceneHeading after accepting partial prefix or location stub without time of day', () => {
    expect(getNextBlockAfterSmartTypeAccept('sceneHeading', 'INT. ')).toBeNull();
    expect(getNextBlockAfterSmartTypeAccept('sceneHeading', 'EXT. ')).toBeNull();
    expect(getNextBlockAfterSmartTypeAccept('sceneHeading', 'INT. COFFEE SHOP - ')).toBeNull();
  });

  it('advances from sceneHeading to action only when a full time of day is completed', () => {
    expect(getNextBlockAfterSmartTypeAccept('sceneHeading', 'INT. COFFEE SHOP - DAY')).toBe('action');
    expect(getNextBlockAfterSmartTypeAccept('sceneHeading', 'EXT. ROOFTOP - NIGHT')).toBe('action');
  });

  it('advances character -> dialogue, transition -> sceneHeading, and shot -> action cleanly', () => {
    expect(getNextBlockAfterSmartTypeAccept('character', 'MAYA')).toBe('dialogue');
    expect(getNextBlockAfterSmartTypeAccept('transition', 'CUT TO:')).toBe('sceneHeading');
    expect(getNextBlockAfterSmartTypeAccept('shot', 'CLOSE UP')).toBe('action');
  });

  it('reads live suggestion refs inside handleKeyDown instead of stale useEditor closure state', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../ScreenplayEditor.tsx'), 'utf-8');

    expect(src).toContain('const currentMatches = matchedSuggestionsRef.current;');
    expect(src).toContain('selectedSuggestionIndexRef.current');
    expect(src).toContain('activeSuggestionRef.current');
    expect(src).toContain('commitSmartTypeChoice(view, chosen, true);');
    expect(src).toContain('commitSmartTypeChoice(view, chosen, false);');
  });
});
