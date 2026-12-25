import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('ScreenplayEditor instance lifecycle (Issue #114)', () => {
  const source = readFileSync(resolve(__dirname, '../ScreenplayEditor.tsx'), 'utf-8');

  it('keeps lock and role changes out of useEditor recreation dependencies', () => {
    expect(source).toContain('}, [ydoc, collabProvider]);');
    expect(source).not.toContain('}, [ydoc, collabProvider, isEditable]);');
  });

  it('updates editability in place when the lock or role changes', () => {
    expect(source).toContain('editor.setEditable(isEditable)');
    expect(source).toContain('}, [editor, isEditable]);');
  });
});
