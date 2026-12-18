/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Leitor mínimo de MP4 (não fragmentado) para o player por software (ver SoftVideo.ts)
 *
 * Lê só o que o player precisa da trilha de vídeo: codec, tamanho, escala de tempo, os parâmetros do H.265 (hvcC) e a
 * tabela de amostras (onde está cada quadro, tempo de decodificação/apresentação e se é quadro-chave). Os arquivos
 * vêm do próprio gravador (ffmpeg, um por minuto, índice no início), mas o leitor não depende disso.
 * `annexB()` transforma uma amostra (NALs com prefixo de tamanho) no formato que o decodificador lê (00 00 00 01).
 */

export type Mp4Sample = {
    offset: number;
    size: number;
    /** tempo de apresentação, em segundos, já com a lista de edição aplicada */
    pts: number;
    sync: boolean;
};

export type Mp4Video = {
    /** 'hevc' (hvc1/hev1), 'h264' (avc1/avc3) ou o tipo da amostra como veio */
    codec: string;
    width: number;
    height: number;
    /** segundos */
    duration: number;
    /** tamanho do prefixo de cada NAL (1, 2 ou 4) */
    lengthSize: number;
    /** VPS/SPS/PPS do hvcC, já em Annex B: vão na frente de cada quadro-chave */
    paramSets: Uint8Array;
    /** em ordem de decodificação */
    samples: Mp4Sample[];
    /** da caixa colr (nclx), se houver: coeficientes da matriz (1 = BT.709, 5/6 = BT.601) e faixa completa (0-255) */
    color: { matrix: number, fullRange: boolean } | null;
};

type Box = { type: string, start: number, end: number, body: number };

const START_CODE = [0, 0, 0, 1];

function readBoxes(v: DataView, from: number, to: number): Box[] {
    const out: Box[] = [];
    let p = from;
    while (p + 8 <= to) {
        let size = v.getUint32(p);
        const type = String.fromCharCode(v.getUint8(p + 4), v.getUint8(p + 5), v.getUint8(p + 6), v.getUint8(p + 7));
        let body = p + 8;
        if (size === 1) {
            if (p + 16 > to) break;
            size = Number(v.getBigUint64(p + 8));
            body = p + 16;
        } else if (size === 0) {
            size = to - p;
        }
        if (size < body - p || p + size > to) break; // caixa cortada: para aqui
        out.push({ type, start: p, end: p + size, body });
        p += size;
    }
    return out;
}

const child = (v: DataView, b: Box | undefined, type: string, skip = 0) => (b ? readBoxes(v, b.body + skip, b.end).find(c => c.type === type) : undefined);

export class Mp4Error extends Error {
    constructor(message: string, readonly noVideo = false) { super(message); }
}

/** Lê a trilha de vídeo. Lança Mp4Error se o arquivo não tiver índice (moov) ou trilha de vídeo. */
export function parseMp4(buf: ArrayBuffer): Mp4Video {
    const v = new DataView(buf);
    const top = readBoxes(v, 0, buf.byteLength);
    const moov = top.find(b => b.type === 'moov');
    if (!moov) throw new Mp4Error('arquivo sem índice (moov): gravação interrompida no meio?');

    for (const trak of readBoxes(v, moov.body, moov.end).filter(b => b.type === 'trak')) {
        const mdia = child(v, trak, 'mdia');
        const hdlr = child(v, mdia, 'hdlr');
        if (!hdlr || String.fromCharCode(...new Uint8Array(buf, hdlr.body + 8, 4)) !== 'vide') continue;

        const mdhd = child(v, mdia, 'mdhd')!;
        const mdhdV1 = v.getUint8(mdhd.body) === 1;
        const timescale = v.getUint32(mdhd.body + (mdhdV1 ? 20 : 12)) || 1;
        const stbl = child(v, child(v, mdia, 'minf'), 'stbl');
        if (!stbl) break;
        const tables = Object.fromEntries(readBoxes(v, stbl.body, stbl.end).map(b => [b.type, b]));

        // stsd: primeira entrada (o tipo e, no H.265, o hvcC dentro dela)
        const stsd = tables.stsd;
        const entry = readBoxes(v, stsd.body + 8, stsd.end)[0];
        const kind = entry.type;
        const codec = kind === 'hvc1' || kind === 'hev1' ? 'hevc' : kind === 'avc1' || kind === 'avc3' ? 'h264' : kind;
        const width = v.getUint16(entry.body + 24);
        const height = v.getUint16(entry.body + 26);
        let lengthSize = 4;
        let paramSets = new Uint8Array(0);
        const inner = readBoxes(v, entry.body + 78, entry.end);
        const hvcC = inner.find(b => b.type === 'hvcC');
        let color: Mp4Video['color'] = null;
        let sps: Uint8Array | null = null;
        const colr = inner.find(b => b.type === 'colr');
        if (colr && colr.body + 11 <= colr.end && String.fromCharCode(...new Uint8Array(buf, colr.body, 4)) === 'nclx') {
            color = { matrix: v.getUint16(colr.body + 8), fullRange: (v.getUint8(colr.body + 10) & 0x80) !== 0 };
        }
        if (hvcC) {
            const p0 = hvcC.body;
            lengthSize = (v.getUint8(p0 + 21) & 3) + 1;
            const parts: number[] = [];
            let p = p0 + 23;
            const nArrays = v.getUint8(p0 + 22);
            for (let a = 0; a < nArrays && p + 3 <= hvcC.end; a++) {
                const n = v.getUint16(p + 1);
                p += 3;
                const nalType = v.getUint8(p - 3) & 0x3f;
                for (let i = 0; i < n && p + 2 <= hvcC.end; i++) {
                    const len = v.getUint16(p);
                    p += 2;
                    if (nalType === 33 && !sps) sps = new Uint8Array(buf, p, Math.min(len, hvcC.end - p));
                    parts.push(...START_CODE, ...new Uint8Array(buf, p, Math.min(len, hvcC.end - p)));
                    p += len;
                }
            }
            paramSets = new Uint8Array(parts);
        }
        if (!color && sps) color = spsColor(sps);

        // tamanhos
        const stsz = tables.stsz;
        const fixedSize = v.getUint32(stsz.body + 4);
        const count = v.getUint32(stsz.body + 8);
        const sizes = new Array<number>(count);
        for (let i = 0; i < count; i++) sizes[i] = fixedSize || v.getUint32(stsz.body + 12 + i * 4);

        // offsets: blocos (stco/co64) + amostras por bloco (stsc)
        const chunkOffsets: number[] = [];
        if (tables.stco) for (let i = 0, n = v.getUint32(tables.stco.body + 4); i < n; i++) chunkOffsets.push(v.getUint32(tables.stco.body + 8 + i * 4));
        else if (tables.co64) for (let i = 0, n = v.getUint32(tables.co64.body + 4); i < n; i++) chunkOffsets.push(Number(v.getBigUint64(tables.co64.body + 8 + i * 8)));
        const stsc: { first: number, per: number }[] = [];
        for (let i = 0, n = v.getUint32(tables.stsc.body + 4); i < n; i++) stsc.push({ first: v.getUint32(tables.stsc.body + 8 + i * 12), per: v.getUint32(tables.stsc.body + 12 + i * 12) });
        const offsets = new Array<number>(count);
        let s = 0;
        for (let c = 0; c < chunkOffsets.length && s < count; c++) {
            let per = 0;
            for (const e of stsc) if (e.first <= c + 1) per = e.per;
            let off = chunkOffsets[c];
            for (let k = 0; k < per && s < count; k++, s++) { offsets[s] = off; off += sizes[s]; }
        }

        // tempos: stts (decodificação) + ctts (deslocamento de apresentação)
        const dts = new Array<number>(count);
        let t = 0;
        s = 0;
        for (let i = 0, n = v.getUint32(tables.stts.body + 4); i < n; i++) {
            const cnt = v.getUint32(tables.stts.body + 8 + i * 8);
            const delta = v.getUint32(tables.stts.body + 12 + i * 8);
            for (let k = 0; k < cnt && s < count; k++, s++) { dts[s] = t; t += delta; }
        }
        for (; s < count; s++) dts[s] = t;
        const cts = new Array<number>(count).fill(0);
        if (tables.ctts) {
            const ver = v.getUint8(tables.ctts.body);
            s = 0;
            for (let i = 0, n = v.getUint32(tables.ctts.body + 4); i < n; i++) {
                const cnt = v.getUint32(tables.ctts.body + 8 + i * 8);
                const off = ver === 1 ? v.getInt32(tables.ctts.body + 12 + i * 8) : v.getUint32(tables.ctts.body + 12 + i * 8);
                for (let k = 0; k < cnt && s < count; k++, s++) cts[s] = off;
            }
        }
        // quadros-chave (sem stss: todos são)
        let sync: Set<number> | null = null;
        if (tables.stss) {
            sync = new Set();
            for (let i = 0, n = v.getUint32(tables.stss.body + 4); i < n; i++) sync.add(v.getUint32(tables.stss.body + 8 + i * 4) - 1);
        }
        // lista de edição: onde a apresentação começa (o <video> faz o mesmo)
        let shift = 0;
        const elst = child(v, child(v, trak, 'edts'), 'elst');
        if (elst) {
            const ver = v.getUint8(elst.body);
            const n = v.getUint32(elst.body + 4);
            for (let i = 0; i < n; i++) {
                const p = elst.body + 8 + i * (ver === 1 ? 20 : 12);
                const mediaTime = ver === 1 ? Number(v.getBigInt64(p + 8)) : v.getInt32(p + 4);
                if (mediaTime >= 0) { shift = mediaTime; break; }
            }
        }

        const samples: Mp4Sample[] = [];
        for (let i = 0; i < count; i++) {
            if (offsets[i] === undefined) break;
            samples.push({ offset: offsets[i], size: sizes[i], pts: Math.max(0, (dts[i] + cts[i] - shift) / timescale), sync: sync ? sync.has(i) : true });
        }
        const duration = samples.length ? Math.max(...samples.map(x => x.pts)) + (t / Math.max(1, count)) / timescale : 0;
        return { codec, width, height, duration, lengthSize, paramSets, samples, color };
    }
    throw new Mp4Error('arquivo sem trilha de vídeo', true);
}

/** A amostra no formato Annex B (com os parâmetros na frente, se for quadro-chave) */
export function annexB(buf: ArrayBuffer, video: Mp4Video, sample: Mp4Sample): Uint8Array {
    const src = new Uint8Array(buf, sample.offset, Math.min(sample.size, buf.byteLength - sample.offset));
    const nals: Uint8Array[] = [];
    let total = sample.sync ? video.paramSets.length : 0;
    for (let p = 0; p + video.lengthSize <= src.length;) {
        let len = 0;
        for (let k = 0; k < video.lengthSize; k++) len = len * 256 + src[p + k];
        p += video.lengthSize;
        if (len <= 0 || p + len > src.length) break;
        nals.push(src.subarray(p, p + len));
        total += 4 + len;
        p += len;
    }
    const out = new Uint8Array(total);
    let o = 0;
    if (sample.sync) { out.set(video.paramSets, 0); o = video.paramSets.length; }
    for (const n of nals) { out.set(START_CODE, o); out.set(n, o + 4); o += 4 + n.length; }
    return out;
}

// ─── cor dentro do H.265 (SPS -> VUI), ITU-T H.265 §7.3.2.2 e §E.2.1 ───────────────────────────────────────────
// O ffmpeg só grava a caixa colr quando sabe tudo; a câmera costuma dizer só no próprio fluxo (ex.: faixa completa).

class Bits {
    private p = 0;
    constructor(private b: Uint8Array) { }
    u(n: number): number {
        let v = 0;
        for (let i = 0; i < n; i++) {
            const byte = this.p >> 3;
            if (byte >= this.b.length) throw new Error('SPS curto');
            v = v * 2 + ((this.b[byte] >> (7 - (this.p & 7))) & 1);
            this.p++;
        }
        return v;
    }
    ue(): number {
        let z = 0;
        while (this.u(1) === 0) { if (++z > 31) throw new Error('SPS inválido'); }
        return z ? 2 ** z - 1 + this.u(z) : 0;
    }
    se(): number { const k = this.ue(); return k & 1 ? (k + 1) / 2 : -k / 2; }
}

/** Faixa e matriz de cor declaradas no SPS (null se a câmera não disser) */
export function spsColor(nal: Uint8Array): { matrix: number, fullRange: boolean } | null {
    // tira os bytes de prevenção (00 00 03 -> 00 00) e o cabeçalho de 2 bytes
    const raw: number[] = [];
    for (let i = 2, zeros = 0; i < nal.length; i++) {
        if (zeros >= 2 && nal[i] === 3) { zeros = 0; continue; }
        zeros = nal[i] === 0 ? zeros + 1 : 0;
        raw.push(nal[i]);
    }
    try {
        const r = new Bits(new Uint8Array(raw));
        r.u(4);
        const maxSub = r.u(3);
        r.u(1);
        // profile_tier_level
        r.u(32); r.u(32); r.u(32); // 96 bits do perfil geral
        const prof: boolean[] = [], lev: boolean[] = [];
        for (let i = 0; i < maxSub; i++) { prof.push(!!r.u(1)); lev.push(!!r.u(1)); }
        if (maxSub > 0) for (let i = maxSub; i < 8; i++) r.u(2);
        for (let i = 0; i < maxSub; i++) { if (prof[i]) { r.u(32); r.u(32); r.u(24); } if (lev[i]) r.u(8); }
        r.ue();
        if (r.ue() === 3) r.u(1);
        r.ue(); r.ue();
        if (r.u(1)) { r.ue(); r.ue(); r.ue(); r.ue(); }
        r.ue(); r.ue();
        const log2PocLsb = r.ue() + 4;
        for (let i = r.u(1) ? 0 : maxSub; i <= maxSub; i++) { r.ue(); r.ue(); r.ue(); }
        for (let i = 0; i < 6; i++) r.ue();
        if (r.u(1) && r.u(1)) {
            for (let size = 0; size < 4; size++) {
                for (let m = 0; m < 6; m += size === 3 ? 3 : 1) {
                    if (!r.u(1)) { r.ue(); continue; }
                    const n = Math.min(64, 1 << (4 + (size << 1)));
                    if (size > 1) r.se();
                    for (let k = 0; k < n; k++) r.se();
                }
            }
        }
        r.u(1); r.u(1);
        if (r.u(1)) { r.u(4); r.u(4); r.ue(); r.ue(); r.u(1); }
        const nSets = r.ue();
        const numDelta: number[] = [];
        for (let i = 0; i < nSets; i++) {
            if (i !== 0 && r.u(1)) {
                r.u(1); r.ue();
                let cnt = 0;
                for (let j = 0; j <= numDelta[i - 1]; j++) {
                    const used = r.u(1);
                    const useDelta = used ? 1 : r.u(1);
                    if (used || useDelta) cnt++;
                }
                numDelta.push(cnt);
            } else {
                const neg = r.ue(), pos = r.ue();
                for (let k = 0; k < neg + pos; k++) { r.ue(); r.u(1); }
                numDelta.push(neg + pos);
            }
        }
        if (r.u(1)) for (let i = 0, n = r.ue(); i < n; i++) { r.u(log2PocLsb); r.u(1); }
        r.u(1); r.u(1);
        if (!r.u(1)) return null; // sem VUI
        if (r.u(1) && r.u(8) === 255) { r.u(16); r.u(16); }
        if (r.u(1)) r.u(1);
        if (!r.u(1)) return null; // sem video_signal_type
        r.u(3);
        const fullRange = !!r.u(1);
        let matrix = 2; // 2 = não especificada
        if (r.u(1)) { r.u(8); r.u(8); matrix = r.u(8); }
        return { matrix, fullRange };
    } catch {
        return null;
    }
}
