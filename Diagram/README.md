# ArchTime diagrams

One folder per diagram, numbered in report order. Each folder holds the editable source (.drawio)
and the rendered .png used in the reports.

| Folder | Content | Source |
|---|---|---|
| 01_Context_Diagram | Context diagram: system as a circle, external entities as rectangles, labelled data flows, black and white (includes the MoMo / VNPay payment gateway) | draw.io |
| 02_Use_Case_Diagram | 7 pages: actor generalization (0) and use cases by actor group (a – f) with «include» / «extend» | draw.io |
| 03_Screen_Flow | Screen flow | draw.io |
| 04_ERD | ERD at three levels: conceptual (4_ERD_Conceptual), logical (4_ERD_Logical, normalised) and physical (4_ERD: MongoDB collections, whole model + parts a, b, c, d) | draw.io |
| 05_System_Architecture | UML deployment diagram: «device» / «execution environment» nodes, «artifact», protocols | draw.io |
| 06_Package_Diagram | Back-end and front-end packages (2 pages) | draw.io |
| 07_Class_Diagram | Class diagram per feature FE-01 … FE-13 (7_Class_Diagram.drawio) and FE-14 … FE-16 (7_Class_Diagram_FE-14_16.drawio): visibility, typed members from the code, associations with multiplicities; {design} = not implemented yet | draw.io |
| 08_Sequence_Overview | Overall sequence diagram | draw.io |
| 09_Sequence_Diagrams | One sequence diagram per use case UC-01 … UC-44: "sd" frame, ": Class" lifelines, COMET stereotypes | draw.io |
| 10_Project_Process | Project process (sprints) | draw.io |
| 11_State_Machines | State machines SM-01 … SM-12, transitions as event [guard] / action | draw.io |
| 12_Activity_Diagrams | Business workflows WF-01 … WF-09, merge nodes where alternative flows meet | draw.io |
| 13_Diagram_Notes | Text notes that go with the diagrams | Markdown |
| 14_Conceptual_System_Diagram | Conceptual view: functional areas (collect → understand → curate → learn) around the knowledge base | draw.io |
| _backup | Earlier versions, by date | |

Generators for the draw.io files are in `../_doc_generator/dio` (`diagrams.py`, `seqs.py`, `erd2.py`, `activities.py`, `states.py`, `architecture.py`, `conceptual.py`, `erd_models.py` with `erd_conceptual.mmd` and `erd_logical.mmd`, `iteration2.py`, `iteration3.py` for the Review 2 commitment: FE-14 – FE-16, UC-30 per project, SM-09 – SM-12, WF-07 – WF-09);
`render.mjs` renders a .drawio file to PNG.

SWD392 notation (06/11/2026): `python build_all.py <stage> "<this folder>"` runs every generator and copies 01, 02, 05, 07, 08, 09, 11 and 12 here (ERD, screen flow, process and conceptual diagram are not touched); then render each folder with `render.mjs`. `usecases.py` draws the use case pages, `uml_class.py` the class diagrams from `ts_model.json`, which `node ts_model.cjs <BE folder> ts_model.json` extracts from the back-end code with the TypeScript compiler. Lifeline stereotypes are mapped in `dio.py` (`comet_object`).

The earlier Mermaid sources of 05 and 11 are kept in `_backup/2026-10-31_mermaid`.
The versions of 01, 02 and 05 reviewed at Review 2 are kept in `_backup/2026-11-02_review2_feedback`.
The versions before the Review 2 commitment (06/11/2026) of 01 – 05 are kept in `_backup/2026-11-06_commitment`.
The versions before the SWD392 notation redraw (06/11/2026), with their generators, are kept in `_backup/2026-11-06_swd392`.

**06/11/2026 — FE-17 Plans, AI Credit & Payments (MoMo, VNPay):** context, use case (page g), screen flow, ERDs (page e of 4_ERD), deployment, class diagram FE-17, sequences UC-45 – UC-49, SM-13 Payment, SM-14 Subscription and WF-10 were added or redrawn by `_doc_generator/dio/billing.py` and the generators it reuses. Previous versions are in `_backup/2026-11-06_billing`.

**11/11/2026 — notation pass:** every state machine ends in a final state (SM-09 – SM-13 had states without an exit); no class without a relationship (middlewares linked to the controllers they guard, `ConformanceFinding`, `Metrics use cases`); `orgScope`, which is not in the code, replaced by `ProjectAccessPolicy` (class FE-11, package diagram, UC-30, UC-31); package diagram follows `BE/src` (application services, domain mentor / onboarding / evaluation); deployment shows Node.js 24 LTS as Report 4 §1.6.2; use case pages leave room for the «include» / «extend» arrows; WF-01 no longer has an action with two outgoing flows. `_scratch/lint_dio.py <stage>` checks these rules (0 issues). Previous versions are in `_backup/2026-11-11_notation`. The figures inside Reports 3 and 4 still show the previous versions.

**11/11/2026 — BM03 changes 10–12 (accepted):** WF-08 (automatic check after every fetch, commit convention, notification, architecture change request that moves the baseline), WF-04 (diagram confirmed at a baseline commit), SM-11 (commit-convention findings, notification, baseline moved on accept), class FE-15 (`commitConvention.ts`, `FindingNotifier`, `ConfirmedDiagram.baselineCommit`, finding type) and sequence UC-40 were redrawn. Previous versions are in `_backup/2026-11-11_changes_10-12`.

**30/11/2026 — report v2, D-tasks of Phan_cong_hoan_thien_report.xlsx (Đức):** new files next to the old ones, which are kept: `01_Context_Diagram/D-01_Context_Diagram` (adds payOS, Issue Tracker (Jira Cloud) and Guest; every arrow names data), `12_Activity_Diagrams/D-06_WF-05_Onboard_Newcomer` (swimlanes, BR on every guard, relearning a step), `03_Screen_Flow/D-10_Screen_Flow` (UI-xx codes, new UI-48 – UI-55), `15_Algorithm_Flowcharts/D-23_Algorithm_Flowcharts` (new folder: clustering and anchoring, blocks numbered as the pseudocode) and `02_Use_Case_Diagram/D-32_Use_Case_by_Subsystem` (4 pages: Analysis, Collaboration, Onboarding, Administration & Billing). Text for the reports (D-01 data-flow table, WF-05 explanation, new UI codes, pseudocode) is in `13_Diagram_Notes/report-v2-d-tasks.md`; generators in `_src_report_v2/` (`node <script>.js`, needs draw.io desktop for the PNG). All nine pages are also in one file, `D-tasks_Report_v2_All.drawio` (one tab per page, report order; rebuilt by `node _src_report_v2/merge_all.js`). Edit the per-diagram files: the combined file is a copy for reviewing.
