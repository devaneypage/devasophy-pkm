# Devasophy PKM repair verification — 9 December 2026

All five medium-priority review findings are fixed in the current preview. The same changes also resolve the four directly related high-priority merge and citation defects. The six-area feature audit is complete; the strongest next addition is versioned backup/restore covering actual Commonplace boards and documents.

## The five medium-priority fixes

1. **Atomic duplicate resolution.** One transaction owns the reads and writes. Canonical and target records are loaded under ownership checks and row locks in a consistent order. Missing canonical records and unsupported archives fail before mutation. Injected failures roll back updates and deletion. Stale targets remain recoverable, and repeated targets are processed once.

2. **Owned semantic endpoints.** Link creation uses typed input, positive safe-integer IDs and the database's 100-character relationship limit. Both endpoints must exist and belong to the authenticated user. Creation locks them before inserting one original-direction edge. API-boundary tests also cover authentication and invalid IDs.

3. **Real backlinks and reusable UI.** The new `links.forRecord` query returns incoming and outgoing perspectives, opposite-record titles, exact destinations and availability. The old outgoing `links.list` contract remains compatible. `RecordLinks` is integrated into Notebook, Lexicon and Writing Studio details. Presets use inverse labels; custom types retain their label with explicit direction. Missing or foreign opposite records reveal neither a title nor a navigation link.

4. **Obsolete synthesis responses.** Request generation and captured original mutation variables bind a result to its ordered source selection. Changes, clearing, ABA transitions and unmount invalidate old requests. Late success/error cannot replace current results or end a newer request's loading state.

5. **Nonblank model output.** Required analytical strings are trimmed and must contain text. Intentionally optional empty arrays remain valid. Mocked insight and synthesis responses cover whitespace-only theses, findings, rationale and confidence notes.

## The four related high-priority fixes

Multi-target merges accumulate into the latest canonical state, preserving contributions from every target. Book notes/tags/progress, document text and typed Idea references have resolver regressions. A canonical key cannot also be a target for any action. True merge remains same-module-only; cross-module review permits keeping the canonical and archiving or deleting the other records.

Every selected synthesis source receives a bounded header, marker and usable excerpt within the existing source-block budget. Permitted citations and displayed source mappings come from that same prepared manifest. Truncation is disclosed. The 2–8-source limit and private, server-side, on-demand behavior are unchanged.

Lexicon/document semantic edges move to the canonical on both endpoints. Remapped self-links and equivalent affected edges are reconciled without deleting unrelated duplicate edges. Tag associations and owned typed Project/Task/Idea references are preserved. Explicit deletion cleans known references. Malformed legacy JSON, embedded free-text IDs and prose citations are not rewritten automatically.

Commonplace keeps the canonical's structured content and stores original duplicate payloads in `metadata.deduplicationSources` for review/export. This preserves conflicting card data without combining incompatible JSON card types. Other conflicting scalar fields retain the existing canonical-first merge policy; this is not a field-by-field conflict editor.

## Additional confirmed repairs

The six-area audit found that Project status filtering replaced its ownership condition. The query now combines ownership and status, with a cross-user regression. Its typed result exposed an existing unregistered dashboard sorting defect; task aggregates are calculated before sorting. Projects/Tasks pages were not newly registered.

InsightPanel had the same stale-response race as SynthesisTray. It now has request-identity, ABA, overlap, unmount and response-identity checks. Its scope is explicit: analysis reads the last saved record, not unsaved editor changes.

Document links now navigate to `/documents?documentId=ID`. The Writing Studio validates that ID and opens the requested record. Invalid, fractional, negative and unsafe IDs are ignored. Existing enriched-document links use the same destination.

## Fresh verification

The integrated suite passed **486 tests across 43 files**. TypeScript, the production build, the route-bundle guard and `git diff --check` passed. Resolver and API-boundary tests passed after the final numeric-lock-order adjustment. Managed project diagnostics report a running preview with no TypeScript or LSP errors.

Desktop and mobile browser fixtures cover `/documents?documentId=1`, `/lexicon/2` and `/notebook/3`. They verify both link groups and keyboard activation of an exact document destination. All application API responses are intercepted with synthetic owned records; live application requests and mutations are blocked. Screenshots support layout inspection, not production data verification.

The build retains non-blocking large-chunk warnings. Database rollback and ownership tests use mocks; no transaction/concurrency smoke test was executed against a real database. No live model invocation, database migration or dependency installation was required.

## Saved preview and deployment

The work updates the existing Devasophy PKM project, starting from checkpoint `5ff597e4`. The repair checkpoint contains the verified code, updated tracker and both reports. This task does not publish production. The public production and preview sign-in pages were reachable, but their private live records and deployed commit identity were not inspected.

Platform-generated `.project-config.json` changes were preserved. Credential rotation and platform-managed metadata handling are separate release tasks; raw configuration snapshots should not be distributed.

## What remains to build

The requested direction/backlink and reusable UI work is implemented for the three supported semantic-link modules. Project/Task knowledge pickers and reachable workspaces, saved AI synthesis with source revisions/excerpts, region/category drill-downs and the Editorial Hub remain proposed work. Other audit findings include incomplete current-module export/restore, narrow non-navigable search, cross-board Library scope, anchor ownership validation, explicit clearing/category edits and accessibility fixes.

The [value and unfinished-feature roadmap](/home/ubuntu/reports/devasophy-pkm-value-roadmap-2026-12-09.md) ranks these opportunities and gives acceptance criteria. The [implementation plan](/home/ubuntu/devasophy-pkm/docs/plans/2026-12-09-review-fixes.md) records the precise repair scope and related defects.
