import fs from 'node:fs';

const webhook = process.env.DISCORD_PRS_WEBHOOK;
if (!webhook) {
  console.warn('::warning::DISCORD_PRS_WEBHOOK is not configured; cannot send the Friday runner failure notice.');
  process.exit(0);
}

const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const pull = event.pull_request;
const repo = process.env.GITHUB_REPOSITORY;
const runUrl = process.env.GITHUB_SERVER_URL + '/' + repo + '/actions/runs/' +
  process.env.GITHUB_RUN_ID + '/attempts/' + process.env.GITHUB_RUN_ATTEMPT;
const payload = {
  embeds: [{
    title: 'Friday AI review · UNAVAILABLE',
    url: pull?.html_url || 'https://github.com/' + repo + '/actions',
    description: [
      '**PR:** #' + (pull?.number || '?') + ' ' + (pull?.title || 'Pull request'),
      '**Target:** ' + (pull?.head?.ref || '?') + ' → ' + (pull?.base?.ref || '?'),
      'Friday runner failed before it could publish the normal review result.',
      '[View workflow run](' + runUrl + ')',
    ].join('\n'),
    color: 0x95a5a6,
    footer: { text: 'Friday review is advisory; human review and CI rules control merging.' },
  }],
  allowed_mentions: { parse: [] },
};

try {
  const response = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Discord webhook returned HTTP ' + response.status);
} catch (error) {
  console.warn('::warning::Could not post Friday runner failure notice: ' +
    (error instanceof Error ? error.message : 'network error'));
  process.exitCode = 0;
}
