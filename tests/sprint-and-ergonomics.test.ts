import { describe, it, expect } from 'vitest';

describe('Sprint Mode, Typewriter Scrolling & Editor Ergonomics', () => {
  describe('Writing Sprint Engine', () => {
    it('calculates net words written from starting baseline and completion percentage', () => {
      const calculateSprintStats = (
        currentWords: number,
        startWords: number,
        targetWords: number
      ) => {
        const wordsWritten = Math.max(0, currentWords - startWords);
        const progressPercent = Math.min(
          100,
          Math.round((wordsWritten / targetWords) * 100)
        );
        const isGoalAchieved = wordsWritten >= targetWords;
        return { wordsWritten, progressPercent, isGoalAchieved };
      };

      const stats1 = calculateSprintStats(150, 100, 300);
      expect(stats1.wordsWritten).toBe(50);
      expect(stats1.progressPercent).toBe(17);
      expect(stats1.isGoalAchieved).toBe(false);

      const stats2 = calculateSprintStats(450, 100, 300);
      expect(stats2.wordsWritten).toBe(350);
      expect(stats2.progressPercent).toBe(100);
      expect(stats2.isGoalAchieved).toBe(true);
    });

    it('formats sprint remaining countdown in mm:ss format', () => {
      const formatTime = (totalSeconds: number) => {
        const mins = Math.floor(totalSeconds / 60);
        const secs = totalSeconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
      };

      expect(formatTime(25 * 60)).toBe('25:00');
      expect(formatTime(125)).toBe('02:05');
      expect(formatTime(9)).toBe('00:09');
      expect(formatTime(0)).toBe('00:00');
    });
  });

  describe('Typewriter Scrolling Centering Logic', () => {
    it('calculates viewport vertical scroll offset to keep active line centered', () => {
      const computeTypewriterScroll = (
        activeLineTop: number,
        viewportHeight: number,
        centerRatio: number = 0.45
      ) => {
        // Keeps active writing line at centerRatio (e.g. 45%) of screen height
        const targetScroll = Math.max(0, activeLineTop - viewportHeight * centerRatio);
        return Math.round(targetScroll);
      };

      const viewportHeight = 1000;
      // Line is at top 600px
      const scroll = computeTypewriterScroll(600, viewportHeight, 0.45);
      expect(scroll).toBe(150); // 600 - 450 = 150

      // Line is at top 300px (less than 450px)
      const scrollEarly = computeTypewriterScroll(300, viewportHeight, 0.45);
      expect(scrollEarly).toBe(0); // clamps to 0
    });
  });

  describe('Editor Locking & Read-Only State', () => {
    it('determines editor editable state based on project lock, user role, and preview mode', () => {
      const isEditorEditable = (
        isProjectLocked: boolean,
        role: string,
        isPreview: boolean
      ) => {
        if (isProjectLocked) return false;
        if (isPreview) return false;
        if (role === 'reader' || role === 'commenter') return false;
        return true;
      };

      expect(isEditorEditable(false, 'owner', false)).toBe(true);
      expect(isEditorEditable(false, 'co-writer', false)).toBe(true);
      expect(isEditorEditable(true, 'owner', false)).toBe(false); // Locked
      expect(isEditorEditable(false, 'reader', false)).toBe(false); // Reader role
      expect(isEditorEditable(false, 'commenter', false)).toBe(false); // Commenter role
      expect(isEditorEditable(false, 'owner', true)).toBe(false); // Preview mode
    });
  });
});
