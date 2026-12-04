// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createScreenplayBlock } from '@openscript/screenplay-schema';
import { ExportModal } from '../ExportModal';
import type { ExportModalProps } from '../ExportModal';

import {
  exportOpenScriptProject,
  exportFinalDraftFdx,
  exportFountainFile,
  exportHtmlFile,
  exportScreenplayPdf,
} from '../../utils/exporter';

vi.mock('../../utils/exporter', () => ({
  exportOpenScriptProject: vi.fn(),
  exportFinalDraftFdx: vi.fn(),
  exportFountainFile: vi.fn(),
  exportHtmlFile: vi.fn(),
  exportScreenplayPdf: vi.fn(),
  exportStoryBibleTextFile: vi.fn(),
  exportStoryBiblePdf: vi.fn(),
}));

describe('Issue #133: ExportModal regression coverage', () => {
  let container: HTMLDivElement;
  let root: Root;

  const props: ExportModalProps = {
    isOpen: false,
    onClose: vi.fn(),
    blocks: [
      createScreenplayBlock({
        id: '550e8400-e29b-41d4-a716-446655440000',
        type: 'sceneHeading',
        text: 'INT. LAB - DAY',
      }),
    ],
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
    projectId: 'test-project-133',
    revisionNumber: 2,
    onTriggerPdfPrint: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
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
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  async function renderModal(isOpen = true) {
    await act(async () => {
      root.render(<ExportModal {...props} isOpen={isOpen} />);
    });
  }

  function getButton(label: string): HTMLButtonElement {
    const button = Array.from(
      container.querySelectorAll('button')
    ).find((element) => element.textContent?.trim() === label);

    if (!button) {
      throw new Error(`Button not found: ${label}`);
    }

    return button;
  }

  async function clickButton(label: string) {
    await act(async () => {
      getButton(label).click();
    });
  }

  it('opens, closes and reopens without changing hook order', async () => {
    await renderModal(false);
    expect(container.childElementCount).toBe(0);

    await renderModal(true);
    expect(container.childElementCount).toBeGreaterThan(0);

    await renderModal(false);
    expect(container.childElementCount).toBe(0);

    await renderModal(true);
    expect(container.childElementCount).toBeGreaterThan(0);
  });

  it('dispatches PDF export and closes the modal', async () => {
    await renderModal();
    await clickButton('Download PDF');

    expect(exportScreenplayPdf).toHaveBeenCalledTimes(1);
    expect(exportScreenplayPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        blocks: props.blocks,
        metadata: props.metadata,
        includePitchSheet: false,
      })
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['openscript', 'json'] as const)(
    'dispatches the %s project archive export',
    async (extension) => {
      await renderModal();
      await clickButton(`.${extension}`);

      expect(exportOpenScriptProject).toHaveBeenCalledTimes(1);
      expect(exportOpenScriptProject).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: props.blocks,
          metadata: props.metadata,
          revisionNumber: 2,
          sceneTakes: [],
          notes: [],
        }),
        extension
      );
    }
  );

  it('dispatches Final Draft FDX export', async () => {
    await renderModal();
    await clickButton('Export .fdx');

    expect(exportFinalDraftFdx).toHaveBeenCalledTimes(1);
    expect(exportFinalDraftFdx).toHaveBeenCalledWith({
      blocks: props.blocks,
      metadata: props.metadata,
    });
  });

  it('dispatches Fountain export', async () => {
    await renderModal();
    await clickButton('Export .fountain');

    expect(exportFountainFile).toHaveBeenCalledTimes(1);
    expect(exportFountainFile).toHaveBeenCalledWith({
      blocks: props.blocks,
      metadata: props.metadata,
    });
  });

  it('dispatches HTML export', async () => {
    await renderModal();
    await clickButton('Export .html');

    expect(exportHtmlFile).toHaveBeenCalledTimes(1);
    expect(exportHtmlFile).toHaveBeenCalledWith({
      blocks: props.blocks,
      metadata: props.metadata,
    });
  });

  it('sends a cloud backup and prevents duplicate submissions while saving', async () => {
    vi.useFakeTimers();

    let resolveRequest!: (response: Response) => void;

    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue('test-token'),
    });

    await renderModal();
    await clickButton('Sync S3 / R2');

    expect(getButton('Saving...').disabled).toBe(true);
    await clickButton('Saving...');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/storage/backup',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
      })
    );

    const request = fetchMock.mock.calls[0][1];
    const payload = JSON.parse(String(request?.body));

    expect(payload.projectId).toBe('test-project-133');
    expect(payload.filename).toBe(
      'Regression_Test_Screenplay_v2.openscript'
    );
    expect(payload.contentType).toBe('application/json');

    expect(JSON.parse(payload.content)).toEqual(
      expect.objectContaining({
        schemaVersion: 2,
        content: props.blocks,
        metadata: props.metadata,
        revisionNumber: 2,
      })
    );

    await act(async () => {
      resolveRequest({
        ok: true,
        json: async () => ({
          backup: { provider: 'r2' },
        }),
      } as Response);
    });

    expect(container.textContent).toContain(
      'Saved to R2 Storage!'
    );
    expect(getButton('Sync S3 / R2').disabled).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(4000);
    });

    expect(container.textContent).not.toContain(
      'Saved to R2 Storage!'
    );
  });

  it('restores the save button after an HTTP failure', async () => {
    vi.useFakeTimers();

    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue(null),
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    vi.stubGlobal('fetch', fetchMock);

    await renderModal();
    await clickButton('Sync S3 / R2');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'Saved to local storage fallback'
    );
    expect(getButton('Sync S3 / R2').disabled).toBe(false);
  });

  it('restores the save button after a network failure', async () => {
    vi.useFakeTimers();

    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue(null),
    });

    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(
      new Error('Network unavailable')
    );

    vi.stubGlobal('fetch', fetchMock);

    await renderModal();
    await clickButton('Sync S3 / R2');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'Saved to local persistent storage'
    );
    expect(getButton('Sync S3 / R2').disabled).toBe(false);
  });
});
