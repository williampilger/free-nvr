/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Logs do recorder (mesmos níveis e assinatura do LogSystem da web; ver docs/1-LogLevels.md)
 * ⚠️ NUNCA logar a fonte de uma câmera sem redactUrl (tem a senha).
 */
import pino from 'pino';

export type LogCtx = { cameraId?: number, [k: string]: unknown };

const APP = 'nvr-recorder';

function make(): pino.Logger {
    const opts = { level: process.env.LOG_LEVEL ?? 'info', base: { app: APP } };
    try {
        return pino({ ...opts, transport: process.env.LOG_PRETTY === 'true' ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } : undefined });
    } catch {
        return pino(opts);
    }
}
const logger = make();

async function notify(level: string, code: number, msg: string, ctx?: LogCtx) {
    const hook = process.env.GOOGLE_CHAT_WEBHOOK;
    if (!hook) return;
    try {
        await fetch(hook, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: `*[${APP}] ${level}* ${code} - ${msg}${ctx?.cameraId ? ` (câmera ${ctx.cameraId})` : ''}` }),
            signal: AbortSignal.timeout(5000),
        });
    } catch { /* best-effort */ }
}

const LogSystem = {
    trace: (code: number, msg: string, ctx?: LogCtx) => logger.trace({ code, ...ctx }, msg),
    debug: (code: number, msg: string, ctx?: LogCtx) => logger.debug({ code, ...ctx }, msg),
    info: (code: number, msg: string, ctx?: LogCtx) => logger.info({ code, ...ctx }, msg),
    INFO: (code: number, msg: string, ctx?: LogCtx) => { logger.info({ code, ...ctx }, msg); void notify('INFO', code, msg, ctx); },
    warn: (code: number, msg: string, ctx?: LogCtx) => logger.warn({ code, ...ctx }, msg),
    error: (code: number, msg: string, ctx?: LogCtx) => logger.error({ code, ...ctx }, msg),
    ERROR: (code: number, msg: string, ctx?: LogCtx) => { logger.error({ code, ...ctx }, msg); void notify('ERROR', code, msg, ctx); },
    fatal: (code: number, msg: string, ctx?: LogCtx) => { logger.fatal({ code, ...ctx }, msg); void notify('FATAL', code, msg, ctx); },
};

export default LogSystem;
