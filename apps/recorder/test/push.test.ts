/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Web Push: cifra aes128gcm (RFC 8291, vetor do apêndice A) e ida e volta com chaves novas
 */
import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/db/src/client', () => ({ prisma: {} }));
vi.mock('../../../packages/db/src/settings', () => ({ getInternal: async () => null, setInternal: async () => { } }));
const { encryptPush, vapidJwt } = await import('../../../packages/db/src/push');

const unb = (s: string) => Buffer.from(s, 'base64url');

/** decifra como o navegador faria (lado do aparelho) */
function decrypt(body: Buffer, uaPriv: crypto.ECDH, auth: Buffer): string {
    const salt = body.subarray(0, 16);
    const idlen = body[20];
    const asPub = body.subarray(21, 21 + idlen);
    const enc = body.subarray(21 + idlen);
    const h = (k: Buffer, d: Buffer) => crypto.createHmac('sha256', k).update(d).digest();
    const secret = uaPriv.computeSecret(asPub);
    const ikm = h(h(auth, secret), Buffer.concat([Buffer.from('WebPush: info\0'), uaPriv.getPublicKey(), asPub, Buffer.from([1])]));
    const prk = h(salt, ikm);
    const cek = h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
    const nonce = h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(enc.subarray(enc.length - 16));
    const plain = Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()]);
    return plain.subarray(0, plain.lastIndexOf(2)).toString();
}

describe('Web Push', () => {
    it('RFC 8291, apêndice A: mesmo resultado byte a byte', () => {
        const as = crypto.createECDH('prime256v1');
        as.setPrivateKey(unb('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
        const out = encryptPush(Buffer.from('When I grow up, I want to be a watermelon'),
            'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', as, unb('DGv6ra1nlYgDCS1FRnbzlw'));
        expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
    });

    it('ida e volta com chaves novas', () => {
        const ua = crypto.createECDH('prime256v1');
        ua.generateKeys();
        const auth = crypto.randomBytes(16);
        const msg = JSON.stringify({ kind: 'alarm', title: '🚨 ALARME: Quintal', body: 'Pessoa detectada agora' });
        const body = encryptPush(Buffer.from(msg), ua.getPublicKey().toString('base64url'), auth.toString('base64url'));
        expect(decrypt(body, ua, auth)).toBe(msg);
    });

    it('VAPID: JWT ES256 válido para a chave pública, com aud e validade', () => {
        const k = crypto.createECDH('prime256v1');
        k.generateKeys();
        const v = { publicKey: k.getPublicKey().toString('base64url'), privateKey: k.getPrivateKey().toString('base64url') };
        const jwt = vapidJwt('https://fcm.googleapis.com', v);
        const [h, b, sig] = jwt.split('.');
        const pub = k.getPublicKey();
        const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
        expect(crypto.verify('sha256', Buffer.from(`${h}.${b}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
        const claims = JSON.parse(Buffer.from(b, 'base64url').toString());
        expect(claims.aud).toBe('https://fcm.googleapis.com');
        expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
        expect(claims.sub).toMatch(/^mailto:|^https:/);
    });
});
