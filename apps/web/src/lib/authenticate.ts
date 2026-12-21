/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Autenticação (sessão opaca) e wrapper das rotas - base: webcast
 * 2026.12.21 - Sessão encerrada apaga a inscrição de push do aparelho (para de receber avisos)
 *
 * SESSÃO (= um aparelho):
 *  - Token aleatório (32 bytes) no cookie httpOnly `NVRSID` (SameSite=Lax). No banco, só o sha256.
 *  - Secure: automático quando o acesso é por HTTPS (x-forwarded-proto), porque o mesmo sistema é aberto pelo IP da
 *    rede local (http) e pelo domínio (https). COOKIE_SECURE=true/false força.
 *  - Expiração DESLIZANTE (SESSION_MAX_AGE_DAYS), gravada no máximo a cada 5 min.
 *  - AuthInfo fica na memória do processo por 30 s.
 *
 * WRAPPER (`route()`):
 *  - manutenção, origem (CSRF: escrita só vinda do próprio site), sessão
 *  - auth: 'user' (padrão, 401 sem sessão) | 'admin' (403 para quem só assiste) | 'optional' | 'none'
 *  - erros: ZodError -> 422 | GenericError -> status próprio | Prisma P2002 -> 409 | P2025 -> 404 | outros -> 500
 */
import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { dbReady, prisma, Prisma } from '@nvr/db';
import type { Role } from '@nvr/shared';
import ENV from './environmentConstants';
import { BASE_PATH } from './basePath';
import { AuthError, ForbiddenError, GenericError } from './errors';
import { sha256 } from './hash';
import { json } from './http';
import LogSystem from './LogSystem';

export const SESSION_COOKIE = 'NVRSID';

export type AuthInfo = {
    sessionId: number;
    deviceName: string;
    user: { id: number, name: string, login: string, role: Role };
    /** null = todas as câmeras (admin ou "todas as câmeras") */
    cameraIds: Set<number> | null;
};

export { sha256 };

/** IP só para o limite de tentativas (vira hash lá dentro; nunca é gravado) */
export const clientIp = (req: NextRequest) => (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';

export const isHttps = (req: NextRequest) => {
    if (ENV.COOKIE_SECURE !== 'auto') return ENV.COOKIE_SECURE === 'true';
    const proto = (req.headers.get('x-forwarded-proto') ?? '').split(',')[0].trim();
    return proto === 'https' || req.nextUrl.protocol === 'https:';
};

// ─── Cache das sessões (memória) ────────────────────────────────────────────

type Cached = { info: AuthInfo, exp: number };
const g = globalThis as unknown as { __nvrAuthCache?: Map<string, Cached> };
const authCache = (g.__nvrAuthCache ??= new Map());

/** Esquece os AuthInfo em cache (permissões mudaram, sessão encerrada...) */
export function invalidateAuth(filter: (info: AuthInfo) => boolean = () => true) {
    for (const [k, v] of authCache) if (filter(v.info)) authCache.delete(k);
}

// ─── Sessões ────────────────────────────────────────────────────────────────

export async function createSession(userId: number, deviceName: string, req: NextRequest): Promise<{ token: string, expiresAt: Date, sessionId: number }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + ENV.SESSION_MAX_AGE_DAYS * 86_400_000);
    const s = await prisma.userSession.create({
        data: { userId, tokenHash: sha256(token), deviceName, expiresAt, userAgent: req.headers.get('user-agent')?.slice(0, 500) ?? null },
    });
    await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    return { token, expiresAt, sessionId: s.id };
}

export function setSessionCookie(req: NextRequest, res: NextResponse, s: { token: string, expiresAt: Date }) {
    res.cookies.set(SESSION_COOKIE, s.token, { httpOnly: true, secure: isHttps(req), sameSite: 'lax', path: BASE_PATH || '/', expires: s.expiresAt });
}

export function clearSessionCookie(req: NextRequest, res: NextResponse) {
    res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, secure: isHttps(req), sameSite: 'lax', path: BASE_PATH || '/', maxAge: 0 });
}

export async function revokeSession(token: string) {
    const tokenHash = sha256(token);
    const s = await prisma.userSession.findUnique({ where: { tokenHash }, select: { id: true } });
    await prisma.userSession.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() } });
    // aparelho que saiu para de receber avisos
    if (s) await prisma.pushSubscription.deleteMany({ where: { sessionId: s.id } });
    authCache.delete(tokenHash);
}

/** Encerra sessões do usuário: uma (`onlyId`), ou todas menos `keepId` */
export async function revokeSessions(userId: number, opts: { onlyId?: number, keepId?: number }): Promise<number> {
    const where = { userId, revokedAt: null, id: opts.onlyId ?? (opts.keepId ? { not: opts.keepId } : undefined) };
    const ids = (await prisma.userSession.findMany({ where, select: { id: true } })).map(s => s.id);
    const r = await prisma.userSession.updateMany({ where, data: { revokedAt: new Date() } });
    if (ids.length) await prisma.pushSubscription.deleteMany({ where: { sessionId: { in: ids } } });
    invalidateAuth(i => i.user.id === userId);
    return r.count;
}

async function loadAuthInfo(tokenHash: string): Promise<AuthInfo | null> {
    const cached = authCache.get(tokenHash);
    if (cached && cached.exp > Date.now()) return cached.info;

    await dbReady();
    const session = await prisma.userSession.findUnique({
        where: { tokenHash },
        include: { User: { select: { id: true, name: true, login: true, role: true, active: true, allCameras: true, Cameras: { select: { cameraId: true } } } } },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date() || !session.User.active) {
        authCache.delete(tokenHash);
        return null;
    }

    // expiração deslizante (grava no máximo a cada 5 min)
    if (Date.now() - session.lastSeenAt.getTime() > 5 * 60_000) {
        await prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + ENV.SESSION_MAX_AGE_DAYS * 86_400_000) } });
    }

    const u = session.User;
    const info: AuthInfo = {
        sessionId: session.id,
        deviceName: session.deviceName,
        user: { id: u.id, name: u.name, login: u.login, role: u.role },
        cameraIds: u.role === 'admin' || u.allCameras ? null : new Set(u.Cameras.map(c => c.cameraId)),
    };
    if (authCache.size > 5000) authCache.clear();
    authCache.set(tokenHash, { info, exp: Math.min(Date.now() + 30_000, session.expiresAt.getTime()) });
    return info;
}

export async function getAuth(req?: NextRequest | null): Promise<AuthInfo | null> {
    const token = req ? req.cookies.get(SESSION_COOKIE)?.value : (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token || token.length > 100) return null;
    return loadAuthInfo(sha256(token));
}

export const sessionToken = (req: NextRequest) => req.cookies.get(SESSION_COOKIE)?.value ?? null;

/** pode ver esta câmera? */
export const canSee = (auth: AuthInfo, cameraId: number) => auth.cameraIds === null || auth.cameraIds.has(cameraId);

// ─── Wrapper das rotas ──────────────────────────────────────────────────────

export type RouteOptions = {
    /** default: 'user' */
    auth?: 'none' | 'optional' | 'user' | 'admin';
};

export type RouteCtx<P, A> = { req: NextRequest, params: P, auth: A, reqId: string };
type Handler<P, A> = (ctx: RouteCtx<P, A>) => Promise<Response | unknown>;

/** Escrita (POST/PUT/PATCH/DELETE) só vinda do próprio site: o Origin, quando presente, tem o mesmo host do pedido */
function badOrigin(req: NextRequest): boolean {
    if (req.method === 'GET' || req.method === 'HEAD') return false;
    const origin = req.headers.get('origin');
    if (!origin) return false; // clientes sem navegador; o cookie SameSite cobre o resto
    const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0].trim();
    try {
        return new URL(origin).host !== host;
    } catch {
        return true;
    }
}

export function route<P extends Record<string, string | string[]> = Record<string, string>>(opts: { auth: 'none' }, handler: Handler<P, null>): (req: NextRequest, segment: { params: Promise<P> }) => Promise<Response>;
export function route<P extends Record<string, string | string[]> = Record<string, string>>(opts: { auth: 'optional' }, handler: Handler<P, AuthInfo | null>): (req: NextRequest, segment: { params: Promise<P> }) => Promise<Response>;
export function route<P extends Record<string, string | string[]> = Record<string, string>>(opts: RouteOptions, handler: Handler<P, AuthInfo>): (req: NextRequest, segment: { params: Promise<P> }) => Promise<Response>;
export function route<P extends Record<string, string | string[]>>(opts: RouteOptions, handler: Handler<P, AuthInfo> | Handler<P, AuthInfo | null> | Handler<P, null>) {
    return async (req: NextRequest, segment: { params: Promise<P> }): Promise<Response> => {
        const t0 = Date.now();
        const reqId = randomBytes(6).toString('hex');
        let userId: number | undefined;
        try {
            if (ENV.SERVER_UNDER_MAINTENANCE) return json({ msg: '261214170101 - Sistema em manutenção. Tente novamente em instantes.' }, 503);
            if (badOrigin(req)) return json({ msg: '261214170102 - Origem não permitida' }, 403);
            await dbReady();

            const params = (await segment?.params) ?? ({} as P);
            const mode = opts.auth ?? 'user';
            const auth = mode === 'none' ? null : await getAuth(req);
            if ((mode === 'user' || mode === 'admin') && !auth) throw new AuthError('Entre no sistema para continuar', 261214170103);
            if (mode === 'admin' && auth?.user.role !== 'admin') throw new ForbiddenError('Só um administrador pode fazer isso', 261214170104);
            userId = auth?.user.id;

            const result = await (handler as Handler<P, AuthInfo | null>)({ req, params, auth, reqId });
            const res = result instanceof Response ? result : json(result ?? { ok: true });
            LogSystem.debug(261214170105, `${req.method} ${req.nextUrl.pathname} ${res.status} ${Date.now() - t0}ms`, { reqId, userId });
            return res;
        } catch (e) {
            const ctx = { reqId, userId, url: `${req.method} ${req.nextUrl.pathname}` };
            if (e instanceof ZodError) {
                LogSystem.warn(261214170106, `Validação: ${e.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`, ctx);
                return json({ msg: '261214170106 - Dados inválidos', issues: e.issues.map(i => ({ path: i.path.join('.'), message: i.message })) }, 422);
            }
            if (e instanceof SyntaxError) return json({ msg: '261214170107 - Corpo da requisição inválido' }, 400);
            if (e instanceof GenericError) {
                if (e.status >= 500) LogSystem.error(e.code, e.message, ctx);
                else LogSystem.warn(e.code, e.message, ctx);
                return json(e.toJSON(), e.status);
            }
            if (e instanceof Prisma.PrismaClientKnownRequestError) {
                if (e.code === 'P2002') return json({ msg: '261214170108 - Já existe um cadastro com esse valor' }, 409);
                if (e.code === 'P2025') return json({ msg: '261214170109 - Registro não encontrado' }, 404);
            }
            LogSystem.ERROR(261214170110, `Erro não tratado: ${e instanceof Error ? `${e.message}\n${e.stack}` : String(e)}`, ctx);
            if (ENV.SUPPRESS_RESPONSE_ERROR_MESSAGES) return json({ msg: `261214170110:${reqId} - Erro interno. Tente de novo em instantes.` }, 500);
            return json({ msg: `261214170110:${reqId} - ${e instanceof Error ? e.message : 'Erro interno'}` }, 500);
        }
    };
}

/** Lê um id numérico da URL (inválido = 404) */
export function idParam(v: string | string[] | undefined): number {
    const n = Number(Array.isArray(v) ? v[0] : v);
    if (!Number.isInteger(n) || n <= 0) throw new GenericError('Recurso não encontrado', 261214170111, 404);
    return n;
}
