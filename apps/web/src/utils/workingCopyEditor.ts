import { ScreenplayBlock, createScreenplayBlock } from '@openscript/screenplay-schema';
import { blocksToHtml, escapeHtml } from '@openscript/fountain';

function markedText(block: ScreenplayBlock): string {
  const marks = block.marks || [];
  const points = [...new Set([0, block.text.length, ...marks.flatMap((m) => [Math.max(0, Math.min(block.text.length, m.from)), Math.max(0, Math.min(block.text.length, m.to))])])].sort((a, b) => a - b);
  const tags = { bold: 'strong', italic: 'em', underline: 'u', strikethrough: 's' };
  return points.slice(0, -1).map((from, i) => {
    const to = points[i + 1];
    let text = escapeHtml(block.text.slice(from, to));
    for (const mark of marks.filter((m) => m.from <= from && m.to >= to)) text = `<${tags[mark.type]}>${text}</${tags[mark.type]}>`;
    return text;
  }).join('');
}

export function workingCopyHtml(blocks: ScreenplayBlock[]): string {
  return blocks.map((block) => {
    let html = blocksToHtml([{ ...block, text: '' }]);
    if (block.type === 'dualDialogue' && block.dualDialogue) {
      const d = block.dualDialogue;
      return `<div class="script-dual-dialogue">${[['character', d.leftCharacter], ['dialogue', d.leftDialogue], ['character', d.rightCharacter], ['dialogue', d.rightDialogue]].map(([type, text]) => `<div class="script-${type}">${escapeHtml(text)}</div>`).join('')}</div>`;
    }
    html = html.replace('</div>', `${markedText(block)}</div>`);
    if (block.revisionMark) html = html.replace('<div ', '<div data-revision-mark="true" ');
    if (block.revisionColor) html = html.replace('<div ', `<div data-revision-color="${escapeHtml(block.revisionColor)}" `);
    if (block.type !== 'sceneHeading' || !block.sceneId) return html;
    const id = /^[a-f\d-]{36}$/i.test(block.sceneId) ? block.sceneId : '';
    const number = (block.sceneNumber || '').replace(/[&"<>]/g, '');
    return html.replace('<div ', `<div data-scene-id="${id}"${number ? ` data-scene-number="${number}"` : ''} `);
  }).join('');
}

export function editorJsonToWorkingBlocks(json: any, previous: ScreenplayBlock[]): ScreenplayBlock[] {
  const nodes = Array.isArray(json?.content) ? json.content : [];
  const used = new Set<string>();
  return nodes.map((node: any, index: number) => {
    const type = ['sceneHeading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot', 'dualDialogue'].includes(node.type) ? node.type : 'action';
    const textOf = (n: any): string => n.text || (n.content || []).map(textOf).join('');
    const text = textOf(node);
    const sceneId = type === 'sceneHeading' ? node.attrs?.sceneId || crypto.randomUUID() : undefined;
    const old = sceneId ? previous.find((b) => b.type === 'sceneHeading' && b.sceneId === sceneId)
      : type === 'dualDialogue' && previous[index]?.type === 'dualDialogue' ? previous[index]
      : previous.find((b, i) => i >= index && !used.has(b.id) && b.type === type && b.text === text)
        || (previous[index]?.text === text && ['general', 'note'].includes(previous[index].type) ? previous[index] : undefined);
    if (old) used.add(old.id);
    const marks: ScreenplayBlock['marks'] = [];
    let offset = 0;
    for (const child of node.content || []) {
      const length = textOf(child).length;
      for (const mark of child.marks || []) {
        const name = mark.type === 'strike' ? 'strikethrough' : mark.type;
        if (['bold', 'italic', 'underline', 'strikethrough'].includes(name)) marks.push({ type: name, from: offset, to: offset + length });
      }
      offset += length;
    }
    const children = node.content || [];
    const dualDialogue = type === 'dualDialogue' && children.length >= 4 ? {
      leftCharacter: textOf(children[0]), leftDialogue: textOf(children[1]), rightCharacter: textOf(children[2]), rightDialogue: textOf(children[3]),
    } : undefined;
    const preservedType = old && ['general', 'note'].includes(old.type) ? old.type : type;
    return createScreenplayBlock({ ...old, id: old?.id || crypto.randomUUID(), type: preservedType, text: type === 'dualDialogue' ? old?.text || '' : text, marks,
      ...(dualDialogue ? { dualDialogue } : {}),
      ...(sceneId ? { sceneId, sceneNumber: node.attrs?.sceneNumber || old?.sceneNumber } : {}),
      ...(node.attrs?.revisionMark ? { revisionMark: true, revisionColor: node.attrs?.revisionColor } : {}),
    });
  });
}

export function workingBlocksKey(blocks: ScreenplayBlock[]): string {
  return JSON.stringify(blocks.map(({ id: _id, ...block }) => block));
}
