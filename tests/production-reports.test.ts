import { describe, it, expect } from 'vitest';
import { computeProductionReportData } from '../apps/web/src/components/ProductionReports';

describe('Production Reports & Script Analytics', () => {
  const sampleHtml = `
    <div class="script-scene-heading">INT. SHERIFF STATION - NIGHT</div>
    <div class="script-action">Rain splatters against barred windows. Deputy Evans sips lukewarm coffee.</div>
    <div class="script-character">DEPUTY EVANS</div>
    <div class="script-parenthetical">(groaning)</div>
    <div class="script-dialogue">Another quiet night in Blackwood.</div>
    <div class="script-character">SHERIFF MILLER</div>
    <div class="script-dialogue">Don't jinx it Evans. Every time you say that, something explodes.</div>
    <div class="script-scene-heading">EXT. DOCKYARD WAREHOUSE - NIGHT</div>
    <div class="script-action">An explosion rips through the steel storage container.</div>
    <div class="script-character">SHERIFF MILLER</div>
    <div class="script-dialogue">See what I told you?</div>
  `;

  it('computes accurate scene breakdown with INT/EXT settings and locations', () => {
    const data = computeProductionReportData(sampleHtml);

    expect(data.sceneHeadings.length).toBe(2);
    expect(data.sceneHeadings[0].setting).toBe('INT');
    expect(data.sceneHeadings[0].location).toContain('SHERIFF STATION');
    expect(data.sceneHeadings[1].setting).toBe('EXT');
    expect(data.sceneHeadings[1].location).toContain('DOCKYARD WAREHOUSE');
  });

  it('computes character speaking stats, line counts, and scene appearances', () => {
    const data = computeProductionReportData(sampleHtml);

    expect(data.sortedCharacters.length).toBe(2);

    const charMap = new Map(data.sortedCharacters);
    const millerStats = charMap.get('SHERIFF MILLER');
    const evansStats = charMap.get('DEPUTY EVANS');

    expect(millerStats).toBeDefined();
    expect(millerStats?.lines).toBe(2);
    expect(millerStats?.scenes.size).toBe(2); // Appears in both scenes

    expect(evansStats).toBeDefined();
    expect(evansStats?.lines).toBe(2);
    expect(evansStats?.scenes.size).toBe(1); // Appears only in scene 1
  });

  it('calculates dialogue vs action word counts and ratios', () => {
    const data = computeProductionReportData(sampleHtml);

    expect(data.totalWords).toBeGreaterThan(0);
    expect(data.actionWords).toBeGreaterThan(0);
    expect(data.dialogueWords).toBeGreaterThan(0);
    expect(data.totalWords).toBe(data.actionWords + data.dialogueWords);

    expect(data.dialogueRatio + data.actionRatio).toBeCloseTo(100, 1);
  });

  it('aggregates scenes grouped by location for shooting schedule breakdown', () => {
    const data = computeProductionReportData(sampleHtml);

    expect(data.sortedLocations.length).toBe(2);
    const locationNames = data.sortedLocations.map(([name]) => name);
    expect(locationNames.some((l) => l.includes('SHERIFF STATION'))).toBe(true);
    expect(locationNames.some((l) => l.includes('DOCKYARD WAREHOUSE'))).toBe(true);
  });
});
