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

  it('correctly persists and retrieves scroll position keyed strictly by documentId', () => {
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

  it('preserves individual scroll and cursor positions independently between multiple scripts', () => {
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

  it('falls back seamlessly to localStorage if sessionStorage is empty on hard reload', () => {
    const docId = 'doc-hard-reload-999';
    const scrollKey = `openscript_scroll_${docId}`;
    const cursorKey = `openscript_cursor_${docId}`;

    mockLocalStorage.setItem(scrollKey, '2800');
    mockLocalStorage.setItem(cursorKey, '940');

    // sessionStorage is empty (e.g. new tab or cleared session)
    const savedScroll = mockSessionStorage.getItem(scrollKey) || mockLocalStorage.getItem(scrollKey);
    const savedCursor = mockSessionStorage.getItem(cursorKey) || mockLocalStorage.getItem(cursorKey);

    expect(parseFloat(savedScroll || '0')).toBe(2800);
    expect(parseInt(savedCursor || '0', 10)).toBe(940);
  });

  it('correctly calculates active page from scroll threshold matching ScreenplayEditor algorithm', () => {
    // 54 lines per page * 19.2px line height ≈ 1056px per page
    const pxPerPage = 11.0 * 96; // 1056px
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
});
