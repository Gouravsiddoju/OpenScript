import { describe, it, expect } from 'vitest';
import { parseFountain, serializeFountain, fountainToHtml, blocksToHtml } from '../packages/fountain/src';

describe('Fountain Parser, Serializer & HTML Renderer', () => {
  const sampleFountain = `
.INT. CYBERPUNK ALLEY - NIGHT

Heavy rain pours over neon signs flickering in damp mist.

KAI
(shivering)
The server should be behind this dumpster.

LUNA
Unless the syndicate already retrieved it.

> SMASH CUT TO:

EXT. ROOFTOP - CONTINUOUS

LUNA
Don't move!

KAI ^
Drop the weapon!
`.trim();

  it('parses standard screenplay blocks correctly from Fountain text', () => {
    const blocks = parseFountain(sampleFountain);

    expect(blocks.length).toBeGreaterThanOrEqual(8);

    const sluglines = blocks.filter((b) => b.type === 'sceneHeading');
    expect(sluglines.length).toBe(2);
    expect(sluglines[0].text).toBe('INT. CYBERPUNK ALLEY - NIGHT');
    expect(sluglines[1].text).toBe('EXT. ROOFTOP - CONTINUOUS');

    const characters = blocks.filter((b) => b.type === 'character');
    expect(characters.some((c) => c.text === 'KAI')).toBe(true);
    expect(characters.some((c) => c.text === 'LUNA')).toBe(true);

    const parentheticals = blocks.filter((b) => b.type === 'parenthetical');
    expect(parentheticals.length).toBe(1);
    expect(parentheticals[0].text).toBe('(shivering)');

    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues.some((d) => d.text.includes('The server should be behind'))).toBe(true);
    expect(dialogues.some((d) => d.text.includes('Unless the syndicate'))).toBe(true);

    const transitions = blocks.filter((b) => b.type === 'transition');
    expect(transitions.length).toBe(1);
    expect(transitions[0].text).toBe('SMASH CUT TO:');
  });

  it('handles forced Fountain syntax (. for scene heading, > for transition)', () => {
    const forcedText = `
.DARK CAVE - DAWN
Water drips into a pool.

> DISSOLVE TO:
`.trim();

    const blocks = parseFountain(forcedText);
    expect(blocks[0].type).toBe('sceneHeading');
    expect(blocks[0].text).toBe('DARK CAVE - DAWN');
    expect(blocks[2].type).toBe('transition');
    expect(blocks[2].text).toBe('DISSOLVE TO:');
  });

  it('serializes ScreenplayBlocks back into clean Fountain text', () => {
    const blocks = parseFountain(sampleFountain);
    const serialized = serializeFountain({
      version: 1,
      metadata: { title: 'Test Script', draftVersion: '1.0' },
      content: blocks,
    });

    expect(serialized).toContain('INT. CYBERPUNK ALLEY - NIGHT');
    expect(serialized).toContain('KAI');
    expect(serialized).toContain('(shivering)');
    expect(serialized).toContain('The server should be behind this dumpster.');
    expect(serialized).toContain('SMASH CUT TO:');
  });

  it('renders blocks to valid screenplay semantic HTML (blocksToHtml)', () => {
    const blocks = parseFountain(sampleFountain);
    const html = blocksToHtml(blocks);

    expect(html).toContain('class="script-scene-heading"');
    expect(html).toContain('class="script-action"');
    expect(html).toContain('class="script-character"');
    expect(html).toContain('class="script-dialogue"');
    expect(html).toContain('class="script-parenthetical"');
    expect(html).toContain('class="script-transition"');
  });

  it('converts fountain directly to HTML via fountainToHtml', () => {
    const html = fountainToHtml('INT. OFFICE - DAY\n\nJohn sits at his desk.');
    expect(html).toContain('INT. OFFICE - DAY');
    expect(html).toContain('John sits at his desk.');
    expect(html).toContain('script-scene-heading');
    expect(html).toContain('script-action');
  });
});
