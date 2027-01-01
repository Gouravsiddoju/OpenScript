# OpenScript Studio Changelog

All notable releases and controlled version updates for OpenScript Studio (SSN Pictures) are recorded here.

## [0.3.1] - 2027-01-01
- **MCP Server v0.2.0 & Cloudflare Pages Proxy:** Exposed `/api/v1/mcp` alongside `/mcp`, updated `McpAccessPanel` config URL, added `create_script`, `get_full_script`, `delete_scene`, and `update_script_metadata`, preserved leading `> FADE IN:` preamble, filtered orphaned projects, and negotiated MCP `2025-03-26` / `2025-06-18`.
- **Fountain Parser & Imported Script Sync:** Prevented `Super.` / `Insert` dialogue splits and `SUPER:` / `INSERT` outline inflation, added Fountain title-page frontmatter parsing, fixed `serializeFountain()` spacing, and reset `yjsState` on `saveDocument()` so imported scripts edit cleanly.
- **Collaborator Management:** Added `DELETE /api/v1/projects/:id/collaborators/:userId` and synced frontend collaborator cache (#334).
- **Editor & Mobile UI Stability:** Prevented non-edit hydration/Yjs-sync dirty flushes on close/tab-hide (#332), kept `Enter` in non-empty dialogue (#333), and updated mobile Writers' Room icon (#331).

## [0.3.0] - 2026-12-29
- Controlled version management (`version.json`, workspace version parity CI check, client/server version mismatch detection).
- Proprietary Terms of Service (`/terms`), Privacy Policy (`/privacy`), and compulsory Terms acceptance gate (`2026-12-29`).
- Real-time Hocuspocus collaboration WebSocket routing and CSP updates for Cloudflare Pages + Render.
