# One address for the site and its API

Status: ready to switch on, **not switched on anywhere**. Today the site (Vercel) and the API (Render) are on two sites
and keep working that way. Nobody has to change anything until someone with access to both dashboards follows the steps below.

## Why

GitHub sign-in needs to know that the browser which comes back from GitHub is the one that left. The API remembers that in
a cookie. On two sites this is a third-party cookie, which Safari and Firefox refuse and Chrome can be set to refuse.

| | Two sites (today) | One address |
|---|---|---|
| Sign-in, new site and new API | works: the page proves itself with its own secret (`handoff` / `verifier`), no third-party cookie is needed after GitHub | works |
| The cookie | `SameSite=None; Secure` | `SameSite=Lax`, first-party |
| CORS | needed for every call | not used by the browser |

The cookie follows from the settings by itself: `GITHUB_CALLBACK_URL` on the same origin as `CORS_ORIGIN` gives `Lax`,
otherwise `None`.

## Before any deployment

This holds for the two sites of today as well.

- [ ] **Node 22.13 or later, or Node 24.** `engines` in both `package.json` files asks for it, because `pdfjs-dist` needs it. Render and
      Vercel choose the version from there, so the version can change with the deployment: read it in the build log.
- [ ] **Back end and site from the same commit, one right after the other.** An older site does not show an AI proposal: the run ends and
      the components stay as they were. Nothing is lost, and the proposal waits for the new site.
- [ ] **No job under way.** A restart ends a running mining or AI job; what was mined is kept.
- [ ] **A backup of the database**, and the commit that runs now written down (`GET /api/health`).
- [ ] **Nothing to migrate.** The collection `architecture_refinements` and the index `{kind, expiresAt}` of the sign-in steps are made at
      the first start. The database user needs the right to create them.
- [ ] **Secrets unchanged:** `JWT_SECRET`, `LLM_SECRET_KEY` and `OTP_PEPPER`. Another `LLM_SECRET_KEY` makes the stored AI keys, Git
      tokens and Jira tokens unreadable, unless the old one is named too: [secret-recovery.md](secret-recovery.md).
- [ ] **After it:** `GET /api/health/ready` answers 200; `GET /api/health` and `/version.json` name the commit; *System health* shows no
      key that cannot be read; sign in by e-mail and with GitHub; open a workspace; run
      *Refine with AI* on a test workspace, look at the proposal and discard it; ask the mentor.

**Going back:** deploy the earlier commit of both. It does not read the proposals, and the stored components are in the form it knows.

## With Vercel in front (no new domain)

`FE/vercel.json` already forwards `/api/*` to the Render service. It changes nothing by itself: the site calls the address in
`VITE_API_URL`. The rule names the public address of the service; change it there if the service moves.

Order matters. After each step the site must still work; stop and undo that step when it does not.

1. Deploy the back end, then the site, both from the same commit. Check `GET /api/health` and `/version.json`: both name it.
2. Open `https://<site>/api/health`. It must answer the same as the Render address.
3. Render: raise `TRUST_PROXY` by one (Vercel is one more proxy in front), so limits per visitor still count visitors.
   Leaving it too low counts everybody as one visitor; too high lets a visitor choose their own address.
4. GitHub OAuth App: set the *Authorization callback URL* to `https://<site>/api/auth/github/callback`. An OAuth App has only
   one, so do steps 4 to 6 together; a sign-in under way in that minute fails and has to be started again.
5. Render: `GITHUB_CALLBACK_URL=https://<site>/api/auth/github/callback`. `CORS_ORIGIN` stays `https://<site>`.
6. Vercel: `VITE_API_URL=/api`, and deploy again (the value is built into the site).
7. Check: sign in by e-mail, sign in with GitHub, link and unlink GitHub in Profile, open a workspace, ask the mentor.

**Undo:** put back the old values of steps 6, 5, 4 and 3, in that order, and deploy the site again.

Not verified here, because it needs the dashboards: the number of proxies Render reports, how long Vercel waits for a
forwarded request (long mentor answers depend on it; check your plan), and preview deployments. Previews have their own
addresses, so GitHub sign-in works only on the address that is registered.

## With a domain of your own

Point `app.example.com` at a proxy that serves the built site and forwards `/api`:

| Record | Name | Value |
|---|---|---|
| `CNAME` (or `A`) | `app` | the proxy's host (or address) |

Add the domain at the provider first and wait for its certificate; lower the record's TTL a day before moving.

Caddy:

```
app.example.com {
	handle /api/* {
		reverse_proxy 127.0.0.1:4000
	}
	handle {
		root * /srv/archtime
		try_files {path} /index.html
		file_server
	}
}
```

nginx:

```nginx
server {
  listen 443 ssl;
  server_name app.example.com;
  # ssl_certificate and ssl_certificate_key here

  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    # Replaces what the visitor sent, so TRUST_PROXY=1 is right.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 300s;
    client_max_body_size 25m;
  }
  location /assets/ { root /srv/archtime; expires 1y; add_header Cache-Control "public, immutable"; }
  location / { root /srv/archtime; try_files $uri /index.html; }
}
```

Settings: `VITE_API_URL=/api` for the build of the site; `CORS_ORIGIN=https://app.example.com`,
`GITHUB_CALLBACK_URL=https://app.example.com/api/auth/github/callback` and `TRUST_PROXY=1` for the API.

## What the API checks in either setup

- Each step of a sign-in is kept in MongoDB, encrypted, for a few minutes, and can be used once, whichever instance gets it.
- `exchange` and `link/confirm` refuse a request from another origin than `CORS_ORIGIN`.
- A sign-in started with a page secret ends only with that secret; the cookie is never taken instead.
- A new site with an old API, and the reverse, can sign in; linking GitHub with an old site and a new API needs a reload.

## Knowing what runs

`GET /api/health` gives `version` and `commit`; the site gives `/version.json`. Render and Vercel provide the commit by
themselves (`RENDER_GIT_COMMIT`, `VERCEL_GIT_COMMIT_SHA`); elsewhere set `ARCHTIME_COMMIT` for the build and for the server.
`null` means that nobody told, not that something is wrong.

`GET /api/health` says that the process answers, also without a database. `GET /api/health/ready` answers 503 until the
database does; use it where a host waits for a new version before it sends visitors there.
