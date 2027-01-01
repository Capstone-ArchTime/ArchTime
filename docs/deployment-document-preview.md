# LibreOffice for the document previews

Status: the image is built and tried in CI (job *Backend image*). **It is not used by any deployment.**

Word and PowerPoint documents are converted to PDF by LibreOffice on the server. Without it a preview answers 503
(`no_converter`), the document can still be downloaded, and PDF files are shown as usual. *System health → Document preview*
converts an empty page and says `missing` or `failed` when it does not work.

Render's Node runtime cannot install packages. The service has to run from `BE/Dockerfile`, which has Node 22, Git and LibreOffice.

## On Render

A service keeps the runtime it was made with, unless the dashboard offers to change it. The safe way is a second service:

1. Make a **new** web service from the same repository: language *Docker*, root directory `BE`, health check path `/api/health`.
   **Not** `/api/health/ready`: Render restarts a service whose health check fails, and that one also fails when only the database
   is away for a moment. A restart does not bring the database back, and ends the mining jobs and conversions under way.
2. Copy **every** environment variable of the old one. `JWT_SECRET`, `LLM_SECRET_KEY` and `OTP_PEPPER` must be the same, or
   stored keys cannot be read ([secret-recovery.md](secret-recovery.md)).
   Set `WATCH_INTERVAL_MINUTES=0` and `BILLING_RECONCILE_MINUTES=0` on the new one while both run on one database. Its start also marks
   running mining jobs as interrupted, so start it when none runs.
3. Check its `GET /api/health/ready`, *System health → Document preview*, and one Word and one PowerPoint document.
4. Point the site (and `GITHUB_CALLBACK_URL`, `PUBLIC_API_URL`, the payment webhooks) to it, give it the two intervals back, and stop the old one.

**Going back:** point the site to the old service again. The data has the same form for both.

## Memory

LibreOffice takes some hundred MB for one document, next to the API. So one document is converted at a time; others wait, up to 8, and
after that people are asked to try again in a minute (`busy`). The test of *System health* waits in the same line.

| Variable | Default | On 512 MB |
|---|---|---|
| `ARCHTIME_PREVIEW_CONCURRENCY` | 1 | leave it at 1 |
| `ARCHTIME_PREVIEW_HEAP_MB` | 256 | leave it |
| `ARCHTIME_PREVIEW_WARM` | 1 | `0`: a document is converted when somebody opens it, not on every upload |

CI converts the two small sample documents in the container of the running API, with 512 MB for both, and checks that the API was not
ended and still answers. It does **not** show that a mining job or a large presentation fits beside them. For real use take a plan with at
least 1 GB; on 512 MB do not open previews while a repository is mined.

Finished previews are kept in the temporary folder and are made again after a restart. Repositories are kept in `/app/mining-cache`, also
only until the next restart or deployment.
