# CLAUDE.md: instructions for Claude Code in the ArchTime repository

ArchTime (SEP490 capstone, group FA26SE279) reconstructs software-architecture evolution from Git history and uses it for
project-based onboarding. Stack: Node/Express + TypeScript backend in four layers (`BE/src/{domain,application,infrastructure,presentation}`,
wiring in `BE/src/container.ts`), MongoDB/Mongoose, React 19 + Vite + antd 6 + Tailwind 4 SPA (`FE/`). Deployed on Vercel (web) + Render (API).

## Roles (see docs/ai-collaboration/README.md)
- **Claude Code**: primary implementation agent, technical lead, business analyst, documentation author; integrates approved changes.
- **Codex CLI**: independent architect / code reviewer / algorithm verifier / research-consistency and regression reviewer. Read-only.
- **Product Owner**: final business decisions, scope approval, production deployment, release and merge approval.

## Working rules
- Human-readable reports and documentation in **Vietnamese** unless asked otherwise. Course code is **SEP490** (never SWP490).
- Do not implement production code, run database migrations, change deployment/infrastructure, or tag/commit/push unless the
  Product Owner has authorized that specific step. Approval for one step does not carry over to the next.
- Branch names: `feat/…`, `fix/…`, `docs/…`, `chore/…`, `test/…`. Never `claude/…`.
- Commit messages and PR descriptions carry **no AI attribution lines** (no "Co-Authored-By: Claude", no "Generated with").
- Never change the approved thesis/paper title, research results, original reports or original diagrams. Never invent
  people or staffing data for reports.
- The frozen research method is `ARCHTIME_METHOD=v1` (frozen commit `0c5e1f8`, tag `eval-frozen-v1`); product changes to extraction/clustering go behind flags.
- Do not call paid APIs or use production credentials; do not benchmark against production/staging without permission.
- Never read or print credential files (`.env*`, `~/.codex/auth.json`, tokens). Keep personal data out of external requests.

## Design and decision labels
Use exactly: CONFIRMED BY PRODUCT OWNER · RECOMMENDED · ASSUMPTION · NEEDS CONFIRMATION · REJECTED · FUTURE WORK.
Never mark your own proposal as CONFIRMED. Current design set: `docs/design-finalization/` (index `README.md`, decisions `27-product-owner-decisions.md`).

## Collaboration with Codex
- Protocol: `docs/ai-collaboration/REVIEW-PROTOCOL.md`. Current task: `docs/ai-collaboration/CURRENT-TASK.md`. Status: `STATUS.md`.
- Run reviews only through `scripts/ai/invoke-codex-review.ps1` (read-only sandbox, transient output in `%TEMP%\archtime-ai`).
- Limits: no review for trivial edits; 1 review for ordinary tasks, 2 for complex ones, never more than 3 cycles per task.
- Classify every Codex finding as VERIFIED / PARTIALLY VERIFIED / REJECTED / NEEDS BUSINESS DECISION / NEEDS MORE EVIDENCE,
  after checking it against the code yourself. Never apply a suggestion only because another AI proposed it.
- Only sanitized Codex output may enter the repository (`docs/ai-collaboration/responses/`).

## Useful commands
- Backend: `cd BE && npm test` (needs MongoDB via `MONGODB_TEST_URI`, see `.github/workflows/ci.yml`; CI fails if any test is skipped),
  `npm run typecheck`, `npm run lint`.
- Frontend: `cd FE && npm test`, `npm run build`, `npm run lint`.
- CPM prototype: `node --test docs/design-finalization/prototypes/critical-path/test-cpm.mjs`.
- Committed-test inventory: `node scripts/committed-tests.mjs --summary`.
