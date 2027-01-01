import { describe, it, expect } from 'vitest';
import { parseFountain, parseFountainWithMetadata } from '../parser';
import { serializeFountain } from '../serializer';
import { fountainToHtml } from '../html';
import { CanonicalScreenplayDocument } from '@openscript/screenplay-schema';

describe('Fountain Parser & Serializer', () => {
  it('parses standard scene headings correctly', () => {
    const text = `INT. COFFEE SHOP - DAY\n\nA barista steams milk behind the counter.`;
    const blocks = parseFountain(text);

    expect(blocks.length).toBe(2);
    expect(blocks[0].type).toBe('sceneHeading');
    expect(blocks[0].text).toBe('INT. COFFEE SHOP - DAY');
    expect(blocks[1].type).toBe('action');
    expect(blocks[1].text).toBe('A barista steams milk behind the counter.');
  });

  it('parses super titles and numbered headings as scene headings', () => {
    const text = `SUPER TITLE: "3. THE CASE"\n\nVasudev inspects the crime scene.\n\n4. THE DEATH\n\nA shadow moves along the wall.`;
    const blocks = parseFountain(text);

    expect(blocks[0].type).toBe('sceneHeading');
    expect(blocks[0].text).toBe('SUPER TITLE: "3. THE CASE"');
    expect(blocks[1].type).toBe('action');
    expect(blocks[2].type).toBe('sceneHeading');
    expect(blocks[2].text).toBe('4. THE DEATH');
    expect(blocks[3].type).toBe('action');
  });

  it('correctly parses dialogue even with blank line under character and parenthetical', () => {
    const text = `ASSISTANT\n\nWhat do you think sir?\n\nDETECTIVE\n\n(with sign)\n\nthere are no suspects?\n\nAssistant listening carefully.\n\nDETECTIVE\n\nso that ring is either his engagement ring.`;
    const blocks = parseFountain(text);

    expect(blocks[0].type).toBe('character');
    expect(blocks[0].text).toBe('ASSISTANT');
    expect(blocks[1].type).toBe('dialogue');
    expect(blocks[1].text).toBe('What do you think sir?');

    expect(blocks[2].type).toBe('character');
    expect(blocks[2].text).toBe('DETECTIVE');
    expect(blocks[3].type).toBe('parenthetical');
    expect(blocks[3].text).toBe('(with sign)');
    expect(blocks[4].type).toBe('dialogue');
    expect(blocks[4].text).toBe('there are no suspects?');

    expect(blocks[5].type).toBe('action');
    expect(blocks[5].text).toBe('Assistant listening carefully.');

    expect(blocks[6].type).toBe('character');
    expect(blocks[6].text).toBe('DETECTIVE');
    expect(blocks[7].type).toBe('dialogue');
    expect(blocks[7].text).toBe('so that ring is either his engagement ring.');
  });

  it('parses character cue and dialogue sequence', () => {
    const text = `JOHN\n(quietly)\nWe cannot stay here any longer.`;
    const blocks = parseFountain(text);

    expect(blocks.length).toBe(3);
    expect(blocks[0].type).toBe('character');
    expect(blocks[0].text).toBe('JOHN');
    expect(blocks[1].type).toBe('parenthetical');
    expect(blocks[1].text).toBe('(quietly)');
    expect(blocks[2].type).toBe('dialogue');
    expect(blocks[2].text).toBe('We cannot stay here any longer.');
  });

  it('filters out non-character cues from becoming characters', () => {
    const text = `THE NEXT DAY\n\nRain drums against the glass.\n\nZOOM OUT SLOWLY\n\nIN THE NIGHT\n\nAFTER FEW MONTHS\n\nTHE END`;
    const blocks = parseFountain(text);

    const characterBlocks = blocks.filter((b) => b.type === 'character');
    expect(characterBlocks.length).toBe(0);

    expect(blocks.some((b) => b.type === 'action' && b.text.includes('THE NEXT DAY'))).toBe(true);
    expect(blocks.some((b) => b.type === 'shot' && b.text.includes('ZOOM OUT SLOWLY'))).toBe(true);
  });

  it('parses transitions correctly', () => {
    const text = `> CUT TO:\n\nCUT TO:`;
    const blocks = parseFountain(text);

    expect(blocks.length).toBe(2);
    expect(blocks[0].type).toBe('transition');
    expect(blocks[0].text).toBe('CUT TO:');
    expect(blocks[1].type).toBe('transition');
    expect(blocks[1].text).toBe('CUT TO:');
  });

  it('parses shot elements correctly without misidentifying as characters or actions', () => {
    const text = `BACKDROP OF BOTH ASSISTANT AND DETECTIVE STANDING INFRONT OF WALL FILLED WITH PHOTOGRAPHS AND STICKYNOTES.\n\nThen assistant proceeds to asks questions.\n\nZOOM OUT SLOWLY\n\nA CLOSE UP ON DETECTIVE FACE.\n\nANGLE ON DOOR`;
    const blocks = parseFountain(text);

    expect(blocks[0].type).toBe('shot');
    expect(blocks[0].text).toContain('BACKDROP OF BOTH ASSISTANT AND DETECTIVE');
    expect(blocks[1].type).toBe('action');
    expect(blocks[2].type).toBe('shot');
    expect(blocks[2].text).toBe('ZOOM OUT SLOWLY');
    expect(blocks[3].type).toBe('shot');
    expect(blocks[3].text).toBe('A CLOSE UP ON DETECTIVE FACE.');
    expect(blocks[4].type).toBe('shot');
    expect(blocks[4].text).toBe('ANGLE ON DOOR');
  });

  it('serializes canonical screenplay documents to fountain format including shots', () => {
    const doc: CanonicalScreenplayDocument = {
      schemaVersion: 2,
      id: crypto.randomUUID(),
      projectId: crypto.randomUUID(),
      revisionNumber: 1,
      metadata: {
        title: 'The Silent Hour',
        credit: 'written by',
        authors: ['Jane Doe'],
        draftLabel: 'First Draft',
        draftColor: 'White',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: [
        {
          id: crypto.randomUUID(),
          type: 'sceneHeading',
          text: 'EXT. STREET - NIGHT',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
        {
          id: crypto.randomUUID(),
          type: 'shot',
          text: 'WIDE SHOT - CITY SKYLINE',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
        {
          id: crypto.randomUUID(),
          type: 'action',
          text: 'The pavement gleams under neon lights.',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
        {
          id: crypto.randomUUID(),
          type: 'character',
          text: 'DETECTIVE COLE',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
        {
          id: crypto.randomUUID(),
          type: 'dialogue',
          text: 'Look at the tire marks.',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
        {
          id: crypto.randomUUID(),
          type: 'transition',
          text: 'CUT TO:',
          marks: [],
          isOmitted: false,
          revisionMark: false,
        },
      ],
    };

    const serialized = serializeFountain(doc);
    expect(serialized).toContain('EXT. STREET - NIGHT');
    expect(serialized).toContain('WIDE SHOT - CITY SKYLINE');
    expect(serialized).toContain('The pavement gleams under neon lights.');
    expect(serialized).toContain('DETECTIVE COLE');
    expect(serialized).toContain('Look at the tire marks.');
    expect(serialized).toContain('> CUT TO:');
  });

  it('converts fountain text to tiptap screenplay html correctly including shots', () => {
    const text = `INT. WAREHOUSE - DAY\n\nWIDE SHOT\n\nA lone guard patrols the corridor.\n\nGUARD\nWho's there?\n\n> FADE OUT.`;
    const html = fountainToHtml(text);
    expect(html).toContain('<div class="script-scene-heading">INT. WAREHOUSE - DAY</div>');
    expect(html).toContain('<div class="script-shot">WIDE SHOT</div>');
    expect(html).toContain('<div class="script-action">A lone guard patrols the corridor.</div>');
    expect(html).toContain('<div class="script-character">GUARD</div>');
    expect(html).toContain('<div class="script-dialogue">Who&#039;s there?</div>');
    expect(html).toContain('<div class="script-transition">FADE OUT.</div>');
  });

  it('does not split dialogue starting with Super. or Insert into a scene heading', () => {
    const text = `INT. CAFE - DAY\n\nABHI\nSuper. Nenu kuda ostha ee saari.\n\nMEERA\nInsert your card here.`;
    const blocks = parseFountain(text);
    expect(blocks.filter((b) => b.type === 'sceneHeading')).toHaveLength(1);
    expect(blocks.map((b) => [b.type, b.text])).toEqual([
      ['sceneHeading', 'INT. CAFE - DAY'],
      ['character', 'ABHI'],
      ['dialogue', 'Super. Nenu kuda ostha ee saari.'],
      ['character', 'MEERA'],
      ['dialogue', 'Insert your card here.'],
    ]);
  });

  it('keeps SUPER: and INSERT lines inside the current scene instead of creating fake scene headings', () => {
    const text = `INT. APARTMENT - NIGHT\n\nSUPER: THE BIRDS\n\nINSERT - PHONE SCREEN: 3 missed calls.\n\nKarthik stares at the screen.`;
    const blocks = parseFountain(text);
    expect(blocks.filter((b) => b.type === 'sceneHeading')).toHaveLength(1);
    expect(blocks.some((b) => b.text.includes('SUPER: THE BIRDS'))).toBe(true);
    expect(blocks.some((b) => b.type === 'shot' && b.text.includes('INSERT - PHONE SCREEN'))).toBe(true);
  });

  it('serializes Fountain blocks with single blank lines (no triple newlines)', () => {
    const blocks = parseFountain(`INT. STUDIO - DAY\n\nA writer types.\n\nABHI\n(quietly)\nHello.\n\n> CUT TO:`);
    const serialized = serializeFountain({
      schemaVersion: 2,
      id: '00000000-0000-0000-0000-000000000000',
      projectId: '00000000-0000-0000-0000-000000000000',
      revisionNumber: 1,
      metadata: {
        title: 'Test',
        credit: 'written by',
        authors: [],
        draftLabel: 'First Draft',
        draftColor: 'white',
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: blocks,
    });
    expect(serialized).not.toContain('\n\n\n');
    expect(serialized).toBe(`INT. STUDIO - DAY\n\nA writer types.\n\nABHI\n(quietly)\nHello.\n\n> CUT TO:`);
  });

  it('extracts Fountain title-page frontmatter without putting it in script blocks', () => {
    const text = `Title: City of Stars\nCredit: written by\nAuthor: Gourav Siddoju\n\n> FADE IN:\n\nINT. STUDIO - DAY\n\nAction.`;
    const { metadata, blocks } = parseFountainWithMetadata(text);
    expect(metadata.title).toBe('City of Stars');
    expect(metadata.credit).toBe('written by');
    expect(metadata.authors).toEqual(['Gourav Siddoju']);
    expect(blocks[0].type).toBe('transition');
    expect(blocks[0].text).toBe('FADE IN:');
    expect(blocks[1].type).toBe('sceneHeading');
  });
});
