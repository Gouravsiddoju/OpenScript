import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PR #218 Review: Takes (SceneRevisionsDrawer) trigger in StudioShell', () => {
  const studioShellSource = fs.readFileSync(
    path.resolve(__dirname, '../StudioShell.tsx'),
    'utf-8'
  );
  const appSource = fs.readFileSync(
    path.resolve(__dirname, '../../App.tsx'),
    'utf-8'
  );

  it('exposes onOpenRevisionsDrawer button in desktop header and mobile tools sheet', () => {
    expect(studioShellSource).toContain('onOpenRevisionsDrawer?: () => void;');
    expect(studioShellSource).toContain('data-testid="header-takes-button"');
    expect(studioShellSource).toContain('data-testid="mobile-takes-button"');
    expect(studioShellSource).toContain('onClick={onOpenRevisionsDrawer}');
  });

  it('wires the owner review panel to StudioHeader and preserves the legacy drawer', () => {
    expect(appSource).toContain('const handleOpenRevisionsDrawer =');
    expect(appSource).toContain('findSceneIdAtPos(');
    expect(appSource).toContain('listScenesFromDoc(');
    expect(appSource).toContain('setIsSceneRevisionsDrawerOpen(true)');
    expect(appSource).toContain('onOpenRevisionsDrawer={() => setIsWorkingCopyReviewOpen(true)}');
    expect(studioShellSource).toContain("onOpenRevisionsDrawer && currentUserRole === 'owner'");
  });
});
