import { describe, it, expect } from 'vitest';
import { canReorderScenes } from '../packages/screenplay-schema/src';
import { SceneItem } from '../apps/web/src/components/SceneNavigator';
import {
  filterBeatScenes,
  getBeatSceneKeys,
  updateBeatSummaryMap,
} from '../apps/web/src/components/BeatBoard';

describe('Beat Board & Visual Outline Architecture', () => {
  const sampleScenes: SceneItem[] = [
    {
      id: 1,
      slugline: 'INT. COFFEE SHOP - MORNING',
      setting: 'INT',
      location: 'COFFEE SHOP',
      timeOfDay: 'MORNING',
      fountainText: 'INT. COFFEE SHOP - MORNING\n\nCoffee brews.',
      characters: ['ALEX', 'BARISTA'],
      actionSnippet: 'Alex taps impatiently on the wooden counter.',
      eighths: '2/8',
    },
    {
      id: 2,
      slugline: 'EXT. DOWNTOWN STREET - DAY',
      setting: 'EXT',
      location: 'DOWNTOWN STREET',
      timeOfDay: 'DAY',
      fountainText: 'EXT. DOWNTOWN STREET - DAY\n\nRain begins to fall.',
      characters: ['ALEX', 'MYSTERIOUS STRANGER'],
      actionSnippet: 'Alex flees into the crowded pedestrian tunnel.',
      eighths: '5/8',
    },
    {
      id: 3,
      slugline: 'INT/EXT. SUBWAY ENTRANCE - CONTINUOUS',
      setting: 'INT/EXT',
      location: 'SUBWAY ENTRANCE',
      timeOfDay: 'CONTINUOUS',
      fountainText: 'INT/EXT. SUBWAY ENTRANCE - CONTINUOUS',
      characters: ['MYSTERIOUS STRANGER'],
      actionSnippet: 'The stranger watches Alex vanish down the stairs.',
      eighths: '1/8',
    },
  ];

  describe('Search & Filter Engine (Issue #77)', () => {
    it('filters beats by setting (INT vs EXT vs INT/EXT)', () => {
      const intScenes = filterBeatScenes(sampleScenes, '', 'INT');
      expect(intScenes.length).toBe(1);
      expect(intScenes[0].slugline).toBe('INT. COFFEE SHOP - MORNING');

      const extScenes = filterBeatScenes(sampleScenes, '', 'EXT');
      expect(extScenes.length).toBe(1);
      expect(extScenes[0].slugline).toBe('EXT. DOWNTOWN STREET - DAY');

      const mixedScenes = filterBeatScenes(sampleScenes, '', 'INT/EXT');
      expect(mixedScenes.length).toBe(1);
      expect(mixedScenes[0].slugline).toContain('SUBWAY ENTRANCE');
    });

    it('matches search strictly against scene headings (sluglines) and ignores action/characters', () => {
      expect(filterBeatScenes(sampleScenes, 'SUBWAY').map((s) => s.id)).toEqual([3]);
      expect(filterBeatScenes(sampleScenes, 'coffee shop').map((s) => s.id)).toEqual([1]);
      // Must NOT match body action ("pedestrian") or character names ("Barista", "Alex")
      expect(filterBeatScenes(sampleScenes, 'Barista')).toHaveLength(0);
      expect(filterBeatScenes(sampleScenes, 'pedestrian')).toHaveLength(0);
      expect(filterBeatScenes(sampleScenes, 'Alex')).toHaveLength(0);
      expect(filterBeatScenes(sampleScenes, 'spaceship')).toHaveLength(0);
    });
  });

  describe('User-Authored Beat Summaries (Issue #77)', () => {
    it('generates deterministic unique keys per scene including duplicate sluglines', () => {
      const withDuplicate: SceneItem[] = [
        ...sampleScenes,
        {
          ...sampleScenes[0],
          id: 4,
          slugline: 'INT. COFFEE SHOP - MORNING',
        },
      ];

      expect(getBeatSceneKeys(withDuplicate)).toEqual([
        'INT. COFFEE SHOP - MORNING#1',
        'EXT. DOWNTOWN STREET - DAY#1',
        'INT/EXT. SUBWAY ENTRANCE - CONTINUOUS#1',
        'INT. COFFEE SHOP - MORNING#2',
      ]);
    });

    it('stores, updates, and clears independent beat summaries without reading script prose', () => {
      const keys = getBeatSceneKeys(sampleScenes);
      let map: Record<string, string> = {};

      map = updateBeatSummaryMap(map, keys[0], 'Alex gets the encrypted thumb drive from the courier.');
      expect(map[keys[0]]).toBe('Alex gets the encrypted thumb drive from the courier.');

      map = updateBeatSummaryMap(map, keys[0], '');
      expect(map[keys[0]]).toBeUndefined();
    });
  });

  describe('Beat Reordering Logic', () => {
    it('correctly shifts scenes when dragging and dropping beat cards', () => {
      const reorder = (list: SceneItem[], from: number, to: number) => {
        const copy = [...list];
        const [moved] = copy.splice(from, 1);
        copy.splice(to, 0, moved);
        return copy;
      };

      // Move scene 0 (COFFEE SHOP) to index 2 (end)
      const reordered = reorder(sampleScenes, 0, 2);
      expect(reordered[0].id).toBe(2);
      expect(reordered[1].id).toBe(3);
      expect(reordered[2].id).toBe(1);
    });
  });

  describe('Role-Based Permissions for Beat Board', () => {
    it('allows owners and co-writers to reorder and manage beats', () => {
      expect(canReorderScenes('owner')).toBe(true);
      expect(canReorderScenes('co-writer')).toBe(true);
    });

    it('denies commenters and readers from altering beat sequence', () => {
      expect(canReorderScenes('commenter')).toBe(false);
      expect(canReorderScenes('reader')).toBe(false);
    });
  });
});
