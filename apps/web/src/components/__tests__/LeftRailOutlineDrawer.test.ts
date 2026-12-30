import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Constant LeftIconRail + Story Outline drawer toggle', () => {
  const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.tsx'), 'utf-8');
  const shellSrc = fs.readFileSync(path.resolve(__dirname, '../StudioShell.tsx'), 'utf-8');

  it('keeps #left-icon-rail constant at z-30 while #left-drawer opens beside it at z-20', () => {
    expect(shellSrc).toContain('id="left-icon-rail"');
    expect(shellSrc).toContain('w-12 shrink-0');
    expect(shellSrc).toContain('z-30 relative');
    expect(shellSrc).toContain('id="toggle-left-sidebar"');
    expect(shellSrc).toContain('onClick={onToggleOutline}');

    expect(appSrc).toContain('id="left-drawer"');
    expect(appSrc).toContain('md:left-12 z-20');
    expect(appSrc).toContain('-translate-x-full sm:-translate-x-2 opacity-0 pointer-events-none invisible');
    expect(appSrc).not.toContain('md:left-12 z-30');
  });

  it('toggles only sidebarOpen from LeftIconRail onToggleOutline without hiding the rail', () => {
    expect(appSrc).toContain('onToggleOutline={() => setSidebarOpen((p) => !p)}');
    expect(appSrc).toContain('const effectiveSidebarOpen = sidebarOpen && !focusMode;');
  });
});
