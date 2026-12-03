import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Issue #62: Streamlined header export controls', () => {
  const appSource = fs.readFileSync(
    path.resolve(__dirname, '../../App.tsx'),
    'utf-8'
  );

  const headerClusterMatch = appSource.match(
    /data-tour="header-actions"[\s\S]*?<\/div>/
  );
  const headerCluster = headerClusterMatch?.[0] ?? '';

  it('removes the Import button from the editor header action bar', () => {
    expect(headerCluster).not.toBe('');
    expect(headerCluster).not.toContain('setIsImportModalOpen(true)');
    expect(headerCluster).not.toContain('>Import<');
  });

  it('consolidates PDF and Export into a single Export button opening the Export modal', () => {
    expect(headerCluster).toContain('data-testid="header-export-button"');
    expect(headerCluster).toContain('setIsExportModalOpen(true)');
    expect(headerCluster).toContain('<span>Export</span>');
    expect(headerCluster).not.toContain('<span>PDF</span>');
    expect(appSource).not.toContain('Download formatted Screenplay PDF');
  });
});
