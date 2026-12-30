# OpenScript Architecture & Domain Context (for Friday AI Review)

## Monorepo & Runtimes
- `apps/web`: React + Vite browser SPA (PWA, Zustand, Yjs CRDT + IndexedDB offline-first). Includes Studio editor, Project Dashboard, Share/Collab UI, and Admin Console (`src/components/admin/`).
- `apps/api`: Node.js + Fastify + Drizzle ORM + PostgreSQL (`src/routes/*.routes.ts`, `src/services/`). Standard Node APIs (`crypto`, `fs`, `Buffer`, `process`) are valid here.
- `apps/export-worker`: Cloudflare Worker runtime (PDF/FDX/Fountain export; no Node `fs`).
- `packages/database`: Drizzle ORM schema, relations, and SQL migrations.
- `packages/fountain`, `packages/fdx`, `packages/editor`, `packages/screenplay-schema`: Isomorphic screenplay parsing, FDX XML conversion, pagination, and shared Zod/TS contracts.

## Core Domain Invariants
1. **Roles & Permissions (`owner`, `co-writer`, `commenter`, `reader`)**:
   - `owner`: full control (edit main script, accept/reject co-writer scenes, rollback, manage collaborators, share links, export, delete).
   - `co-writer`: edits own working copy (`working-copy.routes.ts`); cannot overwrite owner's main paper directly or export restricted scripts.
   - `commenter`: read + script notes/comments (`notes.routes.ts`); no script editing or export.
   - `reader`: read-only; no editing, commenting, or export.
   - Enforce permissions on **both** Fastify API routes (ownership/membership + role checks) and web/mobile UI.
2. **Working-Copy Collaboration & Scene Revisions**:
   - Co-writers work on isolated working copies (`CollaboratorWorkingCopy.tsx`, `WorkingCopyReview.tsx`); owner reviews changes and accepts/replaces or rolls back individual scenes (`scene-revisions.routes.ts`, `scene-leases.routes.ts`).
3. **Auth, Early-Access Allowlist & Admin Privacy Boundary**:
   - `auth.routes.ts`, `pat.routes.ts`, `mcp.routes.ts` handle session cookies/JWT, Google OAuth, PATs, and MCP access.
   - When Early Access Waitlist is enabled, only allowlisted emails (plus platform admins) may sign in or register.
   - `admin.routes.ts` & system flags (`GET /api/v1/system/flags`) manage feature flags (e.g. revisions toggle, Free project limit, PDF watermark) and metadata only — never expose private screenplay body text in admin endpoints.
4. **Tier Limits & Public Share Links**:
   - Free-tier project limits and Free PDF export watermarking must be enforced server-side (`projects.routes.ts`, `apps/export-worker`), not only in the UI.
   - Public/share links (`ShareModal.tsx`) must strictly respect link permissions and never leak private projects or unauthorized mutations.
5. **Sync & Metadata Consistency**:
   - Project titles, title-page metadata, and Yjs/IndexedDB cached state must stay consistent between Dashboard, Editor header, and API responses.
