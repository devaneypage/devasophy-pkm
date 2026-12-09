# PKM review fixes implementation plan

> **For Claude:** Execute task-by-task with failing regression tests before each fix.

**Goal:** Resolve review findings 5–9 and the directly connected merge/citation defects in findings 1–4; produce a source-grounded feature and unfinished-roadmap audit.

**Architecture:** Keep the current schema and tRPC routes. Use a single transaction for deduplication actions, lock owned records, accumulate canonical fields, and preserve semantic references. Add a compatibility-preserving record-links API with incoming/outgoing perspective. Guard synthesis completions by request identity and validate nonblank model output; preserve an excerpt for every selected source within the existing budget.

**Tech stack:** React 19, TypeScript, tRPC 11, Drizzle/MySQL, Vitest, existing Atelier UI tokens.

## Task 1: Atomic and lossless duplicate resolution

Files: `server/db.ts`, `server/deduplicationActions.test.ts`.

1. Add mocked database regression tests for rollback, canonical disappearance, self-target rejection, repeated targets, cumulative merge content, reference rewiring, unsupported archive prevalidation, stale targets, and cross-module merge rejection. Run the tests against the baseline and record failures.
2. Replace resolution-only helpers with transaction-aware reads/writes. Load and lock canonical/target records by their owned module keys in a deterministic order; never treat a missing canonical as success. Validate all actions before writing. Reject canonical-as-target, deduplicate targets, and retain stale-target reporting.
3. Accumulate each field merge into the latest canonical state. Update and rewire links using the transaction before deleting duplicates. Remove remapped self-links and reconcile equivalent links. Return accurate action counts. Preserve same-module-only merge and cross-module keep/archive/delete.
4. Run `pnpm exec vitest run server/deduplicationActions.test.ts server/deduplicationWorkspace.test.ts` and `pnpm check`.

## Task 2: Owned semantic endpoints and usable backlinks

Files: create `server/semanticLinks.ts`, `server/semanticLinks.test.ts`, `client/src/components/RecordLinks.tsx`, `client/src/components/RecordLinks.test.tsx`; modify `shared/linkSemantics.ts`, its tests, `server/db.ts`, `server/routers.ts`, `client/src/pages/NotebookDetail.tsx`, `client/src/pages/LexiconDetail.tsx`, and document linked-reference integration as needed.

1. Add failing tests for invalid/foreign/missing endpoint IDs, positive integer/length constraints, incoming and outgoing links from one stored edge, backward and custom relationships, and navigable opposite-endpoint labels.
2. Implement helpers accepting a database handle rather than importing runtime database initialization. Verify both endpoints against the authenticated owner and use typed input. Keep existing outgoing `links.list` behavior for compatibility; add `links.forRecord` with perspective, opposite endpoint/title/href, and availability.
3. Implement reusable link/backlink UI and wire record details. Keep stored edge direction unchanged; derive inverse labels for incoming relationships. Retain custom link labels without falsely assigning symmetry.
4. Run helper/UI/shared tests and `pnpm check`. Do not add duplicate reverse rows or migrate the data model.

## Task 3: Grounded, current, nonblank AI results

Files: `server/insights.ts`, `server/insights.test.ts` or a dedicated model-response test file, `client/src/components/SynthesisTray.tsx`, its tests, optional `shared/insights.ts` only if needed for source-budget status.

1. Write failing deferred-response tests for selection changes, removal, clearing, ABA selection changes, overlapping completions and stale errors. Add mocked model-output cases for blank analytical strings and long eight-source prompt budgets.
2. Track each request generation and captured ordered selection identity. Ignore success/error from invalidated requests, including ABA changes and cleared trays. Do not silently relabel response markers to current records.
3. Reuse `z.string().trim().min(1)` for required analytical text. Keep optional empty arrays allowed. Allocate source-block budgets fairly so all selected sources retain markers, bounded headers, and usable content; cite only prepared sources and expose excerpt truncation where relevant.
4. Run targeted UI/server tests with mocked LLM only and `pnpm check`.

## Task 4: Integration and value audit

1. Recover the existing six-domain read-only audit. Its retried workflow retained six failed map results, so a fresh bounded six-domain workflow was necessary; all six new audits completed. Reconcile findings against this implementation and separate source presence from deployed-version verification.
2. Run `pnpm test`, `pnpm check`, `pnpm build`, `pnpm check:bundle`, and `git diff --check`. Inspect route/UI behavior without mutating real records. Do not execute the endpoint mutation suite against inherited production credentials.
3. Update `todo.md` and save a WebDev checkpoint. Deliver a verification/fix-status report plus prioritized features and unfinished roadmap. Do not claim new speculative features were built or that production publishing occurred without deployment evidence.

## Related defects confirmed during execution

Project status filtering replaced its ownership predicate; a failing cross-owner regression justified combining conditions. Removing the old `any` return exposed preexisting ProjectTaskDashboard sorting against nonexistent aggregates; compute task statistics before sorting without registering unfinished pages.

Single-record InsightPanel had the same stale completion race as SynthesisTray. Deferred and real TanStack lifecycle tests justified the same original-variable request identity guard. Display saved-record analysis scope explicitly.

Structured Commonplace conflicts now retain duplicate snapshots in canonical metadata. Tag mappings and typed Project/Task/Idea linkedEntries move to surviving records; known references are removed for explicit deletion. Malformed legacy JSON and free-text citations are outside automatic remapping. Preserve Idea reference objects rather than repeatedly serializing them into strings.

Document backlinks require exact navigation: add validated documentId query selection and keep legacy enriched-link destinations consistent. Integrate RecordLinks in Writing Studio as well as Notebook and Lexicon.
