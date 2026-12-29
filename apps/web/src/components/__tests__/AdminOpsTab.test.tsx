import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_SYSTEM_SETTINGS } from '@openscript/screenplay-schema';
import { AdminOpsTab, WORKSPACE_KILL_SWITCHES } from '../admin/AdminOpsTab';

describe('AdminOpsTab - Workspace & Collab Kill Switches (#226 / S1-A2)', () => {
  it('renders all 7 workspace and collab kill switches with default states', () => {
    const markup = renderToStaticMarkup(
      <AdminOpsTab
        authToken="test-token"
        actorRole="admin"
        initialSettings={DEFAULT_SYSTEM_SETTINGS}
      />
    );

    expect(markup).toContain('Workspace &amp; Collab Kill Switches');
    for (const sw of WORKSPACE_KILL_SWITCHES) {
      expect(markup).toContain(`data-testid="kill-switch-${sw.key}"`);
    }

    expect(markup).toContain('Beat Board');
    expect(markup).toContain('Production Reports');
    expect(markup).toContain('Fountain Source View');
    expect(markup).toContain('Cloud Backups Modal');
    expect(markup).toContain('Production Revisions &amp; * Marks');
    expect(markup).toContain('Realtime Collaboration');

    // Verify default ENABLED vs DISABLED states
    const beatSwitch = markup.match(/data-testid="kill-switch-enable_beat_board"[^>]*>([^<]+)</);
    expect(beatSwitch?.[1]).toBe('ENABLED');

    const reportsSwitch = markup.match(/data-testid="kill-switch-enable_production_reports"[^>]*>([^<]+)</);
    expect(reportsSwitch?.[1]).toBe('DISABLED');

    const collabSwitch = markup.match(/data-testid="kill-switch-enable_realtime_collab"[^>]*>([^<]+)</);
    expect(collabSwitch?.[1]).toBe('ENABLED');
  });

  it('disables kill-switch buttons for read-only support role', () => {
    const markup = renderToStaticMarkup(
      <AdminOpsTab
        authToken="test-token"
        actorRole="support"
        initialSettings={DEFAULT_SYSTEM_SETTINGS}
      />
    );

    const reportsBtn = markup.match(/<button[^>]*data-testid="kill-switch-enable_production_reports"[^>]*>/);
    expect(reportsBtn?.[0]).toContain('disabled=""');
  });

  it('renders freemium limit and PDF watermark controls with defaults (#230 / S2-A1)', () => {
    const markup = renderToStaticMarkup(
      <AdminOpsTab
        authToken="test-token"
        actorRole="admin"
        initialSettings={DEFAULT_SYSTEM_SETTINGS}
      />
    );

    expect(markup).toContain('data-testid="freemium-settings-card"');
    expect(markup).toContain('Free Project Limit');
    expect(markup).toContain('Watermark Free PDF Exports');
    expect(markup).toContain('data-testid="setting-free_project_limit-input"');
    expect(markup).toContain('value="3"');
    expect(markup).toContain('data-testid="setting-free_project_limit-save"');

    const wmSwitch = markup.match(/data-testid="kill-switch-watermark_free_pdf"[^>]*>([^<]+)</);
    expect(wmSwitch?.[1]).toBe('ENABLED');
  });

  it('disables freemium controls for read-only support role (#230 / S2-A1)', () => {
    const markup = renderToStaticMarkup(
      <AdminOpsTab
        authToken="test-token"
        actorRole="support"
        initialSettings={DEFAULT_SYSTEM_SETTINGS}
      />
    );

    const limitInput = markup.match(/<input[^>]*data-testid="setting-free_project_limit-input"[^>]*>/);
    expect(limitInput?.[0]).toContain('disabled=""');

    const saveBtn = markup.match(/<button[^>]*data-testid="setting-free_project_limit-save"[^>]*>/);
    expect(saveBtn?.[0]).toContain('disabled=""');

    const wmBtn = markup.match(/<button[^>]*data-testid="kill-switch-watermark_free_pdf"[^>]*>/);
    expect(wmBtn?.[0]).toContain('disabled=""');
  });
});
