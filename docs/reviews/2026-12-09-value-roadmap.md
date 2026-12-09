Build versioned, lossless backup/restore before adding new workspaces. The export labelled Commonplace exports legacy notebook records, while bulk import cannot restore Commonplace boards or documents. Protecting accumulated knowledge is the highest-value addition. First clear the ownership and release-safety blockers below. [1] [2] [3]

# Devasophy PKM value roadmap — 9 December 2026

Manus AI

## Current features worth preserving

Commonplace provides eight typed cards, movable columns, saved board copies, search, editing and explicit AI actions. Capture currently enables or opens Commonplace rather than opening a new-card form. Library offers facets, region/source/date filters, sorting and reader selection. It reads only the default board; stars are session-only, and opening a result loses its identity. Lexicon provides term CRUD and categories. Glossary reads Lexicon through heuristic themes/DIKW; Commonplace glossary cards remain separate records. [4] [5] [6] [7]

Writing Studio supports Markdown documents, project/folder/status organization, explicit saves and legacy knowledge references. Goals and Ideas are authenticated, registered routes. Ideas includes lifecycle metadata, goal anchoring and knowledge-reference selection. Projects and Tasks have schemas and protected CRUD, but their list/detail pages are unregistered code. Their linked-entry fields are absent from API inputs. [8] [9] [10]

Home has live metrics, recent work, account-persisted panel ordering, classification counts, accumulation charts and six region shortcuts. Its Node Atlas is a module-level preview. Atlas navigation opens Search; the separate random-edge prototype is outside the active client root. Search is authenticated but narrow, ignores module filters and produces non-navigable results. Taxonomy areas expand; category buttons are inert. [8] [11] [12] [13]

Private, server-side, on-demand insights and synthesis load owner-scoped saved records. Synthesis accepts 2–8 distinct sources; its global tray survives route changes. Selections and outputs remain in client memory. Source badges identify records without opening evidence excerpts. Preserve lazy routes, loading announcements, responsive Library views, native controls, reorder alternatives and existing reduced-motion support. [9] [14] [15] [16]

## The exact six paused roadmap items

The roadmap remains paused. These are the requested six items, not the older IDs/Goals phase plan. [17]

1. **Direction and backlinks — implemented and regression-tested in the current preview.** The new record-links API returns both perspectives from one stored edge. Presets have inverse labels; custom relationships keep their original label and explicit direction. Creation validates owned endpoints. The existing outgoing list API remains compatible. [2] [18] [25]

2. **Reusable links UI — implemented and regression-tested.** `RecordLinks` appears in Notebook, Lexicon and Writing Studio record views, with loading, error, empty and unavailable-source states. Document references now open `/documents?documentId=ID`; the view selects the requested record. Broader Commonplace and Action-layer coverage remains future work. [19] [25]

3. **Projects/Tasks knowledge references — unfinished.** Schema fields and orphan detail scaffolding exist. Registered routes, reference pickers and CRUD reference contracts are missing. Older completion claims overstate delivery. Evidence: `schema.ts:278,305`; `App.tsx:83–96`; `routers.ts:831–943`. [8] [9] [10]

4. **Saved AI synthesis — absent.** Protected synthesis works in source, but no save/reopen/export flow exists. Non-persistence was explicit first-release scope. A historical “persistent” claim conflicts with that design. Evidence: `SynthesisContext.tsx:29–63`; synthesis design `:5–17`. [15] [20]

5. **Region drill-downs — planned.** Foundations/Core, Practice/Atelier, Memory/Archives, Relations/Network, Flux/Drafts and Sources/Canon open general workspaces without region context. Evidence: `Home.tsx:339–345,475`. [11]

6. **Editorial Hub — planned.** Shell copy says “Editorial workspace,” but no dedicated route/page or deployed guide collection is established. Guide proposals exist in documentation. Evidence: `DashboardLayout.tsx:391–394`; content-gap report `:63–80`. [8] [16] [21]

## Fixes required before expansion

Project status filtering previously replaced the ownership predicate. The current fix combines both conditions and passes an ownership-isolation regression. Ownership/existence validation for goal/project anchor IDs remains a separate high-priority improvement. Production disclosure was not tested. [2] [9] [25]

High-priority usability: restore browser zoom and sidebar scrolling. Add named navigation links, current-page semantics, a skip link and a named search action. Fix small-text contrast without changing accent taxonomy. Review credential-bearing deployment metadata through platform-managed secret handling; do not distribute raw configuration snapshots. This task preserved platform-generated configuration and did not rotate credentials. [16] [22]

P2 correctness: persist category edits and explicit clearing of anchors, dates, tags, summaries and references. Repair detail date payloads and Task project reassignment. Preserve Library record/board identity, fix book/article previews, make stars persistent and decide archived-record handling. Preserve stored DIKW separately from suggestions and apply glossary-pink consistently. [5] [6] [7] [9]

All nine reviewed defects have current fixes with regression coverage. Merges are cumulative and transactional, protect the canonical, remap semantic/tag/typed action references and preserve conflicting Commonplace payloads in metadata. The AI preparation manifest represents every selected source. Obsolete successes/errors are ignored in both SynthesisTray and InsightPanel, and whitespace-only analytical output is rejected. InsightPanel explicitly identifies saved-record analysis. Malformed legacy references and free-text citations are not automatically rewritten. [14] [23] [25]

## Top eight additions

Effort is relative: small means a focused UI/API change; medium spans contracts and tests; large adds persistent models or multiple workflows. Impact is a product judgment, not measured usage.

1. **Lossless backup/restore.** Impact: very high; effort: large. Dependencies: versioned schema and ownership-safe import. Acceptance: export/reimport preserves boards, cards, documents, IDs, taxonomy, relationships and archived state; malformed imports fail without partial loss.

2. **Navigable cross-collection search.** Impact: very high; effort: medium–large. Dependencies: owned record destinations and bounded queries. Acceptance: filters work; Commonplace, Ideas and Books participate; author/tag/body cases pass; results retain IDs and open exact records with retry/pagination.

3. **Immediate capture and cross-board Library.** Impact: high; effort: medium. Dependencies: board identity and bounded retrieval. Acceptance: Capture opens a new-card workflow; all boards are retrievable; stars persist; previews include notes/abstracts; reopening preserves selection.

4. **Broader directional relationship coverage.** Impact: high; effort: medium. The shared surface is now implemented for Notebook, Lexicon and documents. Extend typed endpoints to Commonplace and the Action layer. Acceptance: inverse labels and both directions work without duplicate stored edges or cross-user endpoints.

5. **Reachable Action chain and references.** Impact: high; effort: large. Dependencies: routes, nullable updates and owned reference contracts. Acceptance: Ideas→Goals→Projects→Tasks is navigable, shows progress and supports saved-reference opening, reassignment and real CRUD tests. Kanban/dependencies remain separate unfinished work.

6. **Saved synthesis with evidence.** Impact: high; effort: large. Dependencies: verified AI repairs and provenance storage. Acceptance: explicit user-approved save/reopen/export retains generation time, source revisions and excerpts; citations open evidence; reviewed promotion creates records or links without losing provenance.

7. **Region/category drill-downs.** Impact: medium–high; effort: medium. Dependencies: cross-collection retrieval and agreed mappings. Acceptance: shortcuts pass context; counts reconcile with results; taxonomy categories navigate; conceptual regions remain overlays rather than duplicate storage.

8. **Editorial Hub.** Impact: medium; effort: medium–large. Dependencies: region retrieval, source navigation and editorial scope. Acceptance: dedicated route provides curated methodology guides and source-linked writing; public content never exposes private records.

## Proposed next increments after the roadmap resumes

1. Publish the verified repair checkpoint when ready, then address remaining anchor-ownership and accessibility blockers. Record the released commit and verify production separately.
2. Ship backup/restore with round-trip tests and correct portability labels. Then deliver immediate capture, identity-preserving Library and bounded search.
3. Extend the shared relationship UI. Register and complete Action workflows with ownership-safe reference editing and route-level regression tests.
4. Add explicit saved synthesis and navigable evidence. Keep generated links and learning questions subject to user review.
5. Add region/category destinations, then Editorial Hub. Measure response sizes, DOM sizes and filtered-list traces before choosing pagination or virtualization.

Keep private records private. Preserve quotes yellow, books green, articles orange, glossary pink and lists violet. Allow same-module-only merges; retain canonical protection and reference remapping. AI remains explicit, private and server-side, with synthesis limited to 2–8 sources. [9] [23] [24]

## Verification limits

All six independent source audits completed. Integrated verification passed 486 tests across 43 files, TypeScript, the production build and the bundle guard. Browser fixtures checked three changed record routes on desktop and mobile without live application API access. Public production and preview sign-in pages were reachable; private live contents and deployment identity were not inspected. No new publishing occurred. Performance concerns are unmeasured hypotheses; the build retains large-chunk warnings. [25]

## References

[1]: /home/ubuntu/devasophy-pkm/client/src/pages/Export.tsx "Export, lines 8–145 and 265–267"
[2]: /home/ubuntu/devasophy-pkm/server/db.ts "Database baseline 5ff597e4: exports, links, search, ownership and snapshots"
[3]: /home/ubuntu/devasophy-pkm/client/src/pages/BulkImport.tsx "Legacy bulk importer, lines 22–23 and 82–91"
[4]: /home/ubuntu/devasophy-pkm/client/src/pages/Commonplace.tsx "Commonplace persistence, editing, AI and capture workspace"
[5]: /home/ubuntu/devasophy-pkm/client/src/pages/Library.tsx "Library scope, filters, stars and opening behavior"
[6]: /home/ubuntu/devasophy-pkm/client/src/lib/commonplace.ts "Content colors and previews, lines 33–110"
[7]: /home/ubuntu/devasophy-pkm/client/src/pages/Glossary.tsx "Glossary heuristic themes and DIKW, lines 92–111"
[8]: /home/ubuntu/devasophy-pkm/client/src/App.tsx "Registered routes and global tray, lines 34–165"
[9]: /home/ubuntu/devasophy-pkm/server/routers.ts "Protected AI and Action CRUD contracts"
[10]: /home/ubuntu/devasophy-pkm/drizzle/schema.ts "Action schemas and reference fields, lines 241–338"
[11]: /home/ubuntu/devasophy-pkm/client/src/pages/Home.tsx "Atlas, capture, ordering and region destinations"
[12]: /home/ubuntu/devasophy-pkm/client/src/pages/Search.tsx "Search UI and discarded result identities, lines 32–159"
[13]: /home/ubuntu/devasophy-pkm/client/src/components/TaxonomySidebar.tsx "Expandable taxonomy and inert categories"
[14]: /home/ubuntu/devasophy-pkm/client/src/components/InsightPanel.tsx "Insight state, stale-response risk and display-only output"
[15]: /home/ubuntu/devasophy-pkm/client/src/contexts/SynthesisContext.tsx "Session-only synthesis selection and results"
[16]: /home/ubuntu/devasophy-pkm/client/src/components/DashboardLayout.tsx "Shell navigation, scrolling and editorial label"
[17]: /home/ubuntu/devasophy-pkm/docs/plans/2026-11-17-homepage-seo.md "Roadmap paused, line 38"
[18]: /home/ubuntu/devasophy-pkm/shared/linkSemantics.ts "Directional presets, lines 20–69"
[19]: /home/ubuntu/devasophy-pkm/client/src/components/RecordLinks.tsx "Reusable incoming and outgoing record-links UI"
[20]: /home/ubuntu/devasophy-pkm/docs/plans/2026-08-25-multi-record-synthesis-design.md "Explicit non-persistent first-release scope"
[21]: /home/ubuntu/devasophy-pkm/docs/content_gap_analysis_report.md "Editorial guide proposals, lines 63–80"
[22]: /home/ubuntu/reports/devasophy-pkm-review-fixes-2026-12-09.md "Repair verification and configuration-handling limits"
[23]: /home/ubuntu/devasophy-pkm/docs/plans/2026-12-09-review-fixes.md "All-nine repair scope and unfinished verification gate"
[24]: /home/ubuntu/devasophy-pkm/client/src/index.css "Required content-color tokens, lines 97–101"
[25]: /home/ubuntu/reports/devasophy-pkm-review-fixes-2026-12-09.md "Implemented fixes and fresh integration verification"
