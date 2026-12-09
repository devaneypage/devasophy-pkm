# Backup, Action references and feedback — release notes

Devanomy now has a versioned full-backup workflow and non-destructive restore. Projects and Tasks are reachable and can save references to Notebook, Lexicon and writing documents. Repaired workflows provide loading and toast feedback without allowing stale AI responses to notify.

## Backup and recovery

Open **Operations → Backup & restore** (`/backup`). Choose **Download full backup** to save a private JSON archive. The existing Export screen also links here and now correctly labels its older quotation export **Legacy Notebook**.

To restore, select a full-backup JSON file, choose **Validate and preview**, inspect the collection counts and warnings, then acknowledge **I understand this adds new copies and does not replace existing data**. Only then does **Restore as new copies** become available. The selected payload is bound to the preview checksum; changing the file invalidates its preview and acknowledgement.

Restore inserts new copies in one transaction and never deletes or replaces current records. Repeating a restore creates another set of copies. Database integer IDs are reassigned. UUIDs and Zettelkasten IDs are retained when globally available and remapped on collision. Relationships are rewritten to the imported records rather than connected to unrelated existing IDs. Existing dashboard preferences and conflicting feature flags are kept, with skips shown in preview and final notices.

The archive includes all 20 source collections: taxonomy areas/categories; legacy Notebook and Lexicon; documents; semantic links; tags and entry-tag mappings; import/export histories; Goals, Projects, Tasks and Ideas; Books; Commonplace boards, columns and cards; feature flags; dashboard layout preferences. It preserves archived state, timestamps, structured content and metadata. Authentication, user identities, secrets and the derived search index are excluded. Ownership is assigned from the signed-in account, not from the file.

Limits are **20 MiB of UTF-8 JSON** and **25,000 aggregate source rows**. Exports use 500-row keyset pages and fail rather than truncate. Validation rejects unsupported versions, unexpected fields, invalid scalar values, malformed identifiers and dangling explicit relationships. Existing dangling category, board or Action anchors make export fail clearly instead of producing an unrestorable file.

Attachment URLs remain in records, but external file bytes are not embedded. Browser-local settings are outside this server backup. The JSON is unencrypted: keep it in private storage or encrypt it yourself. The checksum checks the exact payload; it is not an authenticity signature.

## Highest-priority remaining roadmap feature

**Projects/Tasks knowledge references** was selected ahead of saved synthesis, region drill-downs and Editorial Hub. Its first increment is implemented at `/projects`, `/projects/:id`, `/tasks` and `/tasks/:id`.

Saved Project and Task views provide a guided reference editor for Notebook passages, Lexicon terms and documents. References can be searched, added, removed, cleared and saved separately from the record form. Opening a document reference selects its exact record with `/documents?documentId=ID`. Unavailable references have an explicit state. Replacing unsupported legacy reference data requires an acknowledgement.

Every reference and Action/category/project anchor is checked against the signed-in owner. Task reassignment updates the canonical `projectId` and legacy anchor together. Reachable forms now use correct Date/null payloads, support explicit clearing and reset completion timestamps on reopening. Project deletion detaches only owned Task and Goal anchors. Dirty edits survive reloads; deletions require confirmation.

This is a bounded first increment. The broader Ideas → Goals → Projects → Tasks chain, progress views and relationship expansion beyond the three supported knowledge modules remain unfinished. Saved AI syntheses, region/category drill-downs and Editorial Hub are unchanged.

## Interaction feedback

InsightPanel and SynthesisTray now provide current-request-only loading, success and error toasts. Selection changes, superseding requests and unmounts dismiss obsolete loading feedback; stale responses cannot notify or dismiss a newer request's toast. Their existing request identity and generation guards remain intact.

Deduplication has explicit scan/resolution feedback, per-group pending locks, protected retries and disabled controls during submission. RecordLinks uses inline loading, retry and unavailable states without noisy automatic-query toasts. Backup, selective exports and Action workflows have accessible busy states and success/error messages. Spinners respect reduced motion. The expanded and collapsed sidebar now scrolls so added Operations entries do not hide existing tools.

## Final verification

- `pnpm test`: **639 tests passed across 54 files**.
- `pnpm check`: passed.
- `pnpm build`: passed; existing non-blocking large-chunk warnings remain.
- `pnpm check:bundle`: passed with 21 lazy route declarations/imports. The initial entry is 543,752 bytes.
- `git diff --check`: passed.
- Backup service: 48 focused tests cover complete collection round trips, ownership isolation, identifiers, relationships, validation, limits, collisions and rollback.
- Desktop/mobile browser fixtures: 14 checks passed at 1440×1000 and 390×844, with **79 intercepted API requests**, two synthetic restores, zero page errors and no horizontal overflow. Checks cover download, preview/confirmation, version rejection, source navigation, reference save/clear and sidebar keyboard reachability.

Verification used mocked databases and intercepted browser API responses. It did not restore, mutate or inspect live account records, call a live AI model, change the schema or apply a migration. Platform metadata and credentials were left untouched. The saved checkpoint is the delivery artifact; production deployment identity is separate.

Browser evidence: [results JSON](/home/ubuntu/reports/pkm-backup-action-ui/results.json), [desktop backup preview](/home/ubuntu/reports/pkm-backup-action-ui/desktop-backup-preview.png), [mobile backup preview](/home/ubuntu/reports/pkm-backup-action-ui/mobile-backup-preview.png), and [mobile Task references](/home/ubuntu/reports/pkm-backup-action-ui/mobile-task-references.png).
