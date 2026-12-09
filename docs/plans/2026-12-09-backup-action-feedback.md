# Backup, Action references, and feedback implementation plan

> Execute task-by-task with test-first checks and review checkpoints in this managed project.

**Goal:** Provide safe personal PKM backup and restore, begin Projects/Tasks knowledge references, and improve feedback in repaired workflows.

**Architecture:** A versioned JSON archive includes all owned source collections and explicit relationships. Restore validates the entire archive, previews counts and warnings without writing, then inserts new copies with authenticated ownership and remapped relationships in one transaction. Existing data is never replaced; imported identifiers are retained when available and remapped on collision.

**Tech stack:** React 19, existing editorial design tokens, tRPC 11, Zod 4, Drizzle MySQL/TiDB, Vitest and synthetic Playwright fixtures.

## Scope and policy

Additive-copy restore protects current records and the imported graph. Repeated restores intentionally create copies; the preview and confirmation explain this. Raw integer IDs are never preserved. Unique UUIDs and Zettelkasten IDs are retained if globally available; otherwise remapped. Commonplace metadata/content are preserved as structured JSON. No user identities, authentication, secrets, server configuration, or derived search index belong in the archive. External attachment links are preserved, but the backup does not download external binaries. Import/export history are ancillary owned data. Workspace preferences are exported; keep existing preferences on restore and explain any skips. Browser-local preferences are outside the server archive.

Use one full JSON archive under a conservative server/client size cap below Express's 50 MB body limit. Fail explicitly rather than truncate exports. Reject malformed schemas, unsupported versions, duplicate record IDs, dangling explicit relationships, invalid scalar types, and excess limits before writes. Export only ownership-closed relationships. A bad restore rolls back all inserts.

## Task 1: Backup contract and service

Create `shared/backup.ts`, `server/backup.ts`, and `server/backup.test.ts`. Parent integrates protected procedures in `server/routers.ts` and database access through `server/db.ts` if needed.

1. Write tests for complete archive round trips, every schema collection, archived records, identifiers, JSON metadata, owner isolation, and explicit relationships.
2. Run the focused tests and establish the missing-implementation failure.
3. Implement strict versioned validation and serialization; cap bytes and total records. Export via a consistent transaction and bounded owned reads. Validate indirect ownership for entry tags.
4. Implement a read-only preview including per-table counts, new-copy semantics, identifier collision handling, ancillary-preference skips, and dangling-data warnings.
5. Implement collision-safe transactional insertion in dependency order, deferring circular Goal/Project references, and rewriting typed references plus semantic/tag mappings. Preserve free text and opaque metadata rather than guessing IDs.
6. Test malformed input, unknown version, duplicates, relationship mismatch, ownership reassignment, collision handling and rollback. Never call the inherited live database from tests.

## Task 2: Backup and restore interface

Create `client/src/pages/Backup.tsx` and `client/src/pages/Backup.test.tsx`. Update `client/src/pages/Export.tsx`, `client/src/App.tsx`, and `client/src/components/DashboardLayout.tsx`.

1. Test full backup download, file selection and validation, stale-preview invalidation, confirmation gating, failure feedback, and pending locks.
2. Add a reachable Backup & restore workspace with local JSON download, file-size guard, server preview, counts, warnings and explicit final confirmation. Keep selected payload tied to preview identity; prevent repeated submissions.
3. Use Sonner success/error toasts, readable busy states, reduced-motion spinner, keyboard-accessible controls and inline errors. Retain failed files for correction and retry; clear confirmed files after successful restore.
4. Correct the existing Export page's misleading Commonplace scope: legacy Notebook exports are not Commonplace board backups. Link to full backup and stop advertising selective exports as round-trip backups.

## Task 3: Highest-priority remaining feature — Action references

Create `shared/actionReferences.ts`, `server/actionReferences.ts`, relevant tests and reusable `client/src/components/KnowledgeReferences.tsx`. Modify only Project/Task pages and their tests in the delegated work. Parent owns `server/db.ts`, `server/routers.ts`, App and navigation integration.

1. Start with typed references to the three supported semantic records: notebook, lexicon and document. This is a bounded first increment, not the complete Action roadmap.
2. Add a protected owner-scoped candidate search and reference hydration, plus reference editing on saved Projects/Tasks. Validate every endpoint's ownership and allow explicit empty-array clearing.
3. Activate existing Projects/Tasks list and detail routes. Fix date contracts and explicit null clearing required by reachable forms. Use projectId as the canonical Task project anchor and synchronize legacy linkedProjectId when changing it. Validate categories and project anchors when written.
4. Add navigation from references to exact record URLs, clear/unavailable states, proper form labels, request feedback and empty/error loading states.
5. Test ownership isolation, invalid references, deduplication, clearing, project reassignment, date clearing, completion-date reset, and reference navigation. Do not broaden to persisted AI syntheses, region drill-downs or Editorial Hub.

## Task 4: Feedback in repaired workflows

Modify `InsightPanel.tsx`, `SynthesisTray.tsx`, `RecordLinks.tsx`, `Deduplication.tsx` and focused tests. Preserve request identity/generation guards.

1. Test success/error feedback on current requests only. Obsolete and unmounted AI responses must never toast.
2. Add loading indicators with status labels and reduced-motion safeguards. Avoid duplicate success notifications where present.
3. Use per-operation pending state, inline retry/errors, and safe notification cleanup. Do not replace the existing request guards.

## Task 5: Integration and release verification

Run targeted tests, `pnpm check`, `pnpm test`, `pnpm build`, `pnpm check:bundle`, and `git diff --check`. Adapt `/home/ubuntu/tests/verify-pkm-review-ui.py` into a separate synthetic harness: intercept every `/api/**` call, block telemetry, test desktop/mobile download-preview-confirm/error flows, Action navigation and reduced motion, and save screenshots plus results. Do not run live restores, live mutations or AI calls.

Update `todo.md` and record exact results in `docs/reviews/2026-12-09-backup-action-feedback.md`. Keep the three other roadmap items unfinished. Save a tested managed checkpoint and deliver its exact version link. A checkpoint is not a claim of production deployment identity.
