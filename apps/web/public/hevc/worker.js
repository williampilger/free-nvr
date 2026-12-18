/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Worker do player H.265 por software (escrito à mão, como o sw.js). Ver src/lib/hevc/SoftVideo.ts
 *
 * Só decodifica: recebe quadros em Annex B, devolve as imagens YUV em 8 bits (os buffers vão transferidos, sem cópia).
 * O decodificador é o @hevcjs/core (MIT), copiado para ./vendor na build (apps/web/scripts/copy-hevc.mjs).
 *
 * Mensagens (página -> worker):
 *   { type: 'init' }                         -> { type: 'ready' } | { type: 'error', message }
 *   { type: 'reset', gen }                   descarta o que estiver no decodificador; daqui em diante vale `gen`
 *   { type: 'feed', gen, aus: [ArrayBuffer], last }
 *        -> { type: 'frame', gen, width, height, cw, ch, y, cb, cr } (em ordem de exibição)
 *        -> { type: 'skip', gen, n }         quadros decodificados que nunca são exibidos (raros)
 *        -> { type: 'fed', gen, n }          os `n` quadros entregues já passaram pelo decodificador
 * Página fora do ar / sem WebAssembly: responde `error` e a página volta ao <video>.
 * Este arquivo NÃO passa pelo proxy (sem Content-Security-Policy da página): precisa compilar WebAssembly.
 */
import { HEVCDecoder } from './vendor/decoder.js';

const vendor = new URL('./vendor/', self.location.href);
let decoder = null;
let gen = 0;

async function ensure() {
    if (decoder) return;
    decoder = await HEVCDecoder.create({
        wasmUrl: new URL('hevc-decode.glue.js', vendor).href,
        wasmBinaryUrl: new URL('hevc-decode.wasm', vendor).href,
    });
}

/** plano de 16 bits (é como o decodificador entrega) -> 8 bits */
function to8(plane, bitDepth) {
    const out = new Uint8Array(plane.length);
    if (bitDepth <= 8) out.set(plane);
    else for (let i = 0, s = bitDepth - 8; i < plane.length; i++) out[i] = plane[i] >> s;
    return out;
}

function post(frames, g) {
    for (const f of frames) {
        const y = to8(f.y, f.bitDepth);
        const cb = to8(f.cb, f.bitDepth);
        const cr = to8(f.cr, f.bitDepth);
        self.postMessage({ type: 'frame', gen: g, width: f.width, height: f.height, cw: f.chromaWidth, ch: f.chromaHeight, y, cb, cr }, [y.buffer, cb.buffer, cr.buffer]);
    }
    const skipped = decoder.takeSuppressedPictures().length;
    if (skipped) self.postMessage({ type: 'skip', gen: g, n: skipped });
}

self.onmessage = async ev => {
    const m = ev.data;
    try {
        if (m.type === 'init') {
            await ensure();
            self.postMessage({ type: 'ready' });
        } else if (m.type === 'reset') {
            gen = m.gen;
            if (decoder) { decoder.flush(); decoder.takeSuppressedPictures(); }
        } else if (m.type === 'feed') {
            if (m.gen !== gen || !decoder) return;
            for (const au of m.aus) {
                decoder.feed(new Uint8Array(au));
                post(decoder.drain(), m.gen);
            }
            if (m.last) post(decoder.flush(), m.gen);
            self.postMessage({ type: 'fed', gen: m.gen, n: m.aus.length });
        }
    } catch (e) {
        self.postMessage({ type: 'error', gen: m.gen ?? gen, message: String(e && e.message || e) });
    }
};
