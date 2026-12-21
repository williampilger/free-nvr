/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Web Push (avisos e alarme nos aparelhos), sem dependência
 *
 * Padrão aberto (o mesmo dos sites): o navegador/app instalado se inscreve num serviço de push (Google, Mozilla,
 * Apple) e nos dá um endereço + chaves; para avisar, mandamos a mensagem CIFRADA para esse endereço, assinada com a
 * nossa chave VAPID. Nada passa por servidor nosso fora daqui; o serviço de push só vê bytes cifrados.
 *  - VAPID (RFC 8292): par de chaves P-256 gerado na primeira vez e guardado no banco (_vapid); assinatura ES256.
 *  - Cifra (RFC 8291 + RFC 8188, aes128gcm): ECDH com a chave do aparelho + segredo de autenticação, HKDF, AES-GCM.
 * iPhone/iPad: só com o app instalado na tela inicial (iOS 16.4+). Vibração: o Android respeita; o iOS não deixa.
 */
import crypto from 'node:crypto';
import type { PushPayload } from '@nvr/shared';
import { prisma } from './client';
import { getInternal, setInternal } from './settings';

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const unb64u = (s: string) => Buffer.from(s, 'base64url');

type Vapid = { publicKey: string, privateKey: string };
let vapidCache: Vapid | null = null;

/** chaves VAPID do sistema (cria na primeira vez) */
export async function vapidKeys(): Promise<Vapid> {
    if (vapidCache) return vapidCache;
    let v = await getInternal<Vapid>('_vapid');
    if (!v?.publicKey || !v.privateKey) {
        const ecdh = crypto.createECDH('prime256v1');
        ecdh.generateKeys();
        v = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
        await setInternal('_vapid', v);
    }
    vapidCache = v;
    return v;
}

/** contato que vai no VAPID (o serviço de push usa se precisar falar com quem manda). NVR_PUSH_CONTACT=mailto:... */
const contact = () => process.env.NVR_PUSH_CONTACT?.trim() || 'mailto:free-nvr@users.noreply.github.com';

export function vapidJwt(aud: string, v: Vapid): string {
    const pub = unb64u(v.publicKey);
    const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: v.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
    const head = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const body = b64u(Buffer.from(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact() })));
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
    return `${head}.${body}.${b64u(sig)}`;
}

const hmac = (key: Buffer, data: Buffer) => crypto.createHmac('sha256', key).update(data).digest();

/**
 * Cifra a mensagem para um aparelho (RFC 8291, aes128gcm, um registro só).
 * `asKeys`/`salt` só para teste (vetores fixos); normalmente são novos a cada mensagem.
 */
export function encryptPush(payload: Buffer, p256dh: string, authSecret: string, asKeys?: crypto.ECDH, salt = crypto.randomBytes(16)): Buffer {
    const ua = unb64u(p256dh);
    const auth = unb64u(authSecret);
    const as = asKeys ?? crypto.createECDH('prime256v1');
    if (!asKeys) as.generateKeys();
    const asPub = as.getPublicKey();
    const ecdhSecret = as.computeSecret(ua);
    const prkKey = hmac(auth, ecdhSecret);
    const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
    const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const enc = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
    const head = Buffer.alloc(21);
    salt.copy(head, 0);
    head.writeUInt32BE(4096, 16);
    head[20] = asPub.length;
    return Buffer.concat([head, asPub, enc]);
}

export type PushTarget = { endpoint: string, p256dh: string, auth: string };
export type PushResult = { ok: true } | { ok: false, gone: boolean, status: number, error: string };

/** manda uma mensagem para um aparelho */
export async function sendPush(t: PushTarget, payload: PushPayload, urgent: boolean, ttlSeconds = 3600): Promise<PushResult> {
    const v = await vapidKeys();
    const body = encryptPush(Buffer.from(JSON.stringify(payload)), t.p256dh, t.auth);
    let res: Response;
    try {
        res = await fetch(t.endpoint, {
            method: 'POST',
            headers: {
                Authorization: `vapid t=${vapidJwt(new URL(t.endpoint).origin, v)}, k=${v.publicKey}`,
                'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream',
                TTL: String(ttlSeconds),
                Urgency: urgent ? 'high' : 'normal',
                // uma por câmera e tipo: aviso novo substitui o que ainda não foi entregue
                Topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'nvr',
            },
            body: new Uint8Array(body),
            signal: AbortSignal.timeout(10_000),
        });
    } catch (e) {
        return { ok: false, gone: false, status: 0, error: (e as Error).message };
    }
    if (res.ok) return { ok: true };
    const text = (await res.text().catch(() => '')).slice(0, 200);
    return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status, error: text || `HTTP ${res.status}` };
}

/** aparelhos que devem receber um aviso/alarme desta câmera (usuário ativo que vê a câmera, com aquele tipo ligado) */
export async function pushTargetsFor(cameraId: number, kind: 'alert' | 'alarm') {
    const subs = await prisma.pushSubscription.findMany({
        where: { ...(kind === 'alarm' ? { alarms: true } : { alerts: true }), User: { active: true } },
        include: { User: { select: { role: true, allCameras: true, Cameras: { select: { cameraId: true } } } } },
    });
    return subs.filter(s => {
        const u = s.User;
        const sees = u.role === 'admin' || u.allCameras || u.Cameras.some(c => c.cameraId === cameraId);
        if (!sees) return false;
        if (!s.cameraIds) return true;
        try { return (JSON.parse(s.cameraIds) as number[]).includes(cameraId); } catch { return true; }
    });
}

/** manda para vários aparelhos; inscrição que acabou (404/410) ou que falha sempre é apagada */
export async function pushToSubscriptions(subs: { id: number, endpoint: string, p256dh: string, auth: string, failures: number }[], payload: PushPayload, urgent: boolean, ttlSeconds?: number) {
    let sent = 0;
    const errors: string[] = [];
    await Promise.all(subs.map(async s => {
        const r = await sendPush(s, payload, urgent, ttlSeconds);
        if (r.ok) {
            sent++;
            await prisma.pushSubscription.update({ where: { id: s.id }, data: { failures: 0, lastSentAt: new Date() } }).catch(() => { });
            return;
        }
        errors.push(r.error);
        if (r.gone || s.failures >= 20) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => { });
        else await prisma.pushSubscription.update({ where: { id: s.id }, data: { failures: { increment: 1 } } }).catch(() => { });
    }));
    return { sent, errors };
}
