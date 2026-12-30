import { describe, expect, it } from 'vitest';
import { generateScreenplayPdfDoc } from '../exporter';
import { createScreenplayBlock } from '@openscript/screenplay-schema';

describe('Free-tier PDF footer watermark', () => {
  const sampleBlocks = [
    createScreenplayBlock({ id: '11111111-1111-4111-8111-111111111111', type: 'sceneHeading', text: 'INT. CAFE - DAY' }),
    createScreenplayBlock({ id: '22222222-2222-4222-8222-222222222222', type: 'action', text: 'Steam rises from a ceramic cup.' }),
  ];

  it('draws the Free-tier footer stream on PDF pages when footerWatermarkText is provided', () => {
    const doc = generateScreenplayPdfDoc({
      blocks: sampleBlocks,
      metadata: { title: 'Test Script' },
      footerWatermarkText: 'Written in OpenScript',
    });
    const pdfStr = doc.output();
    expect(pdfStr).toContain('8.5 Tf');
    expect(pdfStr).toContain('0.588 0.588 0.608 rg');
  });

  it('omits the Free-tier footer stream when footerWatermarkText is undefined', () => {
    const doc = generateScreenplayPdfDoc({
      blocks: sampleBlocks,
      metadata: { title: 'Pro Script' },
    });
    const pdfStr = doc.output();
    expect(pdfStr).not.toContain('8.5 Tf');
    expect(pdfStr).not.toContain('0.588 0.588 0.608 rg');
  });
});
