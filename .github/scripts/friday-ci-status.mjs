import fs from 'node:fs';

const API_ROOT = 'https://api.github.com';
const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const workflowRun = event.workflow_run;
const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
const token = process.env.GITHUB_TOKEN;

function headers() {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: 'Bearer ' + token,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

async function github(path, { method = 'GET', body } = {}) {
  const response = await fetch(API_ROOT + path, {
    method,
    headers: headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error('GitHub API ' + method + ' ' + path + ' failed (' + response.status + ')');
  return text ? JSON.parse(text) : null;
}

function clean(value) {
  return String(value || '').replace(/@/g, '@\u200b').replace(/[\r\n]+/g, ' ').slice(0, 180);
}

function statusName(conclusion) {
  if (conclusion === 'success') return '✅ PASSED';
  if (conclusion === 'failure') return '❌ FAILED';
  if (conclusion === 'timed_out') return '⏱️ TIMED OUT';
  if (conclusion === 'cancelled') return '⚠️ CANCELLED';
  return '⚠️ ' + String(conclusion || 'UNKNOWN').toUpperCase();
}

function formatStatusBlock(run, jobs) {
  const conclusion = run.conclusion || 'unknown';
  const failures = (jobs || [])
    .filter((job) => ['failure', 'timed_out', 'cancelled'].includes(job.conclusion))
    .map((job) => {
      const failedSteps = (job.steps || [])
        .filter((step) => ['failure', 'timed_out'].includes(step.conclusion))
        .map((step) => clean(step.name));
      if (failedSteps.length) {
        return '- **' + clean(job.name || 'CI job') + '** — failed step(s): ' + failedSteps.slice(0, 5).join(', ');
      }
      return '- **' + clean(job.name || 'CI job') + '** — ' + clean(job.conclusion);
    });

  let block = '<!-- friday-ci-status:start -->\n### Build & CI\n\n';
  block += '**Status:** ' + statusName(conclusion) + '\n';
  block += '**Workflow:** ' + clean(run.name || 'OpenScript CI/CD') + '\n';
  if (failures.length) block += '\n' + failures.slice(0, 8).join('\n') + '\n';
  if (failures.length > 8) block += '\n' + (failures.length - 8) + ' more failed job(s); see the workflow run.\n';
  if (conclusion === 'failure' && failures.length === 0) {
    block += '**Failed job/step details:** unavailable from the Actions API.\n';
  }
  block += '\n[View CI run](' + run.html_url + ')\n';
  block += '<!-- friday-ci-status:end -->';
  return block;
}

async function listIssueComments(number) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const rows = await github('/repos/' + owner + '/' + repo + '/issues/' + number + '/comments?per_page=100&page=' + page);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}

async function getAssociatedPullRequests() {
  const numbers = new Set((workflowRun.pull_requests || []).map((pr) => Number(pr.number)).filter(Number.isInteger));
  if (!numbers.size && workflowRun.head_sha) {
    try {
      const prs = await github('/repos/' + owner + '/' + repo + '/commits/' +
        encodeURIComponent(workflowRun.head_sha) + '/pulls?per_page=100');
      for (const pr of prs || []) numbers.add(Number(pr.number));
    } catch {
      // The workflow event may not expose a PR association for this run.
    }
  }
  return Array.from(numbers);
}

async function updatePullRequestComment(number, ciBlock) {
  const eventPr = (workflowRun.pull_requests || []).find((pr) => Number(pr.number) === number);
  const runHeadSha = eventPr?.head?.sha;
  if (runHeadSha) {
    const currentPr = await github('/repos/' + owner + '/' + repo + '/pulls/' + number);
    if (currentPr.head?.sha !== runHeadSha) {
      console.log('Skipping stale CI run ' + workflowRun.id + ' for PR #' + number + '.');
      return;
    }
  }
  const comments = await listIssueComments(number);
  const prior = comments.find((comment) =>
    comment.user?.login === 'github-actions[bot]' &&
    (comment.body?.trimStart().startsWith('## Friday AI review') ||
      comment.body?.includes('<!-- friday-ci-status:start -->'))
  );

  let body;
  if (prior) {
    const marker = /<!-- friday-ci-status:start -->[\s\S]*?<!-- friday-ci-status:end -->/;
    body = marker.test(prior.body)
      ? prior.body.replace(marker, ciBlock)
      : prior.body.trimEnd() + '\n\n' + ciBlock;
  } else {
    const pr = await github('/repos/' + owner + '/' + repo + '/pulls/' + number);
    body = '## Friday AI review\n\n' +
      '**PR:** [#' + number + ' ' + clean(pr.title) + '](' + pr.html_url + ')\n' +
      '**Branches:** ' + clean(pr.head?.ref) + ' → ' + clean(pr.base?.ref) + '\n' +
      '**Author:** ' + clean(pr.user?.login) + '\n\n' +
      'Friday review will appear here when its review workflow completes.\n\n' + ciBlock;
  }

  if (prior) {
    await github('/repos/' + owner + '/' + repo + '/issues/comments/' + prior.id, {
      method: 'PATCH',
      body: { body },
    });
  } else {
    await github('/repos/' + owner + '/' + repo + '/issues/' + number + '/comments', {
      method: 'POST',
      body: { body },
    });
  }
  console.log('Updated Friday CI status on PR #' + number + ' (' + workflowRun.conclusion + ').');
}

async function run() {
  if (!workflowRun || workflowRun.event !== 'pull_request') {
    console.log('This run is not associated with a pull request; skipping Friday PR status.');
    return;
  }
  if (!token) throw new Error('GITHUB_TOKEN is not configured');
  const latestRun = await github('/repos/' + owner + '/' + repo + '/actions/runs/' + workflowRun.id);
  if (latestRun.status !== 'completed' || (workflowRun.run_attempt && latestRun.run_attempt !== workflowRun.run_attempt)) {
    console.log('Skipping superseded CI completion for run ' + workflowRun.id + '.');
    return;
  }
  const jobsResponse = await github('/repos/' + owner + '/' + repo + '/actions/runs/' + workflowRun.id + '/jobs?per_page=100');
  const ciBlock = formatStatusBlock(latestRun, jobsResponse.jobs || []);
  const numbers = await getAssociatedPullRequests();
  if (!numbers.length) {
    console.log('No associated pull request found for workflow run ' + workflowRun.id + '.');
    return;
  }
  for (const number of numbers) {
    await updatePullRequestComment(number, ciBlock);
  }
}

await run();
