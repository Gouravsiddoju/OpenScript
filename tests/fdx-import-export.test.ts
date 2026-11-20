import { describe, it, expect } from 'vitest';
import { parseFdx, serializeFdx } from '../packages/fdx/src';
import { createScreenplayBlock } from '../packages/screenplay-schema/src';

describe('Final Draft (.fdx) Integration & XML Conversion', () => {
  const fdxXml = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="3">
  <Content>
    <Paragraph Type="Scene Heading">
      <SceneProperties Number="12" />
      <Text Style="Bold">INT. BANK VAULT - NIGHT</Text>
    </Paragraph>
    <Paragraph Type="Action">
      <Text>Laser grids crisscross the polished marble floor.</Text>
    </Paragraph>
    <Paragraph Type="Character">
      <Text>KATHERINE</Text>
    </Paragraph>
    <Paragraph Type="Parenthetical">
      <Text>(whispering through comms)</Text>
    </Paragraph>
    <Paragraph Type="Dialogue">
      <Text Style="Italic">The security cameras loop in thirty seconds.</Text>
    </Paragraph>
    <Paragraph Type="Transition">
      <Text>SMASH CUT TO:</Text>
    </Paragraph>
  </Content>
  <TitlePage>
    <Content>
      <Paragraph Type="Title">
        <Text>THE CIPHER HEIST</Text>
      </Paragraph>
      <Paragraph Type="Author">
        <Text>Elena Rostova</Text>
      </Paragraph>
    </Content>
  </TitlePage>
</FinalDraft>`;

  it('parses FDX paragraphs into correct block types with scene numbers', () => {
    const { blocks, metadata } = parseFdx(fdxXml);

    expect(metadata.title).toBe('THE CIPHER HEIST');
    expect(metadata.authors).toEqual(['Elena Rostova']);

    expect(blocks.length).toBe(6);
    expect(blocks[0].type).toBe('sceneHeading');
    expect(blocks[0].text).toBe('INT. BANK VAULT - NIGHT');
    expect(blocks[0].sceneNumber).toBe('12');

    expect(blocks[1].type).toBe('action');
    expect(blocks[2].type).toBe('character');
    expect(blocks[2].text).toBe('KATHERINE');

    expect(blocks[3].type).toBe('parenthetical');
    expect(blocks[3].text).toBe('(whispering through comms)');

    expect(blocks[4].type).toBe('dialogue');
    expect(blocks[4].text).toContain('The security cameras loop');

    expect(blocks[5].type).toBe('transition');
    expect(blocks[5].text).toBe('SMASH CUT TO:');
  });

  it('extracts inline styling marks (Bold, Italic) from FDX text nodes', () => {
    const { blocks } = parseFdx(fdxXml);

    // Scene Heading has Style="Bold"
    expect(blocks[0].marks).toBeDefined();
    expect(blocks[0].marks?.some((m) => m.type === 'bold')).toBe(true);

    // Dialogue has Style="Italic"
    expect(blocks[4].marks).toBeDefined();
    expect(blocks[4].marks?.some((m) => m.type === 'italic')).toBe(true);
  });

  it('serializes CanonicalScreenplayDocument into valid FDX XML document', () => {
    const blocks = [
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'sceneHeading',
        text: 'EXT. DESERT HIGHWAY - DUSK',
        sceneNumber: '3',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'action',
        text: 'Dust swirls as a vintage sedan accelerates.',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'character',
        text: 'SAMMY',
      }),
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'dialogue',
        text: 'Hit the gas!',
      }),
    ];

    const xml = serializeFdx({
      version: 1,
      metadata: {
        title: 'DESERT RUN',
        authors: ['Marcus Kane'],
        draftVersion: '1.0',
      },
      content: blocks,
    });

    expect(xml).toContain('<FinalDraft DocumentType="Script"');
    expect(xml).toContain('<Paragraph Type="Scene Heading"');
    expect(xml).toContain('EXT. DESERT HIGHWAY - DUSK');
    expect(xml).toContain('Number="3"');
    expect(xml).toContain('<Paragraph Type="Action"');
    expect(xml).toContain('<Paragraph Type="Character"');
    expect(xml).toContain('SAMMY');
    expect(xml).toContain('<Paragraph Type="Dialogue"');
    expect(xml).toContain('Hit the gas!');
    expect(xml).toContain('<Paragraph Type="Title">');
    expect(xml).toContain('DESERT RUN');
  });

  it('tolerates missing or malformed title pages gracefully', () => {
    const minimalFdx = `<?xml version="1.0" ?>
<FinalDraft DocumentType="Script">
  <Content>
    <Paragraph Type="Action">
      <Text>Solo action line.</Text>
    </Paragraph>
  </Content>
</FinalDraft>`;

    const { blocks, metadata } = parseFdx(minimalFdx);
    expect(blocks.length).toBe(1);
    expect(blocks[0].text).toBe('Solo action line.');
    expect(metadata.title).toBeUndefined();
  });
});
