import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { shouldDismissOnTarget } from '../useDismissibleMenu';

describe('Issue #52: Header menu outside-click dismissal and stacking context', () => {
  it('returns true for targets outside container refs and false for targets inside', () => {
    const insideNode = {} as Node;
    const outsideNode = {} as Node;
    const triggerNode = {} as Node;

    const menuContainer = {
      contains: (node: Node | null) => node === insideNode,
    };
    const triggerContainer = {
      contains: (node: Node | null) => node === triggerNode,
    };

    expect(shouldDismissOnTarget(insideNode, [menuContainer, triggerContainer])).toBe(false);
    expect(shouldDismissOnTarget(triggerNode, [menuContainer, triggerContainer])).toBe(false);
    expect(shouldDismissOnTarget(outsideNode, [menuContainer, triggerContainer])).toBe(true);
    expect(shouldDismissOnTarget(null, [menuContainer])).toBe(false);
  });

  it('wires useDismissibleMenu and overflow-visible / elevated z-index on header menus in App.tsx', () => {
    const appSource = fs.readFileSync(
      path.resolve(__dirname, '../../App.tsx'),
      'utf-8'
    );

    expect(appSource).toContain('useDismissibleMenu');
    expect(appSource).toContain('revisionMenuRef');
    expect(appSource).toContain('mobileMenuRef');
    expect(appSource).toContain('overflow-visible');
    expect(appSource).toContain('z-[60]');
    expect(appSource).toContain("isRevisionMenuOpen || isMobileMenuOpen ? 'z-50' : 'z-40'");
  });
});
