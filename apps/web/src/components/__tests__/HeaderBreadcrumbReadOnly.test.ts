import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Issue #61: Top breadcrumb project title is read-only', () => {
  const appSource = fs.readFileSync(
    path.resolve(__dirname, '../../App.tsx'),
    'utf-8'
  );

  it('renders the top breadcrumb project title as a non-interactive span without triggering title modal', () => {
    expect(appSource).toContain('data-testid="header-breadcrumb-title"');
    expect(appSource).not.toContain('title="Click to edit Title Page"');
  });

  it('keeps Title Page editing accessible from the sidebar PROJECT METADATA card', () => {
    expect(appSource).toContain('title="Click to configure screenplay title page & author metadata"');
    expect(appSource).toContain('PROJECT METADATA');
  });
});
