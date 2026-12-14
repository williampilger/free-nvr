/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Limite de tentativas (memória do processo, janela fixa) - base: webcast
 * Um processo só (o Next do container web): a memória basta. A chave é um hash (nunca o IP puro).
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { GenericError } from './errors';

type Bucket = { n: number, until: number };
const g = globalThis as unknown as { __nvrRate?: Map<string, Bucket> };
const buckets = (g.__nvrRate ??= new Map());

let lastSweep = 0;
function sweep(now: number) {
    if (now - lastSweep < 60_000) return;
    lastSweep = now;
    for (const [k, b] of buckets) if (b.until <= now) buckets.delete(k);
}

const keyOf = (key: string) => createHash('sha256').update(key).digest('base64url').slice(0, 22);

/** Conta a tentativa e recusa (429) acima do limite na janela. */
export function hitRate(key: string, max: number, windowSeconds: number, message = 'Muitas tentativas. Aguarde alguns minutos e tente de novo') {
    const now = Date.now();
    sweep(now);
    const k = keyOf(key);
    let b = buckets.get(k);
    if (!b || b.until <= now) {
        b = { n: 0, until: now + windowSeconds * 1000 };
        buckets.set(k, b);
    }
    b.n++;
    if (b.n > max) throw new GenericError(message, 261211101001, 429);
}

export const clearRate = (key: string) => { buckets.delete(keyOf(key)); };
