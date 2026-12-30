import { describe, it, expect } from 'vitest';
import {
  safeJson,
  parseSseCompletionText,
  readFridayCompletionContent,
  changedLines,
  splitPatch,
  prioritizeAndFilterFiles,
  numberedSourceContext,
  evidenceMatchesContext,
  buildPrActionComponents,
  isRetryableFridayError,
  deterministicSummary,
  computeRiskAssessment,
  formatReviewMarkdown,
  buildReviewSystemPrompt,
  buildVerifySystemPrompt,
  loadFridayArchitectureContext,
  extractSseCitationCount,
} from '../.github/scripts/friday-pr-review.mjs';

describe('Friday AI Review (friday-pr-review.mjs)', () => {
  it('strips <think> reasoning blocks and prose around JSON payloads in safeJson', () => {
    const raw = `<think>Let me analyze this diff carefully {not json}</think>\n\`\`\`json\n{"findings":[{"severity":"high","confidence":0.9,"path":"a.ts","line":10,"title":"Bug","body":"Fix","evidence":"const x = 1;"}]}\n\`\`\``;
    const parsed = safeJson(raw);
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.findings[0].title).toBe('Bug');
  });

  it('prioritizes source code over test/markdown files and skips lockfiles & images', () => {
    const { reviewable, skipped } = prioritizeAndFilterFiles([
      { filename: 'pnpm-lock.yaml', changes: 500, patch: '@@ -1 +1 @@\n+x' },
      { filename: 'docs/img.png', changes: 0, patch: null },
      { filename: 'tests/foo.test.ts', changes: 80, patch: '@@ -1 +1 @@\n+test' },
      { filename: 'README.md', changes: 20, patch: '@@ -1 +1 @@\n+doc' },
      { filename: 'apps/web/src/App.tsx', changes: 40, patch: '@@ -1 +1 @@\n+code' },
    ]);
    expect(reviewable.map((f) => f.filename)).toEqual([
      'apps/web/src/App.tsx',
      'tests/foo.test.ts',
      'README.md',
    ]);
    expect(skipped).toHaveLength(2);
  });

  it('builds windowed context for large files (>18KB) and verifies evidence within +/-3 lines', () => {
    const largeLines = Array.from({ length: 1200 }, (_, i) => `const line_${i + 1} = ${i + 1};`);
    largeLines[399] = '  const token = req.headers.authorization;';
    const ctx = numberedSourceContext(largeLines.join('\n'), [400]);

    expect(ctx.complete).toBe(false);
    expect(ctx.text).toContain('400:   const token = req.headers.authorization;');
    expect(evidenceMatchesContext(ctx.lines, 402, 'const token = req.headers.authorization;')).toBe(true);
    expect(evidenceMatchesContext(ctx.lines, 400, 'completely fabricated line')).toBe(false);
  });

  it('extracts changed right-side line numbers and splits oversized patches cleanly', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      '@@ -10,3 +10,4 @@ function demo() {',
      ' const a = 1;',
      '+const b = 2;',
      ' return a + b;',
    ].join('\n');
    expect(changedLines(patch).has(11)).toBe(true);
    expect(splitPatch(patch, 500)).toHaveLength(1);
  });

  it('creates dev green Merge buttons and release red warning Merge buttons', () => {
    const devButtons = buildPrActionComponents({
      number: 193,
      state: 'open',
      draft: false,
      base: { ref: 'dev' },
      html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/193',
    });
    expect(devButtons[0].components[1].label).toBe('Merge');
    expect(devButtons[0].components[1].style).toBe(3);

    const releaseButtons = buildPrActionComponents({
      number: 194,
      state: 'open',
      draft: false,
      base: { ref: 'release' },
      html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/194',
    });
    expect(releaseButtons[0].components[1].label).toBe('Merge to release');
    expect(releaseButtons[0].components[1].style).toBe(4);
  });

  it('reassembles OpenWebUI SSE chunks and parses JSON after <think> blocks', () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"<think>checking"}}]}',
      'data: {"choices":[{"delta":{"content":" diff</think>\\n{\\"findings\\":[{\\"severity\\":\\"medium\\","}}]}',
      'data: {"choices":[{"delta":{"content":"\\"confidence\\":0.85,\\"path\\":\\"a.ts\\",\\"line\\":3,\\"title\\":\\"Edge\\",\\"body\\":\\"Handle null\\",\\"evidence\\":\\"x.trim()\\"}]}"}}]}',
      'data: [DONE]',
    ].join('\n');
    const assembled = parseSseCompletionText(sse);
    const parsed = safeJson(assembled);
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.findings[0].path).toBe('a.ts');
  });

  it('reads incremental SSE streams and stops cleanly at [DONE]', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(ctrl) {
        ctrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"{\\"findings\\":[]}"}}]}\n'));
        ctrl.enqueue(encoder.encode('data: [DONE]\n'));
        ctrl.close();
      },
    });
    const res = new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    const content = await readFridayCompletionContent(res, new AbortController());
    expect(safeJson(content).findings).toEqual([]);
  });

  it('treats HTTP 530 Cloudflare tunnel errors as retryable', () => {
    const err530 = Object.assign(new Error('Friday API returned HTTP 530'), { status: 530 });
    const err502 = Object.assign(new Error('Friday API returned HTTP 502'), { status: 502 });
    const err429 = Object.assign(new Error('Friday API returned HTTP 429'), { status: 429 });
    const err401 = Object.assign(new Error('Friday API returned HTTP 401'), { status: 401 });
    expect(isRetryableFridayError(err530)).toBe(true);
    expect(isRetryableFridayError(err502)).toBe(true);
    expect(isRetryableFridayError(err429)).toBe(true);
    expect(isRetryableFridayError(err401)).toBe(false);
  });

  it('adjusts deterministicSummary advice based on reviewStatus', () => {
    const files = [{ filename: 'apps/api/src/index.ts', additions: 5, deletions: 2 }];
    expect(deterministicSummary(files, [], 'Unavailable').advice).toContain('AI review unavailable');
    expect(deterministicSummary(files, [], 'Partial').advice).toContain('Partial AI coverage');
    expect(deterministicSummary(files, [], 'Complete').advice).toContain('No blocking issues found');
    expect(
      deterministicSummary(files, [{ severity: 'high', title: 'Bug', path: 'apps/api/src/index.ts', line: 1 }], 'Partial').advice
    ).toContain('Address 1 critical/high finding(s)');
  });

  it('documents Node.js vs browser runtime boundaries and systematic checks in review & verify prompts', () => {
    const prompt = buildReviewSystemPrompt();
    expect(loadFridayArchitectureContext()).toContain('Core Domain Invariants');
    expect(prompt).toContain('apps/api/**');
    expect(prompt).toContain('Node.js');
    expect(prompt).toContain('Pyodide');
    expect(prompt).toContain('IDOR');
    expect(prompt).toContain('pr_changed_files');
    expect(prompt).toContain('Working-Copy Collaboration');

    const verifyPrompt = buildVerifySystemPrompt();
    expect(verifyPrompt).toContain('apps/api/**');
    expect(verifyPrompt).toContain('already exists in the surrounding source context');
    expect(extractSseCitationCount('data: {"sources":[{"id":"doc1"}]}\ndata: [DONE]\n')).toBe(1);
    expect(extractSseCitationCount('data: {"choices":[{"delta":{"content":"ok"}}]}\ndata: [DONE]\n')).toBe(0);
  });

  it('formats Quality Checklist, Verdict, Risk Assessment, and held-back note cleanly', () => {
    const files = [
      { filename: 'apps/api/src/routes/auth.ts', additions: 25, deletions: 5 },
      { filename: 'tests/auth.test.ts', additions: 30, deletions: 0 },
    ];
    const summaryData = deterministicSummary(files, [], 'Complete');
    const md = formatReviewMarkdown({
      pullRequest: {
        number: 317,
        title: 'fix(auth): harden token check',
        html_url: 'https://github.com/Gouravsiddoju/OpenScript/pull/317',
        head: { ref: 'fix/auth' },
        base: { ref: 'dev' },
        user: { login: 'Gouravsiddoju' },
      },
      status: 'Complete',
      summaryData,
      verifiedFindings: [
        {
          path: 'apps/api/src/routes/auth.ts',
          line: 42,
          severity: 'low',
          confidence: 0.75,
          title: 'Use constant-time compare',
          problem: 'Direct string comparison used on signature.',
          fix: 'Use crypto.timingSafeEqual.',
        },
      ],
      heldLowConfidenceCount: 1,
    });
    expect(md).toContain('### Quality Checklist');
    expect(md).toContain('| Security scan |');
    expect(md).toContain('**[INFO] apps/api/src/routes/auth.ts:42 — Use constant-time compare**');
    expect(md).toContain('**Confidence:** 0.75');
    expect(md).toContain('### Verdict');
    expect(md).toContain('✅ **APPROVED**');
    expect(md).toContain('### Risk Assessment');
    expect(md).toContain('| 🔒 Security Sensitivity |');
    expect(md).toContain('below this repo\'s minimum (0.70)');
    expect(computeRiskAssessment(files, []).factors).toHaveLength(5);
  });
});
