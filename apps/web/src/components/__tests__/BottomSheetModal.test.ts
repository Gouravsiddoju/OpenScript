import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  shouldDismissBottomSheetSwipe,
  DEFAULT_SWIPE_DISMISS_THRESHOLD_PX,
} from '../BottomSheetModal';

describe('Issue #35: Responsive Slide-Up Bottom Sheet Modals', () => {
  it('dismisses on downward swipe past threshold when sheet content is scrolled to top', () => {
    expect(shouldDismissBottomSheetSwipe(DEFAULT_SWIPE_DISMISS_THRESHOLD_PX, 0)).toBe(true);
    expect(shouldDismissBottomSheetSwipe(120, 0)).toBe(true);
    expect(shouldDismissBottomSheetSwipe(40, 0)).toBe(false);
    expect(shouldDismissBottomSheetSwipe(-30, 0)).toBe(false);
  });

  it('prevents accidental swipe-down dismissal when inner content is scrolled down', () => {
    expect(shouldDismissBottomSheetSwipe(150, 25)).toBe(false);
  });

  it('applies BottomSheetModal / swipe handle and 44px mobile touch targets across all 5 modals', () => {
    const modalFiles = [
      'AuthModal.tsx',
      'UserProfileModal.tsx',
      'ExportModal.tsx',
      'ShareModal.tsx',
      'TitlePageModal.tsx',
    ];

    const bottomSheetSrc = fs.readFileSync(
      path.resolve(__dirname, '../BottomSheetModal.tsx'),
      'utf-8'
    );
    expect(bottomSheetSrc).toContain('fixed inset-x-0 bottom-0');
    expect(bottomSheetSrc).toContain('rounded-t-3xl');
    expect(bottomSheetSrc).toContain('max-h-[90vh] overflow-y-auto');
    expect(bottomSheetSrc).toContain('w-12 h-1.5 bg-gray-600 rounded-full mx-auto my-2.5');

    for (const file of modalFiles) {
      const src = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf-8');
      expect(src).toContain('BottomSheetModal');
      expect(src).toContain('min-h-[44px]');
    }
  });
});
