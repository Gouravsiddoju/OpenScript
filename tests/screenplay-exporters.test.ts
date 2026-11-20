import { describe, it, expect } from 'vitest';
import {
  htmlToBlocks,
  blocksToFountainText,
  generateScreenplayPdfDoc,
} from '../apps/web/src/utils/exporter';
import { createScreenplayBlock, ScreenplayBlock } from '../packages/screenplay-schema/src';
import { serializeFdx } from '../packages/fdx/src';

describe('Screenplay Exporters (PDF, Fountain, FDX, JSON)', () => {
  const sampleBlocks: ScreenplayBlock[] = [
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'sceneHeading',
      text: 'INT. MISSION CONTROL - NIGHT',
      sceneNumber: '4',
    }),
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'action',
      text: 'Flight directors monitor biometric gauges in silence.',
    }),
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'character',
      text: 'DIRECTOR HAYES',
    }),
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'parenthetical',
      text: '(calm)',
    }),
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'dialogue',
      text: 'Initiate ignition sequence.',
    }),
    createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'transition',
      text: 'FADE TO BLACK.',
    }),
  ];

  describe('HTML to Blocks Serialization', () => {
    it('parses formatted screenplay HTML into typed ScreenplayBlock elements', () => {
      const html = `
        <div class="script-scene-heading" data-scene-number="1">EXT. SPACE STATION - CONTINUOUS</div>
        <div class="script-action">Solar panels catch the distant sun.</div>
        <div class="script-character">ASTRONAUT CHEN</div>
        <div class="script-dialogue">Telemetry verified.</div>
      `;

      const blocks = htmlToBlocks(html);
      expect(blocks.length).toBe(4);
      expect(blocks[0].type).toBe('sceneHeading');
      expect(blocks[0].text).toBe('EXT. SPACE STATION - CONTINUOUS');
      expect(blocks[0].sceneNumber).toBe('1');
      expect(blocks[1].type).toBe('action');
      expect(blocks[2].type).toBe('character');
      expect(blocks[2].text).toBe('ASTRONAUT CHEN');
      expect(blocks[3].type).toBe('dialogue');
      expect(blocks[3].text).toBe('Telemetry verified.');
    });
  });

  describe('Fountain Export & Title Page Generation', () => {
    it('exports blocks to clean Fountain format with complete Title Page headers', () => {
      const fountain = blocksToFountainText(sampleBlocks, {
        title: 'ORBITAL DAWN',
        author: 'Sarah Jenkins',
        credit: 'screenplay by',
        draftLabel: 'Final Shooting Draft',
        contact: 'agent@hollywoodagency.com',
        copyright: '© 2026 Production Studios',
      });

      expect(fountain).toContain('Title: ORBITAL DAWN');
      expect(fountain).toContain('Author: Sarah Jenkins');
      expect(fountain).toContain('Credit: screenplay by');
      expect(fountain).toContain('Draft date:');
      expect(fountain).toContain('Contact: agent@hollywoodagency.com');
      expect(fountain).toContain('INT. MISSION CONTROL - NIGHT');
      expect(fountain).toContain('DIRECTOR HAYES');
      expect(fountain).toContain('(calm)');
      expect(fountain).toContain('Initiate ignition sequence.');
      expect(fountain).toContain('FADE TO BLACK.');
    });
  });

  describe('Final Draft FDX Export', () => {
    it('serializes blocks to valid Final Draft XML structure', () => {
      const xml = serializeFdx({
        version: 1,
        metadata: {
          title: 'ORBITAL DAWN',
          authors: ['Sarah Jenkins'],
          draftVersion: '1.0',
        },
        content: sampleBlocks,
      });

      expect(xml).toContain('<FinalDraft DocumentType="Script"');
      expect(xml).toContain('INT. MISSION CONTROL - NIGHT');
      expect(xml).toContain('<Paragraph Type="Character">');
      expect(xml).toContain('DIRECTOR HAYES');
      expect(xml).toContain('<Paragraph Type="Dialogue">');
      expect(xml).toContain('Initiate ignition sequence.');
    });
  });

  describe('PDF Generation & Watermarking', () => {
    it('creates standard US Letter jsPDF document with title page', () => {
      const pdfDoc = generateScreenplayPdfDoc({
        blocks: sampleBlocks,
        metadata: {
          title: 'ORBITAL DAWN',
          author: 'Sarah Jenkins',
          credit: 'written by',
          draftLabel: 'Production Draft',
          draftDate: '2026-11-20',
          contact: 'contact@studio.com',
          showTitlePage: true,
          showWatermark: false,
        },
      });

      expect(pdfDoc).toBeDefined();
      expect(pdfDoc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    });

    it('renders watermarked PDF when showWatermark is enabled', () => {
      const pdfDoc = generateScreenplayPdfDoc({
        blocks: sampleBlocks,
        metadata: {
          title: 'CONFIDENTIAL PROJECT',
          author: 'Producer',
          credit: 'by',
          draftLabel: 'Studio Copy',
          draftDate: '2026-11-20',
          contact: '',
          showTitlePage: true,
          showWatermark: true,
          watermarkText: 'CONFIDENTIAL - PROPERTY OF STUDIO',
        },
        showWatermark: true,
        watermarkText: 'CONFIDENTIAL - PROPERTY OF STUDIO',
      });

      expect(pdfDoc).toBeDefined();
      expect(pdfDoc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    });
  });
});
