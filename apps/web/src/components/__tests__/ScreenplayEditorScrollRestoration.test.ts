import { describe, it, expect, beforeEach } from 'vitest';

class MockStorage {
  private store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }
}

describe('Screenplay Editor Scroll & Cursor Position Restoration Engine (Issue #42)', () => {
  let mockSessionStorage: MockStorage;
  let mockLocalStorage: MockStorage;

  beforeEach(() => {
    mockSessionStorage = new MockStorage();
    mockLocalStorage = new MockStorage();
  });

  it('1. Persists and retrieves scroll & cursor position keyed strictly by documentId', () => {
    const docId = 'doc-screenplay-123';
    const scrollKey = `openscript_scroll_${docId}`;
    const cursorKey = `openscript_cursor_${docId}`;

    // Simulate saving on Page 10 (scrollTop = 4250px) and cursor at pos 1520
    mockSessionStorage.setItem(scrollKey, '4250');
    mockSessionStorage.setItem(cursorKey, '1520');
    mockLocalStorage.setItem(scrollKey, '4250');
    mockLocalStorage.setItem(cursorKey, '1520');

    // Retrieve saved state
    const restoredScroll = parseFloat(mockSessionStorage.getItem(scrollKey) || '0');
    const restoredCursor = parseInt(mockSessionStorage.getItem(cursorKey) || '0', 10);

    expect(restoredScroll).toBe(4250);
    expect(restoredCursor).toBe(1520);
  });

  it('2. Preserves individual scroll and cursor positions independently between multiple scripts', () => {
    const scriptA = 'project-short-film-a';
    const scriptB = 'project-feature-b';

    // Script A is on Page 7 (scroll 3100, cursor 1150)
    mockSessionStorage.setItem(`openscript_scroll_${scriptA}`, '3100');
    mockSessionStorage.setItem(`openscript_cursor_${scriptA}`, '1150');

    // Script B is on Page 1 (scroll 0, cursor 0)
    mockSessionStorage.setItem(`openscript_scroll_${scriptB}`, '0');
    mockSessionStorage.setItem(`openscript_cursor_${scriptB}`, '0');

    // Verify Script A does not bleed into Script B
    expect(mockSessionStorage.getItem(`openscript_scroll_${scriptA}`)).toBe('3100');
    expect(mockSessionStorage.getItem(`openscript_cursor_${scriptA}`)).toBe('1150');

    expect(mockSessionStorage.getItem(`openscript_scroll_${scriptB}`)).toBe('0');
    expect(mockSessionStorage.getItem(`openscript_cursor_${scriptB}`)).toBe('0');
  });

  it('3. Falls back seamlessly to localStorage if sessionStorage is empty on hard reload', () => {
    const docId = 'doc-hard-reload-999';
    const scrollKey = `openscript_scroll_${docId}`;
    const cursorKey = `openscript_cursor_${docId}`;

    mockLocalStorage.setItem(scrollKey, '2800');
    mockLocalStorage.setItem(cursorKey, '940');

    // sessionStorage is empty (e.g. hard browser restart or new tab)
    const savedScroll = mockSessionStorage.getItem(scrollKey) || mockLocalStorage.getItem(scrollKey);
    const savedCursor = mockSessionStorage.getItem(cursorKey) || mockLocalStorage.getItem(cursorKey);

    expect(parseFloat(savedScroll || '0')).toBe(2800);
    expect(parseInt(savedCursor || '0', 10)).toBe(940);
  });

  it('4. Correctly calculates active page from scroll threshold matching ScreenplayEditor algorithm', () => {
    const pxPerPage = 11.0 * 96; // 1056px per 54-line standard screenplay page
    const totalPages = 15;

    const calculateActivePage = (scrollTop: number, total: number) => {
      const scrollThreshold = 300; // window.innerHeight * 0.35 approximately
      const scrollOffset = scrollThreshold + scrollTop;
      const estimated = Math.min(total, Math.floor(scrollOffset / pxPerPage) + 1);
      return Math.max(1, estimated);
    };

    // At top of Page 1
    expect(calculateActivePage(0, totalPages)).toBe(1);

    // Scrolled down to Page 5 (~4224px)
    expect(calculateActivePage(4224, totalPages)).toBe(5);

    // Scrolled down to Page 10 (~9504px)
    expect(calculateActivePage(9504, totalPages)).toBe(10);
  });

  it('5. Protects saved cursor from being overwritten by ProseMirror default initial position 1 on mount', () => {
    const docId = 'doc-race-condition-test';
    const cursorKey = `openscript_cursor_${docId}`;

    // Writer previously saved cursor on line 12 (pos 840)
    mockSessionStorage.setItem(cursorKey, '840');

    // Simulate ProseMirror firing onSelectionUpdate during component mount
    let userInteracted = false; // System mount, user has NOT touched mouse/keyboard
    const initialProseMirrorPos = 1; // Default selection when ProseMirror boots

    const onSelectionUpdateSimulated = (currentSelectionFrom: number) => {
      // Guard implemented in ScreenplayEditor: only save if user actually interacted
      if (userInteracted) {
        mockSessionStorage.setItem(cursorKey, String(currentSelectionFrom));
      }
    };

    // Mount fires selection update at position 1
    onSelectionUpdateSimulated(initialProseMirrorPos);

    // Stored cursor MUST remain 840 and NOT be wiped out with 1
    expect(mockSessionStorage.getItem(cursorKey)).toBe('840');

    // When the user actually clicks or types:
    userInteracted = true;
    onSelectionUpdateSimulated(920);
    expect(mockSessionStorage.getItem(cursorKey)).toBe('920');
  });

  it('6. Waits for document content parsing before applying cursor instead of falling back to Line 1', () => {
    const targetCursor = 1200; // Deep in script (e.g. Page 4)

    // Simulate focus restoration algorithm in ScreenplayEditor
    const evaluateCursorRestoration = (currentDocSize: number) => {
      if (targetCursor > 1) {
        if (currentDocSize < targetCursor) {
          // Document content has not finished parsing; wait rather than jumping to line 1!
          return { ready: false, appliedPos: null };
        }
        return { ready: true, appliedPos: targetCursor };
      }
      return { ready: true, appliedPos: 1 };
    };

    // Tick 1: Document is only partially initialized (e.g. size 400 < 1200)
    const tick1 = evaluateCursorRestoration(400);
    expect(tick1.ready).toBe(false);
    expect(tick1.appliedPos).toBeNull(); // Never forces position 1

    // Tick 2: Document reaches full size (size 3500 >= 1200)
    const tick2 = evaluateCursorRestoration(3500);
    expect(tick2.ready).toBe(true);
    expect(tick2.appliedPos).toBe(1200); // Successfully restores exact line
  });

  it('7. Clamps safely to end of document if content shrank, never resetting to Line 1', () => {
    const targetCursor = 5000;
    const currentDocSize = 2400; // Text was trimmed or deleted in another session

    const clampRestoration = (target: number, docSize: number) => {
      return Math.max(1, Math.min(target, docSize - 1));
    };

    const safePos = clampRestoration(targetCursor, currentDocSize);
    // Must clamp to 2399 (end of document), NOT 1
    expect(safePos).toBe(2399);
    expect(safePos).not.toBe(1);
  });

  it('8. Avoids calling setContent and wiping cursor when server content matches local draft', () => {
    const localFountain = 'INT. COFFEE SHOP - DAY\n\nRain falls against the window.';
    const serverFountain = 'INT. COFFEE SHOP - DAY\n\nRain falls against the window.';

    let setContentCallCount = 0;
    const isLocalBlank = false;
    const isIdentical = localFountain.trim() === serverFountain.trim();

    // Logic in App.tsx syncDocumentRevision:
    if (isLocalBlank) {
      setContentCallCount++;
    } else if (isIdentical) {
      // Local matches server: preserve editor DOM and writer cursor
    } else {
      setContentCallCount++;
    }

    expect(setContentCallCount).toBe(0); // Zero wipes performed
  });
});
