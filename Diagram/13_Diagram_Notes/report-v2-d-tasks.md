# Report v2 diagrams: Đức's D-tasks (30/11/2026)

Text that goes with the diagrams drawn for `Phan_cong_hoan_thien_report.xlsx`. Everything was checked against the code
on `feat/learning-reopen-and-fixes` (Develop @ 9bf41d2 + 3 commits). Labels are English, as in the reports.

| ID | Report place | Source (.drawio) | Image(s) |
|---|---|---|---|
| D-01 | R1 §3, R3 §1 Figure 1 | `01_Context_Diagram/D-01_Context_Diagram.drawio` | `D-01_Context_Diagram.png` |
| D-06 | R3 §4.1 WF-05 | `12_Activity_Diagrams/D-06_WF-05_Onboard_Newcomer.drawio` | `D-06_WF-05_Onboard_Newcomer.png` |
| D-10 | R3 §5 Figure 3 | `03_Screen_Flow/D-10_Screen_Flow.drawio` | `D-10_Screen_Flow.png` |
| D-23 | R4 §3.3 | `15_Algorithm_Flowcharts/D-23_Algorithm_Flowcharts.drawio` (2 pages) | `D-23_Flowchart_1_Clustering.png`, `D-23_Flowchart_2_Anchoring.png` |
| D-32 | R3 §4.2 (after Figure 2) | `02_Use_Case_Diagram/D-32_Use_Case_by_Subsystem.drawio` (4 pages) | `D-32_a_Analysis.png`, `D-32_b_Collaboration.png`, `D-32_c_Onboarding.png`, `D-32_d_Administration_and_Billing.png` |

The previous versions (`1_Context_Diagram`, `WF-05_Learning_Path`, `3_Screen_Flow`, `2_Use_Case_Diagram`) are left
untouched. The PNGs are exported by draw.io desktop at 2× on white. The generators that wrote the .drawio files are in
`_src_report_v2/` (`node d01_context.js` etc.). After an edit by hand in draw.io, export again with
File → Export as → PNG, zoom 200 %, border 20.

## D-01 Context diagram: data flows (one row per arrow; D-11 must match these rows)

| External entity | Into ArchTime | Out of ArchTime |
|---|---|---|
| Guest | sign-up details, credentials, e-mail verification code | access and refresh tokens |
| Member (Newcomer) | questions, step completions, check-question answers, change proposals | architecture maps, history, evidence, labelled answers, own learning progress |
| Project Maintainer (Mentor) | repository URLs and tokens, Jira export files, diagram, rules, ADRs, paths, finding decisions | mining progress, findings, learner progress, reports, agent tokens (shown once) |
| Organization Owner | organization, invitations, repository credentials, plan and seat orders | onboarding progress, AI cost report, plan and AI credit balance |
| System Administrator | user and organization status, settings, AI models, plan prices | mining jobs, audit log, AI usage and metrics, payments |
| Git Hosting Service (GitHub, GitLab, Bitbucket) | commit history, source files | repository URL, access token (HTTP header) |
| GitHub OAuth | GitHub profile, verified e-mail | authorization code, PKCE verifier |
| Issue Tracker (Jira Cloud) | issues, sprints, story points | account e-mail, API token, JQL query |
| AI Model Provider (Claude, Gemini, OpenAI-compatible) | component names and roles, file moves, labelled answers, finding explanations | file paths, import graph, commit summaries, questions, findings (never source code) |
| Payment Gateway (MoMo, VNPay, payOS) | signed payment result (IPN, webhook, return page) | signed payment order (order id, amount, return URL) |
| E-mail Service (SMTP) | — | verification and reset codes, invitations, finding alerts, payment receipts |
| AI Coding Agent | project token, file path or task key | component, allowed and forbidden dependencies, ADRs, commit convention (no source code) |

Changes from the old Figure 1: payOS added to the gateway (`infrastructure/billing/gateways.ts`, `PayosGateway`);
Issue Tracker (Jira Cloud) and Guest added; "Developer / Analyst" renamed Member (Newcomer) as in R3 §2; the three
arrows that named an action ("clone / fetch request", "authorization request", "context request") now name the data.

## D-11 R3 §6 External Interfaces (replaces the table; one row per external system of D-01)

Each row carries the same system name and the same data as its two arrows in Figure 1. The previous table had two AI
rows, two payment rows, no payOS and a row for the Jira export file; they are merged or moved as said below the table.

| System / device | Interface type | Data exchanged | Direction | Notes |
|---|---|---|---|---|
| Git Hosting Service (GitHub, GitLab, Bitbucket) | Git over HTTPS (clone, fetch) | Out: repository URL, access token (HTTP header). In: commit history, source files | Both; read-only on the host | MiningService; the token is never in the clone URL, on disk or in messages (BR-15) |
| GitHub OAuth | OAuth 2.0 authorization code with PKCE; GitHub REST API | Out: authorization code, PKCE verifier. In: GitHub profile, verified e-mail | Both | Optional; GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET; GitHubIdentityService |
| Issue Tracker (Jira Cloud) | HTTPS REST API v3, Basic auth (account e-mail + API token) | Out: account e-mail, API token, JQL query (GET /rest/api/3/myself, GET /rest/api/3/field, POST /rest/api/3/search/jql). In: issues, sprints, story points | Both; read-only on Jira | Only *.atlassian.net sites; token stored encrypted (AES-256-GCM); runs when a maintainer synchronises; JiraCloudClient |
| AI Model Provider (Claude, Gemini, OpenAI-compatible) | HTTPS REST: Anthropic Messages API; OpenAI-compatible chat completions (Gemini, Ollama, vLLM, …) | Out: file paths, import graph, commit summaries, questions, findings — never source code. In: component names and roles, file moves, labelled answers, finding explanations | Both | Models registered by an administrator, keys encrypted (BR-14); ClaudeClient, OpenAiCompatibleClient |
| Payment Gateway (MoMo, VNPay, payOS) | HTTPS: MoMo Payment Gateway v2 (HMAC-SHA256); VNPay 2.1.0 redirect and query API (HMAC-SHA512); payOS v2 payment requests (HMAC-SHA256 checksum) | Out: signed payment order (order id, amount, return URL). In: signed payment result (MoMo IPN, VNPay IPN or signed return page, payOS webhook) | Both | Sandbox during the capstone (C-04); an order is applied once, only on a valid signature; the reconciliation job asks the gateway about pending orders every BILLING_RECONCILE_MINUTES (5); infrastructure/billing/gateways.ts |
| E-mail Service (SMTP) | SMTP (Nodemailer) | Out: verification and reset codes, invitations, finding alerts, payment receipts | ArchTime → server | SMTP_HOST, SMTP_USER, SMTP_PASS; NodemailerEmailService |
| AI Coding Agent | HTTPS REST /api/agent, Bearer project token | In: project token, file path or task key. Out: component, allowed and forbidden dependencies, ADRs, commit convention — no source code | Both; read-only | Token scoped to one project, revocable, at most 90 days (BR-30, BR-31); UC-42, UC-43 |

Below the table: "The Jira export file (JSON in the Jira issue-search format, a bare issue array or a board export, up to
20 MB) is not an external interface: a Project Maintainer uploads it (Figure 1, Project Maintainer → ArchTime). The
web client talks to the same REST API over HTTPS/JSON with Bearer JWTs; the contract is served as OpenAPI at
/api-docs." The last paragraph of the old §6 (the one listing Git hosting, GitHub OAuth, SMTP and AI providers) repeats
the table and can be deleted.

## D-06 WF-05 Onboard a newcomer with a learning path: text for R3 §4.1

A mentor (a project maintainer) starts the workflow by composing a learning path of ordered steps — a component, a
commit or its evidence, a design decision or a check question — and ends it when every newcomer the path was given to
has finished it and the mentor has reviewed their progress. ArchTime saves a step only if it points to something the
workspace has and pins it to its anchor commit (BR-19); it publishes a path only when it was saved from the current
revision (BR-11) and has at least one step, and it assigns a published path only to active project members (BR-19).
A newcomer sees only their own paths and progress; a check question is done only when it is answered right, and a done
step can be marked not done to learn it again, keeping the earlier attempts. The important exception is a step whose
anchor commit has left the history or whose component or ADR was removed or changed: it is flagged missing or
outdated (MSG19) for the mentor to update. Entity: SM-06 Onboarding path, draft → published.

Code: `OnboardingPathUseCases` (create, update, assign, progress), `OnboardingLearningUseCases` (view, complete,
reopen, answer), `domain/onboarding/stepRevision.ts` (current / outdated / missing).

## D-10 Screen flow: screen numbers to add to R3 §5 (T-18)

UI-01 – UI-47 keep their R3 numbers. Screens that exist in `FE/src/App.tsx` but not in R3 §5:

| UI ID | Screen | Route | Feature | Actor |
|---|---|---|---|---|
| UI-48 | Plans & Billing ★ | /billing (and the Plan tab of an organization) | FE-17 | User, Organization Owner |
| UI-49 | Payment Result ★ | /billing/result | FE-17 | User, Organization Owner |
| UI-50 | Plans & Payments ★ (administrator) | /system-administrator/billing | FE-17 | System Administrator |
| UI-51 | Notifications ★ (bell panel) | header | FE-15, FE-11 | User |
| UI-52 | Accept Invitation | /invitations/accept | FE-02, FE-11 | Guest, User |
| UI-53 | My Work ★ | /my-work | FE-11, FE-12 | User |
| UI-54 | Settings ★ (language, theme) | /settings | FE-13 | User |
| UI-55 | Propose a Change | /propose-change | FE-08 | Member (Newcomer) |

As built: UI-11 Architecture History is part of UI-14 Compare (/history redirects); UI-17 and UI-25 are the same
Evolution Reports page (/reports); UI-35 – UI-37 are the Learning screens (/learning tabs, the path page, the path
editor and the progress dialog); UI-38 – UI-43 are /organizations and the tabs of /organizations/:orgId; the payment
sandbox page /billing/simulator is a test aid and not drawn.

## D-23 Pseudocode for R4 §3.3 (line numbers match the flowchart blocks)

Replace the template leftover "Algorithm 1: FindPossibleDuplicates" in R4 §3.3 with the two algorithms below.

```
Algorithm 1  ClusterSnapshot(S, kmin = 8, kmax = 15, smin = 2, α = 0.5)
Input : snapshot graph S = (files F, import edges E)
Output: components P (each with at least smin files), unassigned files U
eff(P)  = number of groups of P with at least smin files
dist(P) = kmin − eff(P) if eff(P) < kmin; eff(P) − kmax if eff(P) > kmax; else 0

 1  if |F| = 0 then fail "no source files to group"
 2  if |F| > 20,000 then fail "grouping is limited to 20,000 files"
 3  G ← undirected graph on F; w(u,v) ← n(u,v) / √(deg(u) · deg(v))
 4  for each folder d: add a hub node h_d and link every file of d to h_d with weight α
 5  P ← Fold(Louvain(G, γ = 1), smin)     ▷ Fold: a group under smin joins its most connected neighbour
 6  if eff(P) < kmin then
 7      for γ in (1.4, 2, 3, 5, 8) do P' ← Fold(Louvain(G, γ), smin)
 8          if dist(P') < dist(P) then P ← P'
 9          if dist(P) = 0 then break
10  while eff(P) > kmax do
11      g ← smallest group that has a connected neighbour; if none then break
12      merge g into the neighbour it is most connected to
13  unsplittable ← ∅; giant ← max(2 · smin, ⌈|F| / 4⌉)
14  loop  t ← largest group with ≥ 2 · smin files that is not in unsplittable
15      if t = none or eff(P) ≥ kmax or (eff(P) ≥ kmin and |t| ≤ giant) then exit loop
16      Q ← Split(t)          ▷ Louvain on the subgraph of t, γ ∈ (1.5, 2, 3, 5, 8); stragglers join the closest part
17      if |Q| < 2 or eff(P) − 1 + |Q| > kmax then unsplittable ← unsplittable ∪ {t}
18      else replace t by Q in P
19  U ← files of groups smaller than smin; P ← the other groups without hub nodes, largest first
20  if P = ∅ then fail "no analyzable source files"
21  return (P, U)
```

Invalid input: lines 1, 2 and 20 (ArchitectureService.prepare answers 400 with the message). Determinism: nodes and
groups are visited in a fixed order and there is no random step, so the same graph always gives the same grouping
(tested). Complexity: one Louvain pass is close to linear in |E| on sparse graphs (Blondel et al., 2008); lines 5–9 run
at most six passes on G, line 16 one pass per split on a subgraph, and the loops of lines 10–12 and 14–18 end after at
most |F| iterations.

```
Algorithm 2  Anchor(Aprev, C, E, τ = 0.02)
Input : components Aprev of the previous milestone, components C of this milestone clustered on its own, import edges E
Output: the components kept for this milestone and whether they are "anchored" or "fresh"

 1  owner[f] ← component of f in Aprev, for every file f of C that already existed
 2  N ← neighbours of every file of C (undirected; self-loops ignored)
 3  pending ← files of C without an owner; round ← 0
 4  while pending ≠ ∅ and round < 10 do
 5      every pending file votes for the owner most of its placed neighbours have (ties: smallest id)
 6      if no file got a vote then break
 7      give the voted files their owner; remove them from pending; round ← round + 1
 8  every file still pending keeps its component of C, as a new component
 9  A ← components built from owner (names kept from Aprev, new ones from C)
10  QA ← modularity(E, A); QC ← modularity(E, C)
11  if QC > QA + τ
12      then return C   ("fresh": the architecture really changed)
13      else return A   ("anchored")
```

AnchorSequence keeps the grouping of the first milestone and runs Anchor on each later one with the previous result.
Complexity O(10 · |E| + |F|) per milestone; modularity is Newman's, over distinct undirected edges.

## D-32 Use cases per subsystem

| Subsystem | Use cases | Actors |
|---|---|---|
| Analysis | UC-04, UC-07 – UC-16, UC-21, UC-22 | User, Member, Viewer ★, Project Maintainer, AI Model Provider, Git Hosting Service |
| Collaboration | UC-05, UC-06, UC-17 – UC-20, UC-36 – UC-44 | Project Maintainer, Member, E-mail Service, Issue Tracker, AI Model Provider, AI Coding Agent ★ |
| Onboarding | UC-32 – UC-34 (UC-16 shown for its «extend») | Project Maintainer, Organization Owner ★, Member, AI Model Provider |
| Administration & Billing | UC-01 – UC-03, UC-23 – UC-31, UC-35, UC-45 – UC-49 | Guest, User, Organization Owner ★, System Administrator, E-mail Service, GitHub OAuth, Payment Gateway, AI Model Provider |

UC-45 – UC-49 use the names of `09_Sequence_Diagrams` (View Plan & AI Credit, Upgrade or Renew Plan, Buy AI Credit,
Confirm Payment, Manage Plans & Payments); if D-08 renames them, rename them here too. UC-43 Generate Task Context Pack
is built (commit 81b19b4, on Develop since 28/11/2026), so R3 §4.2 must no longer call it "Not built" (T-15).

## Report text (T-tasks)

### T-15 Agent use case numbering (R3 §4.2, §4.3, R7)

The numbering is already the same in the code and in R3: UC-42 Get Architecture Context, UC-43 Generate Task Context
Pack, UC-44 Manage Agent Access Tokens (`AgentUseCases.ts`, `agent.routes.ts`, `FE/src/features/agent-access.ts`).
The Task Context Pack is built (commit 81b19b4, PR #88, 28/11/2026). Changes to make:

1. R3 §4.2: delete both TEAM notes about UC-43. Replace "every use case of Iteration 2 is Done except UC-43 Generate
   Task Context Pack, which is not built." with "every use case of Iteration 2 is Done (Develop @ 9bf41d2, 30/11/2026)."
2. R3 §4.2 acceptance table, UC-43: criteria "With a valid token, the pack lists the task (key, summary, status), the
   commits linked to it and, for each component they touched, its allowed and forbidden dependencies (with rule and
   reason) and ADRs, never source code; a missing key gives 400, a key that is no task of the token's workspace 404, an
   unconfirmed diagram 409." Status: **Done**.
3. R3 §4.3 FE-16 "Generate Task Context Pack": the trigger is `GET /api/agent/task-context?task=KEY` with the project
   token (R3 says `GET /api/agent/tasks/{key}/context`, which does not exist).
4. R7 §VIII "Requirements not yet delivered": UC-43 is delivered; remove it from that list.
5. Tests behind it: `BE/tests/agent-task-context.test.mjs` (UC-43-01 … UC-43-06) and `nfr-n07-n08.test.mjs` (N-08).

### T-14 Use case specifications of WF-04 and WF-05 (R3 §4.2, after UC-40)

UC-17 — Curate Component Diagram
Actors: Project Maintainer (also the Project Owner and, for organization projects, the Organization Owner)
Trigger: In Component Diagram the maintainer edits the diagram and clicks Save, then Confirm.
Pre-condition: The maintainer may write the project (BR-04). Confirm needs at least one component.
Main flow:
1. The page loads the workspace diagram and the revision it is at.
2. The maintainer adds, renames, merges or removes components (name, kind, responsibility), gives each component its path prefixes and draws the dependencies (source, target, protocol).
3. Save sends the diagram with the revision it was based on; the system checks the path prefixes (BR-27) and stores the diagram as the next revision (BR-11).
4. Confirm records who confirmed the diagram, when, and the baseline commit: the newest mined commit (BR-32).
5. The confirmed diagram is the reference for the conformance check (UC-40), the agent context (UC-42) and onboarding steps (UC-32).
Alternate / exception flow:
1. Someone saved the diagram since it was loaded: 409 with MSG11; nothing is overwritten (BR-11).
2. A path prefix is already used by another component: MSG24; nothing is saved (BR-27).
3. Confirm without any component: 400 "Add at least one component before confirming the diagram."
4. The diagram is confirmed and is edited directly: 409 DIAGRAM_LOCKED; the change goes through an architecture change request (UC-20), or the maintainer unconfirms the diagram first (BR-32). Path prefixes can be set without unconfirming.
5. A Member opens the page: 403 with MSG15.
Post-condition: The diagram is stored at a new revision; after Confirm it is confirmed at a baseline commit.

UC-18 — Manage Architecture Rules
Actors: Project Maintainer
Trigger: In Architecture Rules the maintainer creates, edits, enables / disables or deletes a rule, or clicks Evaluate.
Pre-condition: The maintainer may write the project (BR-04); the diagram has the components the rule names.
Main flow:
1. The page lists the rules of the workspace, with search.
2. The maintainer fills in name, source component, target component, constraint (forbidden or required), severity (error or warning), rationale and enabled, and saves.
3. The system stores the rule in the workspace.
4. Evaluate checks every enabled rule against the dependencies of the component diagram: a forbidden rule is broken when the dependency exists, a required rule when it is missing; disabled rules are skipped.
5. The page shows each broken rule with its dependency; the enabled rules are also used by the conformance check (UC-40) and given to coding agents (UC-42).
Alternate / exception flow:
1. Name, source or target missing: 400; a constraint other than forbidden or required: 400.
2. The rule was deleted meanwhile: 404.
3. A rule names a component that is not on the diagram: it is listed as unresolved and not evaluated.
4. A Member: 403 with MSG15.
Post-condition: The rules are stored; the evaluation lists the broken rules.

UC-19 — Record Design Decision
Actors: Project Maintainer
Trigger: In Design Decisions the maintainer clicks New decision, or edits a decision.
Pre-condition: The maintainer may write the project (BR-04).
Main flow:
1. The page lists the ADRs with a status filter and search.
2. The maintainer writes title, context, decision, alternatives, consequences and related components, chooses the status (Proposed by default) and the provenance: Recorded, written when the decision was made, or Reconstructed, written later from the history (BR-21); sources (commits or evidence of the workspace) may be cited.
3. The system checks that every cited source exists in the workspace, numbers the decision per project (ADR-n) and stores it.
4. A change of status (Proposed → Accepted → Deprecated) is added to the status history with who and when (SM-07).
5. The decision is shown in the reader view and can be exported as Markdown. It is learning material for newcomers and is not used as mentor evidence (BR-21).
Alternate / exception flow:
1. Title, context or decision missing: 400; an unknown status or provenance: 400.
2. A cited source is not in the workspace, or more than 20 are cited: 400 naming them.
3. The workspace changed while the decision was being saved: 409 with MSG11 (BR-11).
4. The decision was deleted meanwhile: 404.
Post-condition: The ADR is stored with its number, status history and provenance.

UC-20 — Review Approval Request
Actors: Project Maintainer (reviewer); Member (proposer)
Trigger: A member submits a proposal (Propose a change, or Approval Queue → Create proposal); a maintainer opens Approval Queue.
Pre-condition: The proposer can read the project; the reviewer is the Project Owner, a Maintainer or the Organization Owner (BR-12).
Main flow:
1. The proposer gives title, type (architecture change, rule exception, snapshot baseline, member invite), description, an optional commit and, for an architecture change, the proposed diagram; the request is stored as pending (SM-05).
2. The reviewer opens the pending list and the request, with the proposed components and dependencies.
3. The reviewer approves it, with an optional note.
4. For an architecture change the system replaces the diagram with the proposal, keeps the stored path prefixes of components the proposal sent without them, and confirms it at the commit named in the request or, without one, at the newest mined commit: the baseline moves (BR-32).
5. The request becomes approved with reviewer, time and note, and moves to the history.
Alternate / exception flow:
1. The reviewer rejects the request: a note is required; the request becomes rejected and the diagram is not changed.
2. The request is already approved or rejected: 400 with MSG12 (BR-12).
3. A proposal without a title, or an architecture change without components: 400.
4. A rejection without a note: 400.
5. A Member tries to approve or reject: 403 with MSG15.
Post-condition: The request is approved or rejected; an approved architecture change is the confirmed diagram at its new baseline.

UC-32 — Build & Assign Onboarding Path ★
Actors: Project Maintainer (mentor), Organization Owner
Trigger: Learning → Manage paths → New path (or a path to edit), then Assign.
Pre-condition: The mentor may write the project (BR-19); the components and ADRs the steps point to are in the workspace and the commits are mined.
Main flow:
1. The mentor gives a title, a description and ordered steps; a step is a component, a commit (and its evidence), an ADR or a check question (prompt, options, right answer, explanation).
2. The system checks that each step points to something the workspace has, pins it to its anchor commit and to a fingerprint of its component or ADR (BR-19), and saves the path as draft (SM-06).
3. The mentor publishes the path; the system checks that it was saved from the current revision (BR-11) and has at least one step.
4. The mentor chooses 1 to 50 project members and assigns the path; the system creates one assignment per learner (assigning again changes nothing).
5. The learners find the path in My learning.
Alternate / exception flow:
1. A step points to a component, ADR or commit the workspace does not have: 400 with the problem of each step.
2. The path was saved by someone else since it was opened: 409, reload and apply the changes again (BR-11).
3. Publishing a path without steps: 400.
4. Assigning a draft path: 400 "Publish the path before giving it to anyone."
5. An assignee is not an active member of the project: 400 naming them (BR-19).
6. A workspace already has 100 paths: 400.
7. A Member: 403 with MSG15.
Post-condition: The path is published (SM-06 draft → published) and assigned; each learner has an assignment.

UC-33 — Follow Onboarding Path ★
Actors: Member (Newcomer)
Trigger: Learning → My learning → a path.
Pre-condition: The path is published and assigned to the learner, who is still a member of the project.
Main flow:
1. My learning lists the learner's own paths with progress and the step to pick up at.
2. The learner opens a path; the system shows its steps with the learner's own progress, without the answer keys, and marks each step current, outdated or missing (MSG19).
3. For a component, commit or ADR step the learner opens what it points to (Architecture Workspace, evidence, ADR), may ask the AI mentor about it (UC-16, «extend»), and marks the step done.
4. For a question step the learner chooses an answer; a right answer finishes the step and shows the right answer and its explanation.
5. Progress (steps done / all steps, percent) is updated; when every step is done the path is shown as finished.
Alternate / exception flow:
1. A wrong answer: the attempt is counted, the step stays open and the answer stays hidden; the learner tries again.
2. The learner marks a done step as not done to learn it again: the completion is cleared, the attempts are kept, a question is asked afresh.
3. The path is not assigned to the learner, not published, or the learner left the project: 404, the path is simply not there (BR-19).
4. Marking a question step done without answering: 400 "Answer the question to finish this step."; an answer that is not one of the options: 400.
5. A step whose anchor commit or component / ADR is gone is shown as missing (MSG19); the learner can still read it.
Post-condition: The learner's progress is stored; only the learner, the mentors and the organization owners see it.

UC-34 — Track Onboarding Progress ★
Actors: Project Maintainer, Organization Owner
Trigger: Learning → Manage paths → a path's People, or the organization page → Onboarding progress tab.
Pre-condition: The caller may write the project (mentor) or owns the organization.
Main flow:
1. Manage paths lists each path with how many people have it, how many finished, and how many steps are outdated or missing.
2. The mentor opens a path's people: one row per learner with steps done / all steps, percent, last activity and, per step, done or not and the attempts.
3. The organization owner opens Onboarding progress: per workspace and path, the learners, how many finished and the average progress, then one row per person and path, least advanced first.
4. The mentor opens a flagged step and updates it (UC-32); saving pins it again and clears the flag.
Alternate / exception flow:
1. A Member asks for the progress of a path: 403 (MSG15); a learner sees only their own progress (BR-19).
2. A member of the organization who is not an owner opens Onboarding progress: 403.
3. The path was deleted: 404.
Post-condition: Nothing changes; the progress is read.
