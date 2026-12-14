/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Sistema de logs (ver docs/1-LogLevels.md) - base: webcast
 *
 * Assinatura: LogSystem.<nível>(código, mensagem, ctx?)
 *  - código: timestamp YYMMDDHHmmss de quando a linha foi escrita (o MESMO usado na resposta da API)
 *  - INFO / ERROR / fatal também notificam via Google Chat (GOOGLE_CHAT_WEBHOOK, opcional)
 * ⚠️ NUNCA logar senhas, tokens de sessão nem a fonte de uma câmera sem redactUrl (tem a senha da câmera).
 */
import 'server-only';
import pino from 'pino';

export type LogCtx = { reqId?: string, userId?: number, url?: string, [k: string]: unknown };

const APP = 'nvr-web';

const g = globalThis as unknown as { __nvrLogger?: pino.Logger };
function base(): pino.Logger {
    if (!g.__nvrLogger) {
        const opts = { level: process.env.LOG_LEVEL ?? 'info', base: { app: APP } };
        try {
            g.__nvrLogger = pino({
                ...opts,
                transport: process.env.LOG_PRETTY === 'true' ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } : undefined,
            });
        } catch {
            // LOG_PRETTY=true numa imagem sem pino-pretty (standalone do Docker): log em JSON, nunca derrubar a requisição
            g.__nvrLogger = pino(opts);
        }
    }
    return g.__nvrLogger;
}

async function notify(level: string, code: number, msg: string, ctx?: LogCtx) {
    const hook = process.env.GOOGLE_CHAT_WEBHOOK;
    if (!hook) return;
    try {
        await fetch(hook, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: `*[${APP}] ${level}* ${code} - ${msg}${ctx?.userId ? ` (user ${ctx.userId})` : ''}${ctx?.url ? `\n${ctx.url}` : ''}` }),
            signal: AbortSignal.timeout(5000),
        });
    } catch { /* best-effort */ }
}

const LogSystem = {
    trace: (code: number, msg: string, ctx?: LogCtx) => base().trace({ code, ...ctx }, msg),
    debug: (code: number, msg: string, ctx?: LogCtx) => base().debug({ code, ...ctx }, msg),
    info: (code: number, msg: string, ctx?: LogCtx) => base().info({ code, ...ctx }, msg),
    INFO: (code: number, msg: string, ctx?: LogCtx) => { base().info({ code, ...ctx }, msg); void notify('INFO', code, msg, ctx); },
    warn: (code: number, msg: string, ctx?: LogCtx) => base().warn({ code, ...ctx }, msg),
    error: (code: number, msg: string, ctx?: LogCtx) => base().error({ code, ...ctx }, msg),
    ERROR: (code: number, msg: string, ctx?: LogCtx) => { base().error({ code, ...ctx }, msg); void notify('ERROR', code, msg, ctx); },
    fatal: (code: number, msg: string, ctx?: LogCtx) => { base().fatal({ code, ...ctx }, msg); void notify('FATAL', code, msg, ctx); },
};

export default LogSystem;
