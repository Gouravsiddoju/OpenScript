import { describe, it, expect } from 'vitest';
import {
  computeProductionReportData,
  buildDoodColumns,
  computeDoodMatrix,
  exportDoodCsv,
} from '../ProductionReports';

describe('Production Reports Computation Engine', () => {
  it('correctly extracts speaking characters, counts lines and words, and computes ratios', () => {
    const html = `
      <div class="script-scene-heading">INT. POLICE STATION - DAY</div>
      <div class="script-action">Rain streams down the dusty windows. Two detectives sit opposite each other.</div>
      <div class="script-character">VASUDEV REDDY</div>
      <div class="script-dialogue">Did you examine the fingerprints found on the weapon?</div>
      <div class="script-character">RAVI</div>
      <div class="script-parenthetical">(Sir! we found this on the ground.)</div>
      <div class="script-action">Vasudev examines the transparent evidence bag carefully.</div>
    `;

    const report = computeProductionReportData(html);

    expect(report.sceneHeadings.length).toBe(1);
    expect(report.sceneHeadings[0].location).toBe('POLICE STATION');
    expect(report.sceneHeadings[0].setting).toBe('INT');

    // Both Vasudev and Ravi must be in speaking cast
    const castNames = report.sortedCharacters.map(([name]) => name);
    expect(castNames).toContain('VASUDEV REDDY');
    expect(castNames).toContain('RAVI');

    const vasudev = report.sortedCharacters.find(([name]) => name === 'VASUDEV REDDY')?.[1];
    expect(vasudev?.lines).toBe(1);
    expect(vasudev?.words).toBe(9);

    const ravi = report.sortedCharacters.find(([name]) => name === 'RAVI')?.[1];
    expect(ravi?.lines).toBe(1);
    expect(ravi?.words).toBe(7);

    expect(report.totalWords).toBeGreaterThan(0);
    expect(report.dialogueWords).toBe(16);
    expect(report.dialogueRatio).toBeGreaterThan(0);
  });

  it('filters out non-characters from Cast Breakdown Report completely', () => {
    const html = `
      <div class="script-scene-heading">EXT. HIGHWAY - NIGHT</div>
      <div class="script-action">Headlights pierce through the dense fog.</div>
      <div class="script-character">THE NEXT DAY</div>
      <div class="script-character">IN THE NIGHT</div>
      <div class="script-character">LATER THAT DAY</div>
      <div class="script-character">AFTER FEW MONTHS</div>
      <div class="script-character">AFTER TWO DAYS</div>
      <div class="script-character">ZOOM OUT SLOWLY</div>
      <div class="script-character">THE END</div>
      <div class="script-character">MAYA</div>
      <div class="script-dialogue">The transmission has been intercepted.</div>
    `;

    const report = computeProductionReportData(html);

    const castNames = report.sortedCharacters.map(([name]) => name);
    // Only MAYA should be in the speaking cast
    expect(castNames).toEqual(['MAYA']);

    // Non-characters must be completely excluded
    expect(castNames).not.toContain('THE NEXT DAY');
    expect(castNames).not.toContain('IN THE NIGHT');
    expect(castNames).not.toContain('LATER THAT DAY');
    expect(castNames).not.toContain('AFTER FEW MONTHS');
    expect(castNames).not.toContain('AFTER TWO DAYS');
    expect(castNames).not.toContain('ZOOM OUT SLOWLY');
    expect(castNames).not.toContain('THE END');
  });

  it('extracts clean scene locations from super titles and numbered headings', () => {
    const html = `
      <div class="script-scene-heading">SUPER TITLE: "3. THE CASE"</div>
      <div class="script-action">The case files lie spread out over the steel desk.</div>
      <div class="script-scene-heading">4. THE DEATH</div>
      <div class="script-action">A crow caws on the telephone wire.</div>
      <div class="script-scene-heading">COFFEE SHOP - NIGHT</div>
      <div class="script-action">Steam rises from ceramic mugs.</div>
    `;

    const report = computeProductionReportData(html);

    expect(report.sceneHeadings.length).toBe(3);
    expect(report.sceneHeadings[0].location).toBe('3. THE CASE');
    expect(report.sceneHeadings[1].location).toBe('4. THE DEATH');
    expect(report.sceneHeadings[2].location).toBe('COFFEE SHOP');
    expect(report.sortedLocations.length).toBe(3);
  });

  it('filters DISCLAIMER, WARNING, NOTE, PROLOGUE, EPILOGUE and pre-scene dialogue (Issue #40)', () => {
    const html = `
      <div class="script-character">DISCLAIMER</div>
      <div class="script-dialogue">All characters appearing in this work are fictitious.</div>
      <div class="script-character">GHOST PRE SCENE</div>
      <div class="script-dialogue">Line before any scene heading exists.</div>
      <div class="script-scene-heading">INT. COURTROOM - DAY</div>
      <div class="script-character">WARNING: SENSITIVE CONTENT</div>
      <div class="script-character">AUTHOR'S NOTE</div>
      <div class="script-character">PROLOGUE</div>
      <div class="script-character">EPILOGUE</div>
      <div class="script-character">ARJUN</div>
      <div class="script-dialogue">Your Honor, we rest our case.</div>
    `;

    const report = computeProductionReportData(html);
    const castNames = report.sortedCharacters.map(([name]) => name);

    expect(castNames).toEqual(['ARJUN']);
    expect(castNames).not.toContain('DISCLAIMER');
    expect(castNames).not.toContain('GHOST PRE SCENE');
    expect(castNames).not.toContain('WARNING: SENSITIVE CONTENT');
    expect(castNames).not.toContain("AUTHOR'S NOTE");
    expect(castNames).not.toContain('PROLOGUE');
    expect(castNames).not.toContain('EPILOGUE');
  });

  it('computes DOOD statuses, daily cast totals, shoot-day grouping, and CSV export (Issue #40)', () => {
    const html = `
      <div class="script-scene-heading">INT. STUDIO - DAY</div>
      <div class="script-character">ALICE</div>
      <div class="script-dialogue">Rolling camera one.</div>
      <div class="script-scene-heading">EXT. ROOFTOP - NIGHT</div>
      <div class="script-character">BOB</div>
      <div class="script-dialogue">Wait for my signal.</div>
      <div class="script-scene-heading">INT. STUDIO - NIGHT</div>
      <div class="script-character">ALICE</div>
      <div class="script-dialogue">We wrapped the second studio setup.</div>
      <div class="script-character">BOB</div>
      <div class="script-dialogue">Look at the playback monitor.</div>
    `;

    const report = computeProductionReportData(html);

    // 1. Chronological Scenes mode
    const sceneCols = buildDoodColumns(report.sceneHeadings, 'scenes');
    const sceneMatrix = computeDoodMatrix(report.sortedCharacters, sceneCols);

    expect(sceneCols.map((c) => c.label)).toEqual(['#1', '#2', '#3']);
    expect(sceneMatrix.dailyCastTotals).toEqual([1, 1, 2]);

    const aliceRow = sceneMatrix.rows.find((r) => r.character === 'ALICE')!;
    const bobRow = sceneMatrix.rows.find((r) => r.character === 'BOB')!;
    expect(aliceRow.statuses).toEqual(['SW', 'H', 'FW']);
    expect(bobRow.statuses).toEqual(['-', 'SW', 'FW']);

    // 2. Shoot Days mode (groups Scene #1 & #3 under STUDIO -> Day 1, Scene #2 ROOFTOP -> Day 2)
    const dayCols = buildDoodColumns(report.sceneHeadings, 'shoot-days');
    const dayMatrix = computeDoodMatrix(report.sortedCharacters, dayCols);

    expect(dayCols).toHaveLength(2);
    expect(dayCols[0].label).toBe('Day 1');
    expect(dayCols[0].sceneIds).toEqual([1, 3]);
    expect(dayCols[1].label).toBe('Day 2');
    expect(dayCols[1].sceneIds).toEqual([2]);
    expect(dayMatrix.dailyCastTotals).toEqual([2, 1]);

    // 3. CSV Export includes character rows and DAILY CAST TOTAL footer
    const csv = exportDoodCsv(dayMatrix, 'shoot-days');
    expect(csv).toContain('CHARACTER');
    expect(csv).toContain('ALICE,SWF,-,1');
    expect(csv).toContain('BOB,SW,FW,2');
    expect(csv).toContain('DAILY CAST TOTAL,2,1,3');
  });

  it('wires clickable scene pills in Locations & Sets breakdown to scene navigation (Issue #39)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');

    const reportsSrc = fs.readFileSync(
      path.resolve(__dirname, '../ProductionReports.tsx'),
      'utf-8'
    );
    const appSrc = fs.readFileSync(
      path.resolve(__dirname, '../../App.tsx'),
      'utf-8'
    );

    expect(reportsSrc).toContain('onNavigateToScene?: (sceneNumber: number) => void;');
    expect(reportsSrc).toContain('onClick={() => onNavigateToScene?.(s.id)}');
    expect(reportsSrc).toContain('title={s.text}');
    expect(reportsSrc).toContain('cursor-pointer');
    expect(appSrc).toContain('onNavigateToScene={(sceneNum) =>');
    expect(appSrc).toContain('scrollToScene(sceneNum - 1)');
  });
});
