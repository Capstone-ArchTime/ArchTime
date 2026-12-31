import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { GitHubIdentityError, type GitHubIdentity, type IGitHubIdentityProvider } from '../../domain/interfaces/IGitHubIdentityProvider.js';
import type { IOAuthFlowStore } from '../../domain/interfaces/IOAuthFlowStore.js';
import { InMemoryOAuthFlowStore } from '../../infrastructure/services/InMemoryOAuthFlowStore.js';
import type { GitHubLoginUseCase } from '../../application/use-cases/GitHubLoginUseCase.js';
import type { JwtTokenService } from '../../infrastructure/services/JwtTokenService.js';
import type { IUserRepository } from '../../domain/interfaces/IUserRepository.js';
import { ConflictError, UnauthorizedError } from '../../shared/errors/AppError.js';
import { GitHubLinkError, type GitHubLinkUseCase } from '../../application/use-cases/GitHubLinkUseCase.js';
import { createAuthenticateMiddleware } from '../middlewares/authenticate.js';
import { sendSuccess } from '../../shared/utils/apiResponse.js';

type Config = { githubClientId: string; githubClientSecret: string; githubCallbackUrl: string; corsOrigin: string; githubExchangeAllowSwagger?: boolean; githubWebUrl?: string };
const originOf = (url: string) => { try { return new URL(url).origin; } catch { return null; } };
/**
 * @swagger
 * /api/auth/options:
 *   get:
 *     tags: [GitHub OAuth]
 *     summary: Các cách đăng nhập máy chủ đang bật
 *     description: Không cần đăng nhập. Trang đăng nhập tắt nút GitHub khi máy chủ chưa cấu hình.
 *     responses: { 200: { description: "{ github, email }" } }
 */
export const signInOptions = (config: Pick<Config, 'githubClientId' | 'githubClientSecret'>) => (_req: Request, res: Response) => {
  sendSuccess(res, { github: !!(config.githubClientId && config.githubClientSecret), email: true });
};

/** The flow after the redirect to GitHub. `linkUserId`: it links GitHub to this signed-in account (UC-35) instead of signing in. */
type Flow = { verifier: string; handoff?: string; linkUserId?: string };
const STATE_MS = 600_000, HANDOFF_MS = 60_000;
/** The page's own secret arrives as its SHA-256 (base64url): 43 characters. */
const HANDOFF = /^[A-Za-z0-9_-]{43}$/;
const sha256 = (text: string) => createHash('sha256').update(text).digest('base64url');
/** What must be shown with a one-time code. The kinds never mix: a cookie is no answer where the page's secret was asked for. */
const byCookie = (secret: string) => `cookie:${secret}`, byPage = (handoff: string) => `page:${handoff}`, byUser = (id: string) => `user:${id}`;

/**
 * GitHub sign-in and linking. `flows` keeps the steps between two requests; the app gives the one in MongoDB, so that a
 * restart or another instance in between loses nothing.
 */
export function createGitHubRouter(config: Config, identity: IGitHubIdentityProvider,
  login: Pick<GitHubLoginUseCase, 'execute'>, users: IUserRepository, jwt: JwtTokenService, linking?: GitHubLinkUseCase, flows: IOAuthFlowStore = new InMemoryOAuthFlowStore(),
  mayStart: (req: Request) => Promise<boolean> = async () => true) {
  const router = Router();
  const cookieName = 'archtime_github';
  // Deployed, the web client is on another site than the API (vercel.app, onrender.com): its exchange call carries the
  // cookie only when SameSite=None, which browsers accept only with Secure. Over plain HTTP (local) it stays Lax.
  const secure = config.githubCallbackUrl.startsWith('https:');
  // Behind one address for both (docs/deployment-same-origin.md) no other site is involved and Lax is enough.
  const ownOrigin = originOf(config.githubCallbackUrl);
  const cookie = { httpOnly: true, sameSite: secure && ownOrigin !== originOf(config.corsOrigin) ? 'none' as const : 'lax' as const, secure, path: '/api/auth/github' };
  const binding = (req: Request) => req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const profileUrl = (hash: string) => `${config.corsOrigin}/profile#${hash}`;
  const failUrl = (reason: string) => `${config.corsOrigin}/auth/github/callback#error=${reason}`;
  // Swagger UI is served from the back end's own origin (that of the callback URL). For local testing only,
  // GITHUB_EXCHANGE_ALLOW_SWAGGER=true lets it finish the exchange; an unparsable callback URL adds nothing.
  const exchangeOrigins = new Set([config.corsOrigin, ...(config.githubExchangeAllowSwagger && ownOrigin ? [ownOrigin] : [])]);
  const wrongOrigin = (res: Response) => { res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Invalid origin.' } }); };
  /** Which step failed and how, never the address asked for: it holds a code and a state. */
  const logFailure = (step: string, error: unknown) => console.warn(`[github] ${step} failed: ${error instanceof GitHubIdentityError ? error.message : error instanceof Error ? error.name : 'error'}`);
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); next(); });

  /**
   * @swagger
   * /api/auth/github:
   *   get:
   *     tags: [GitHub OAuth]
   *     summary: Bắt đầu luồng đăng nhập GitHub
   *     description: |
   *       Redirect người dùng sang GitHub để cấp quyền. Sử dụng PKCE (S256) và state parameter
   *       để chống CSRF. Đặt HTTP-only cookie để bind phiên OAuth.
   *       Sau khi người dùng cấp quyền, GitHub redirect về `/api/auth/github/callback`.
   *     parameters:
   *       - in: query
   *         name: handoff
   *         schema: { type: string, minLength: 43, maxLength: 43 }
   *         description: >
   *           base64url(SHA-256(secret)) của một chuỗi ngẫu nhiên trang web tự giữ. Khi có, bước exchange phải gửi lại
   *           secret (verifier) và không cần cookie, nên chạy được cả khi trình duyệt chặn cookie bên thứ ba.
   *     responses:
   *       302:
   *         description: Redirect sang trang xác thực GitHub
   *         headers:
   *           Location:
   *             schema: { type: string }
   *             description: URL xác thực GitHub (https://github.com/login/oauth/authorize?...)
   *           Set-Cookie:
   *             schema: { type: string }
   *             description: HTTP-only cookie để bind phiên OAuth (archtime_github)
   */
  router.get('/', async (req, res) => {
    // ?link=<ticket from POST /link>: link GitHub to that signed-in account rather than sign in.
    const linkTicket = typeof req.query.link === 'string' ? req.query.link : '';
    const fail = (reason: string) => res.redirect(linkTicket ? profileUrl(`github_error=${reason}`) : failUrl(reason));
    try {
      const link = linkTicket && linking ? await flows.take<{ userId: string }>('link', linkTicket) : null;
      if (linkTicket && !link) { fail('expired'); return; }
      if (!config.githubClientId || !config.githubClientSecret) { fail('unavailable'); return; }
      // One that cannot be used is refused here: going on without it would quietly fall back to the cookie.
      const handoff = req.query.handoff;
      if (handoff !== undefined && (typeof handoff !== 'string' || !HANDOFF.test(handoff))) { fail('invalid_state'); return; }
      // A link ticket was given to a signed-in account and works once: only starts without one are counted.
      if (!link && !await mayStart(req)) { fail('busy'); return; }
      const secret = randomBytes(32).toString('base64url'), verifier = randomBytes(32).toString('base64url');
      const flow: Flow = { verifier, ...(link ? { linkUserId: link.userId } : handoff ? { handoff } : {}) };
      const state = await flows.put('state', flow, { ttlMs: STATE_MS, proof: byCookie(secret) });
      if (!state) { fail('busy'); return; }
      res.cookie(cookieName, secret, { ...cookie, maxAge: STATE_MS });
      const url = new URL('/login/oauth/authorize', config.githubWebUrl || 'https://github.com');
      url.search = new URLSearchParams({ client_id: config.githubClientId, redirect_uri: config.githubCallbackUrl,
        scope: 'read:user user:email', state, code_challenge: sha256(verifier), code_challenge_method: 'S256' }).toString();
      res.redirect(url.toString());
    } catch (error) { logFailure('start', error); fail('unavailable'); }
  });

  /**
   * @swagger
   * /api/auth/github/callback:
   *   get:
   *     tags: [GitHub OAuth]
   *     summary: GitHub OAuth callback (server-to-server)
   *     description: |
   *       GitHub redirect về endpoint này sau khi người dùng cấp quyền.
   *       Server xác minh state + PKCE, đổi authorization code lấy GitHub access token,
   *       tạo/tìm tài khoản ArchTime, sau đó redirect FE kèm ticket code dùng một lần.
   *
   *       **Không gọi trực tiếp** — endpoint này chỉ nhận redirect từ GitHub.
   *     parameters:
   *       - in: query
   *         name: code
   *         schema: { type: string }
   *         description: Authorization code từ GitHub
   *       - in: query
   *         name: state
   *         schema: { type: string }
   *         description: State parameter để xác minh CSRF
   *       - in: query
   *         name: error
   *         schema: { type: string }
   *         description: Mã lỗi nếu người dùng từ chối cấp quyền
   *     responses:
   *       302:
   *         description: |
   *           Redirect về FE:
   *           - Thành công: `{corsOrigin}/auth/github/callback#code={ticket}`
   *           - Lỗi: `{corsOrigin}/auth/github/callback#error={reason}`
   *
   *           Các lý do lỗi: `invalid_state`, `cancelled`, `email_exists`, `no_email`, `network`, `busy`, `unavailable`, `failed`
   *           - Liên kết tài khoản: `{corsOrigin}/profile#github_confirm={code}`, chờ POST /link/confirm
   */
  router.get('/callback', async (req, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '', secret = binding(req);
    let flow: Flow | null;
    try { flow = secret ? await flows.take<Flow>('state', state, byCookie(secret)) : null; }
    catch (error) { logFailure('callback', error); res.redirect(failUrl('unavailable')); return; }
    if (!flow || !secret) { res.redirect(failUrl('invalid_state')); return; }
    const linkUserId = flow.linkUserId;
    const fail = (reason: string) => { res.clearCookie(cookieName, cookie); res.redirect(linkUserId ? profileUrl(`github_error=${reason}`) : failUrl(reason)); };
    if (req.query.error || typeof req.query.code !== 'string') { fail('cancelled'); return; }
    try {
      const person = await identity.identify(req.query.code, flow.verifier);
      if (linkUserId) {
        // Not linked yet: whoever sits at this browser may not be who asked. The page confirms it as the signed-in account.
        const code = await flows.put('link-confirm', { id: person.id, name: person.name }, { ttlMs: HANDOFF_MS, proof: byUser(linkUserId) });
        if (!code) { fail('unavailable'); return; }
        res.clearCookie(cookieName, cookie);
        res.redirect(profileUrl(`github_confirm=${code}`));
        return;
      }
      const code = await flows.put('handoff', { userId: await login.execute(person) }, { ttlMs: HANDOFF_MS, proof: flow.handoff ? byPage(flow.handoff) : byCookie(secret) });
      if (!code) { fail('unavailable'); return; }
      if (flow.handoff) res.clearCookie(cookieName, cookie);
      res.redirect(`${config.corsOrigin}/auth/github/callback#code=${code}`);
    } catch (error) {
      if (!(error instanceof ConflictError) && !(error instanceof GitHubIdentityError && error.problem === 'no_email')) logFailure('callback', error);
      fail(error instanceof ConflictError ? 'email_exists' : error instanceof GitHubIdentityError ? error.problem : 'failed');
    }
  });

  /**
   * @swagger
   * /api/auth/github/exchange:
   *   post:
   *     tags: [GitHub OAuth]
   *     summary: Đổi ticket code lấy JWT tokens
   *     description: |
   *       FE gửi ticket code (nhận từ redirect callback) để lấy access/refresh tokens.
   *       Ticket chỉ dùng được một lần và hết hạn sau 60 giây.
   *       Yêu cầu header `Origin` khớp với `CORS_ORIGIN`, và `verifier` nếu luồng mở bằng `handoff`; nếu không thì cookie
   *       `archtime_github`. Luồng có `handoff` không bao giờ chấp nhận cookie thay cho `verifier`.
   *
   *       **Test bằng Swagger (chỉ máy dev):** đặt `GITHUB_EXCHANGE_ALLOW_SWAGGER=true` trong `.env` để
   *       chấp nhận thêm origin của chính BE. Tắt FE, mở `/api/auth/github` ở tab mới **cùng trình duyệt**,
   *       đăng nhập GitHub, copy phần sau `#code=` trên thanh địa chỉ rồi dán vào đây trong vòng 60 giây.
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [code]
   *             properties:
   *               code:
   *                 type: string
   *                 description: Ticket code nhận từ GitHub callback redirect
   *                 example: "aB3dE5fG7hI9jK1..."
   *               verifier:
   *                 type: string
   *                 description: Secret có SHA-256 đã gửi ở `handoff`
   *     responses:
   *       200:
   *         description: Đổi ticket thành công, trả về JWT tokens
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data:
   *                 accessToken: "eyJhbGci..."
   *                 refreshToken: "eyJhbGci..."
   *       401:
   *         description: Ticket không hợp lệ, hết hạn, cookie hoặc verifier không khớp (TOKEN_INVALID); không có cả hai (COOKIE_MISSING)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *             example:
   *               success: false
   *               error:
   *                 code: "TOKEN_INVALID"
   *                 message: "Sign-in expired. Please try again."
   *       403:
   *         description: Origin header không khớp với CORS_ORIGIN (gọi từ Swagger mà chưa bật GITHUB_EXCHANGE_ALLOW_SWAGGER)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *             example:
   *               success: false
   *               error:
   *                 code: "FORBIDDEN"
   *                 message: "Invalid origin."
   */
  router.post('/exchange', async (req, res, next) => {
    if (!exchangeOrigins.has(req.headers.origin ?? '')) { wrongOrigin(res); return; }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const verifier = req.body?.verifier, secret = binding(req);
    const refuse = (kind: 'TOKEN_INVALID' | 'COOKIE_MISSING', message: string) => { res.status(401).json({ success: false, error: { code: kind, message } }); };
    // A page that sends its secret is judged by it alone, wrong or not; the cookie is never tried after it.
    if (verifier === undefined && !secret) { refuse('COOKIE_MISSING', 'The browser did not send the sign-in cookie. Please try again.'); return; }
    try {
      const proof = verifier === undefined ? byCookie(secret!) : typeof verifier === 'string' ? byPage(sha256(verifier)) : null;
      const ticket = proof ? await flows.take<{ userId: string }>('handoff', code, proof) : null;
      if (!ticket) { refuse('TOKEN_INVALID', 'Sign-in expired. Please try again.'); return; }
      res.clearCookie(cookieName, cookie);
      const user = await users.findById(ticket.userId);
      if (!user?.isVerified) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Account is unavailable.' } });
        return;
      }
      const tokens = jwt.generateTokens(user.id, user.role, user.tokenVersion ?? 0);
      res.json({ success: true, data: tokens });
    } catch (error) { next(error); }
  });

  if (linking) {
    const authenticate = createAuthenticateMiddleware(jwt);
    const signedIn = (req: Request) => { const id = req.user?.userId; if (!id) throw new UnauthorizedError(); return id; };
    /**
     * @swagger
     * /api/auth/github/link:
     *   post:
     *     tags: [GitHub OAuth]
     *     summary: Bắt đầu liên kết GitHub với tài khoản đang đăng nhập (UC-35)
     *     description: >
     *       Trả về ticket dùng một lần (60 giây). Trình duyệt mở GET /api/auth/github?link={ticket}; sau khi GitHub cấp
     *       quyền, server chuyển về /profile#github_confirm={code} và chưa liên kết gì; trang gọi POST /link/confirm để hoàn
     *       tất. Lỗi về /profile#github_error={lý do}: cancelled, expired, no_email, network, unavailable, failed.
     *     security: [{ BearerAuth: [] }]
     *     responses: { 200: { description: "{ ticket }" } }
     *   delete:
     *     tags: [GitHub OAuth]
     *     summary: Gỡ liên kết GitHub (UC-35)
     *     description: Bị từ chối (409) khi GitHub là cách đăng nhập duy nhất - cần đặt mật khẩu trước.
     *     security: [{ BearerAuth: [] }]
     *     responses:
     *       200: { description: "{ signInMethods: { password, github } }" }
     *       409: { description: GitHub là cách đăng nhập duy nhất, hoặc chưa liên kết GitHub }
     */
    router.post('/link', authenticate, async (req, res, next) => {
      try {
        const ticket = await flows.put('link', { userId: signedIn(req) }, { ttlMs: HANDOFF_MS });
        if (!ticket) { res.status(503).json({ success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Try again in a minute.' } }); return; }
        sendSuccess(res, { ticket });
      } catch (error) { next(error); }
    });
    /**
     * @swagger
     * /api/auth/github/link/confirm:
     *   post:
     *     tags: [GitHub OAuth]
     *     summary: Hoàn tất liên kết GitHub bằng code dùng một lần (UC-35)
     *     description: Chỉ tài khoản đã gọi POST /link mới hoàn tất được. Code hết hạn sau 60 giây. Header Origin phải khớp CORS_ORIGIN.
     *     security: [{ BearerAuth: [] }]
     *     requestBody:
     *       required: true
     *       content: { application/json: { schema: { type: object, required: [code], properties: { code: { type: string } } } } }
     *     responses:
     *       200: { description: "{ signInMethods: { password, github } }" }
     *       401: { description: Code đã dùng, hết hạn, hoặc của tài khoản khác }
     *       403: { description: Origin không khớp }
     *       409: { description: "error.reason: in_use (GitHub đã liên kết với tài khoản khác) hoặc other_account" }
     */
    router.post('/link/confirm', authenticate, async (req, res, next) => {
      if (!exchangeOrigins.has(req.headers.origin ?? '')) { wrongOrigin(res); return; }
      try {
        const userId = signedIn(req), code = typeof req.body?.code === 'string' ? req.body.code : '';
        const person = await flows.take<Pick<GitHubIdentity, 'id' | 'name'>>('link-confirm', code, byUser(userId));
        if (!person) { res.status(401).json({ success: false, error: { code: 'TOKEN_INVALID', message: 'The link request expired. Try again.' } }); return; }
        sendSuccess(res, { signInMethods: await linking.link(userId, person) });
      } catch (error) {
        if (error instanceof GitHubLinkError) { res.status(error.statusCode).json({ success: false, error: { code: error.code, message: error.message, reason: error.problem } }); return; }
        next(error);
      }
    });
    router.delete('/link', authenticate, async (req, res, next) => {
      try { sendSuccess(res, { signInMethods: await linking.unlink(signedIn(req)) }); } catch (error) { next(error); }
    });
  }
  return router;
}
