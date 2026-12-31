import http from 'node:http';
import { createHash } from 'node:crypto';
import { GITHUB_PORT } from '../playwright.config';

export interface GitHubPerson { id: number; login: string; name: string; emails: { email: string; verified: boolean; primary: boolean }[] }
/** `cancel`: the person refuses on GitHub's page. `broken`: GitHub answers with an error of its own. */
export type Mood = 'ok' | 'cancel' | 'broken';

/** GitHub's sign-in on this computer: the consent page answers at once, the code works once and only with the right PKCE verifier. */
export async function openFakeGitHub() {
  let person: GitHubPerson | null = null, mood: Mood = 'ok';
  const codes = new Map<string, { challenge: string; person: GitHubPerson }>(), tokens = new Map<string, GitHubPerson>(), problems: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${GITHUB_PORT}`);
    const json = (status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/login/oauth/authorize') {
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('state', url.searchParams.get('state')!);
      if (mood === 'cancel') back.searchParams.set('error', 'access_denied');
      else {
        const code = `code-${codes.size + 1}`;
        codes.set(code, { challenge: url.searchParams.get('code_challenge') ?? '', person: person! });
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { Location: back.href }).end();
      return;
    }
    if (mood === 'broken') { json(503, {}); return; }
    if (url.pathname === '/login/oauth/access_token') {
      let sent = '';
      req.on('data', chunk => { sent += chunk; }).on('end', () => {
        const form: Record<string, string> = sent.startsWith('{') ? JSON.parse(sent) : Object.fromEntries(new URLSearchParams(sent));
        const grant = codes.get(form.code);
        codes.delete(form.code);
        if (!grant || createHash('sha256').update(form.code_verifier ?? '').digest('base64url') !== grant.challenge) { problems.push('wrong code or verifier'); json(200, { error: 'bad_verification_code' }); return; }
        const token = `token-${tokens.size + 1}`;
        tokens.set(token, grant.person);
        json(200, { access_token: token, token_type: 'bearer' });
      });
      return;
    }
    const who = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (!who) { json(401, {}); return; }
    if (url.pathname === '/user') json(200, { id: who.id, login: who.login, name: who.name });
    else if (url.pathname === '/user/emails') json(200, who.emails);
    else json(404, {});
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(GITHUB_PORT, '127.0.0.1', resolve));
  return {
    problems,
    signInAs: (next: GitHubPerson, how: Mood = 'ok') => { person = next; mood = how; },
    close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
