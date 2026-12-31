import {
  ScreenplayBlock,
  createScreenplayBlock,
  isNonCharacterCue,
  isSceneHeadingCandidate,
  isShotCandidate,
  isGenuineParenthetical,
} from '@openscript/screenplay-schema';

function isStrictDialogueBreakerHeading(line: string): boolean {
  if (/^\.[A-Z0-9]/.test(line)) return true;
  if (/^(?:INT\.|EXT\.|INT\/EXT\.|I\/E\.|EST\.)/i.test(line)) return true;
  if (/^(?:INT|EXT|INT\/EXT|I\/E)\s+[A-Z0-9]/.test(line)) return true;
  return false;
}

export interface FountainTitleMetadata {
  title?: string;
  credit?: string;
  authors?: string[];
  draftLabel?: string;
  contact?: string;
  basedOn?: string;
  copyright?: string;
}

const TITLE_PAGE_KEY_REGEX =
  /^(Title|Credit|Authors?|Source|Draft\s+date|Contact|Copyright|Notes)\s*:\s*(.*)$/i;

export function parseFountainWithMetadata(fountainText: string): {
  metadata: FountainTitleMetadata;
  blocks: ScreenplayBlock[];
} {
  const lines = fountainText.split(/\r?\n/);
  const metadata: FountainTitleMetadata = {};
  let bodyStartIdx = 0;

  // Fountain title page is a contiguous block of Key: Value pairs at the very start of the file
  let idx = 0;
  while (idx < lines.length && !lines[idx].trim()) idx++;
  if (idx < lines.length && TITLE_PAGE_KEY_REGEX.test(lines[idx].trim())) {
    let lastKey = '';
    while (idx < lines.length) {
      const trimmed = lines[idx].trim();
      if (!trimmed) {
        idx++;
        bodyStartIdx = idx;
        break;
      }
      const match = trimmed.match(TITLE_PAGE_KEY_REGEX);
      if (match) {
        const key = match[1].toLowerCase().replace(/\s+/g, ' ');
        const val = match[2].trim();
        lastKey = key;
        if (key === 'title' && val) metadata.title = val;
        else if (key === 'credit' && val) metadata.credit = val;
        else if ((key === 'author' || key === 'authors') && val) {
          metadata.authors = val.split(',').map((s) => s.trim()).filter(Boolean);
        } else if (key === 'draft date' && val) metadata.draftLabel = val;
        else if (key === 'contact' && val) metadata.contact = val;
        else if (key === 'source' && val) metadata.basedOn = val;
        else if (key === 'copyright' && val) metadata.copyright = val;
      } else if (/^\s+/.test(lines[idx]) && lastKey) {
        // Indented continuation line in Fountain title page
        if (lastKey === 'author' || lastKey === 'authors') {
          metadata.authors = [...(metadata.authors || []), trimmed];
        } else if (lastKey === 'title' && metadata.title) {
          metadata.title = `${metadata.title} ${trimmed}`;
        }
      } else {
        // Not a valid title page block; treat from top as body
        return { metadata: {}, blocks: parseFountain(fountainText) };
      }
      idx++;
      bodyStartIdx = idx;
    }
  }

  const bodyText = lines.slice(bodyStartIdx).join('\n');
  return { metadata, blocks: parseFountain(bodyText) };
}

export function parseFountain(fountainText: string): ScreenplayBlock[] {
  const blocks: ScreenplayBlock[] = [];
  const lines = fountainText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) continue;

    // 1. Scene Heading (slugline or forced . / super titles / numbered headings)
    if (isSceneHeadingCandidate(line) || line.startsWith('.')) {
      blocks.push(createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'sceneHeading',
        text: line.replace(/^\./, '').trim().toUpperCase(),
      }));
      continue;
    }

    // 2. Transition (forced > or standard transition ending in TO:)
    if (line.startsWith('>') || /( TO:$|^>(?:[^<]+)$)/i.test(line)) {
      blocks.push(createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'transition',
        text: line.replace(/^>/, '').trim().toUpperCase(),
      }));
      continue;
    }

    // 3. Shot cues (camera angles, directions, framing, backdrops)
    if (isShotCandidate(line)) {
      blocks.push(createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'shot',
        text: line.toUpperCase(),
      }));
      continue;
    }

    // 4. Character: uppercase, < 40 chars, NOT a non-character cue (time lapse, camera shot, etc.)
    if (!isNonCharacterCue(line) && /^([A-Z0-9\s_\-']+(\s*\(.*\))?)$/.test(line) && !line.endsWith(':') && line.length < 40 && !/[a-z]/.test(line.replace(/\([^)]*\)/g, ''))) {
      blocks.push(createScreenplayBlock({
        id: crypto.randomUUID(),
        type: 'character',
        text: line.toUpperCase(),
      }));

      // In Fountain, lines directly under character are parenthetical and dialogue
      let hasDialogue = false;
      let lastWasParen = false;

      while (i + 1 < lines.length) {
        const nextRaw = lines[i + 1];
        const nextLine = nextRaw.trim();

        if (!nextLine) {
          // If no dialogue has been spoken yet, or if previous line was a parenthetical,
          // check if the line following the blank line is spoken dialogue/parenthetical
          if ((!hasDialogue || lastWasParen) && i + 2 < lines.length) {
            const lookahead = lines[i + 2].trim();
            if (lookahead && !isSceneHeadingCandidate(lookahead) && !isNonCharacterCue(lookahead)) {
              const isLookaheadAnotherCharacter = /^([A-Z0-9\s_\-']+(\s*\(.*\))?)$/.test(lookahead) && !lookahead.endsWith(':') && lookahead.length < 40 && !/[a-z]/.test(lookahead.replace(/\([^)]*\)/g, ''));
              const isLookaheadTransition = /( TO:$|^>[^<]*$)/i.test(lookahead);
              if (!isLookaheadAnotherCharacter && !isLookaheadTransition) {
                // Skip the blank line to reach the character's spoken dialogue or parenthetical
                i++;
                continue;
              }
            }
          }
          // Empty line terminates the dialogue block once dialogue has been spoken
          break;
        }

        // Check if next line is an unambiguous slugline, transition, or all-caps shot cue
        if (
          isStrictDialogueBreakerHeading(nextLine) ||
          /( TO:$|^>[^<]*$)/i.test(nextLine) ||
          (isShotCandidate(nextLine) && !/[a-z]/.test(nextLine))
        ) {
          break;
        }

        // Check if next line is another character cue (all uppercase, no lowercase)
        if (hasDialogue && !isNonCharacterCue(nextLine) && /^([A-Z0-9\s_\-']+(\s*\(.*\))?)$/.test(nextLine) && !nextLine.endsWith(':') && nextLine.length < 40 && !/[a-z]/.test(nextLine.replace(/\([^)]*\)/g, ''))) {
          break;
        }

        if (nextLine.startsWith('(') && nextLine.endsWith(')')) {
          blocks.push(createScreenplayBlock({ id: crypto.randomUUID(), type: 'parenthetical', text: nextLine }));
          lastWasParen = true;
          i++;
        } else {
          blocks.push(createScreenplayBlock({ id: crypto.randomUUID(), type: 'dialogue', text: nextLine }));
          hasDialogue = true;
          lastWasParen = false;
          i++;
        }
      }
      continue;
    }

    // 5. Default to Action
    blocks.push(createScreenplayBlock({
      id: crypto.randomUUID(),
      type: 'action',
      text: line,
    }));
  }

  return blocks;
}
