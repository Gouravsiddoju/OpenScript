import '../apps/web/src/utils/pdfPolyfill';
import { describe, it, expect } from 'vitest';
import {
  importScreenplayFile,
  rtfToText,
  isScrivenerTemplateBoilerplate,
} from '../apps/web/src/utils/importer';

function createMockFile(content: string, name: string, type: string = 'text/plain'): File {
  return new File([content], name, { type });
}

describe('Universal Screenplay Importer (Multi-Format Support)', () => {
  describe('Fountain & Plain Text Import', () => {
    it('imports Fountain scripts into structured HTML and text', async () => {
      const fountainContent = `
Title: THE MATRIX REBOOTED
Author: Lana Wachowski

INT. CONSTRUCT - WHITE VOID

NEO
I know kung fu.

MORPHEUS
Show me.
`.trim();

      const file = createMockFile(fountainContent, 'matrix.fountain');
      const result = await importScreenplayFile(file);

      expect(result.sourceApp).toBe('Fountain / Highland');
      expect(result.title).toBe('THE MATRIX REBOOTED');
      expect(result.author).toBe('Lana Wachowski');
      expect(result.scriptHtml).toContain('script-scene-heading');
      expect(result.scriptHtml).toContain('INT. CONSTRUCT - WHITE VOID');
      expect(result.scriptHtml).toContain('script-character');
      expect(result.scriptHtml).toContain('NEO');
      expect(result.scriptHtml).toContain('script-dialogue');
      expect(result.scriptHtml).toContain('I know kung fu.');
      expect(result.sceneCount).toBe(1);
    });

    it('imports plain text files with automatic slugline identification', async () => {
      const textContent = `
EXT. ROOFTOP - NIGHT

Batman watches over Gotham City.

GORDON (O.S.)
He's not here tonight.
`.trim();

      const file = createMockFile(textContent, 'gotham.txt');
      const result = await importScreenplayFile(file);

      expect(result.sourceApp).toBe('Plain Screenplay Text');
      expect(result.scriptHtml).toContain('EXT. ROOFTOP - NIGHT');
      expect(result.scriptHtml).toContain('script-character');
      expect(result.scriptHtml).toContain('GORDON');
    });
  });

  describe('Final Draft (.fdx) Import', () => {
    it('imports Final Draft XML documents preserving metadata and structure', async () => {
      const fdxXml = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="1">
  <Content>
    <Paragraph Type="Scene Heading">
      <Text>INT. COMMAND CENTER - DAY</Text>
    </Paragraph>
    <Paragraph Type="Action">
      <Text>Monitors flash with incoming missile warnings.</Text>
    </Paragraph>
    <Paragraph Type="Character">
      <Text>CAPTAIN STERLING</Text>
    </Paragraph>
    <Paragraph Type="Dialogue">
      <Text>Shields at maximum!</Text>
    </Paragraph>
  </Content>
  <TitlePage>
    <Content>
      <Paragraph Type="Title">
        <Text>STAR VOYAGER</Text>
      </Paragraph>
      <Paragraph Type="Author">
        <Text>Gene Roddenberry</Text>
      </Paragraph>
    </Content>
  </TitlePage>
</FinalDraft>`;

      const file = createMockFile(fdxXml, 'star_voyager.fdx', 'application/xml');
      const result = await importScreenplayFile(file);

      expect(result.sourceApp).toBe('Final Draft');
      expect(result.title).toBe('STAR VOYAGER');
      expect(result.author).toBe('Gene Roddenberry');
      expect(result.scriptHtml).toContain('INT. COMMAND CENTER - DAY');
      expect(result.scriptHtml).toContain('CAPTAIN STERLING');
      expect(result.scriptHtml).toContain('Shields at maximum!');
    });
  });

  describe('OpenScript Native JSON Backup Import', () => {
    it('imports native JSON backups with exact fidelity', async () => {
      const nativeJson = JSON.stringify({
        metadata: { title: 'NATIVE PROJECT', authors: ['Lead Writer'] },
        content: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            type: 'sceneHeading',
            text: 'INT. CABIN - NIGHT',
          },
          {
            id: '22222222-2222-4222-8222-222222222222',
            type: 'action',
            text: 'Rain falls gently outside the window.',
          },
        ],
      });

      const file = createMockFile(nativeJson, 'backup.json', 'application/json');
      const result = await importScreenplayFile(file);

      expect(result.sourceApp).toBe('OpenScript JSON');
      expect(result.title).toBe('NATIVE PROJECT');
      expect(result.author).toBe('Lead Writer');
      expect(result.scriptHtml).toContain('INT. CABIN - NIGHT');
    });
  });

  describe('Rich Text Format (RTF) Parser', () => {
    it('strips RTF control codes and recovers clean text', () => {
      const rtf = '{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Courier;}}\\f0\\fs24 INT. ROOM - DAY\\par A quiet study.\\par}';
      const clean = rtfToText(rtf);

      expect(clean).toContain('INT. ROOM - DAY');
      expect(clean).toContain('A quiet study.');
      expect(clean).not.toContain('\\rtf1');
      expect(clean).not.toContain('\\par');
    });
  });

  describe('Scrivener Boilerplate Detection', () => {
    it('detects and filters out Scrivener default boilerplate cards', () => {
      expect(isScrivenerTemplateBoilerplate('Template sheets have been provided for your story.')).toBe(true);
      expect(isScrivenerTemplateBoilerplate('Scrivener uses the "Courier Prime" font by default.')).toBe(true);
      expect(isScrivenerTemplateBoilerplate('INT. BANK - DAY\nRobbers enter.')).toBe(false);
    });
  });
});
