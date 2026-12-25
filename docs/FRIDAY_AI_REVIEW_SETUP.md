# Friday AI PR review setup

The `Friday AI Review` workflow calls Friday at `https://friday.ssnpictures.in` through the existing Cloudflare Tunnel. It uses `friday-core:latest`, posts inline findings plus one editable PR summary, and fails only for high or critical findings. Friday outages and incomplete responses are reported as unavailable and do not block merging.

## Friday service

The Docker Compose configuration reads `CLOUDFLARE_TUNNEL_TOKEN` and `WEBUI_SECRET_KEY` from the ignored local `.env` file. The existing values were moved there without printing them or changing the Friday encryption key. Never commit `.env`.

The Compose configuration enables API keys and restricts them to `/api/chat/completions`. The existing Friday API key is stored in the GitHub Actions secret `FRIDAY_API_KEY`. The hostname is publicly reachable through the tunnel, so this setup relies on that key for API authentication; Cloudflare Zero Trust Access is not configured. If Access is enabled later, provide both service-token secrets and the workflow will send their headers.

## GitHub repository configuration

Set the repository variable `FRIDAY_BASE_URL` to `https://friday.ssnpictures.in`, with no trailing slash. Keep this repository Actions secret:

- `FRIDAY_API_KEY`: Friday’s API key, restricted by the service to `/api/chat/completions`.

`CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` are optional, but must be set together if Cloudflare Access is configured.

The existing `DISCORD_PRS_WEBHOOK` is passed to the Friday job. After each review attempt and PR summary update, the job sends one verdict embed with status, counts, high severity findings, and a link to the full review. This direct send avoids relying on a second workflow triggered by a `GITHUB_TOKEN` comment, which GitHub suppresses. The existing Discord PR workflow no longer announces PR-open events, avoiding an early duplicate.

## Required check rollout

The repository’s default branch is `release`, while this implementation is on `dev`. GitHub loads `pull_request_target` workflows from the PR’s base branch. Merge this workflow into `dev` before requiring the `Friday AI Review` status check there. After the workflow is promoted to `release`, add the same status check to the release ruleset. Do not require the check on a branch before its workflow file is present, or PRs can be blocked without the check ever running.

