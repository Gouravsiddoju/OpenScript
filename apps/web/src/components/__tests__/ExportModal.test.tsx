// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ExportModal } from '../ExportModal';
import type { ExportModalProps } from '../ExportModal';

vi.mock('../../utils/exporter', () => ({
  exportOpenScriptProject: vi.fn(),
  exportFinalDraftFdx: vi.fn(),
  exportFountainFile: vi.fn(),
  exportHtmlFile: vi.fn(),
  exportScreenplayPdf: vi.fn(),
  exportStoryBibleTextFile: vi.fn(),
  exportStoryBiblePdf: vi.fn(),
}));

describe('Issue #133: ExportModal hook order', () => {
  let container: HTMLDivElement;
  let root: Root;

  const props: ExportModalProps = {
    isOpen: false,
    onClose: vi.fn(),
    blocks: [],
    metadata: {
      title: 'Regression Test Screenplay',
      credit: 'Written by',
      author: 'Test Writer',
      basedOn: '',
      contact: '',
      draftLabel: 'First Draft',
      draftDate: '',
      showTitlePage: true,
    },
    onTriggerPdfPrint: vi.fn(),
  };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    try {
      await act(async () => {
        root.unmount();
      });
    } finally {
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it('opens, closes and reopens without changing hook order', async () => {
    await act(async () => {
      root.render(<ExportModal {...props} isOpen={false} />);
    });

    expect(container.childElementCount).toBe(0);

    await act(async () => {
      root.render(<ExportModal {...props} isOpen={true} />);
    });

    expect(container.childElementCount).toBeGreaterThan(0);
    expect(container.textContent).toMatch(/export/i);

    await act(async () => {
      root.render(<ExportModal {...props} isOpen={false} />);
    });

    expect(container.childElementCount).toBe(0);

    await act(async () => {
      root.render(<ExportModal {...props} isOpen={true} />);
    });

    expect(container.childElementCount).toBeGreaterThan(0);
  });
});
