/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Uma gravação só, a partir dos arquivos da principal e da secundária (sem banco, sem ffmpeg: testável)
 *
 * A principal vale onde existe; a secundária só preenche o que a principal não cobre. Na troca os arquivos se
 * sobrepõem por alguns segundos, então cada arquivo vira um ou mais PEDAÇOS [from, to) sem sobreposição.
 */
import type { Quality } from '@nvr/shared';

export type SegLike = { path: string, startAt: Date, endAt: Date, quality: Quality | string };
export type Piece = { path: string, fileStart: number, from: number, to: number, quality: Quality };

/** pedaços menores que isso são descartados (sobra de arredondamento na troca) */
const MIN_PIECE_MS = 300;

/**
 * [start, end] está todo dentro da união dos intervalos (em ordem de início). Nas emendas entre um intervalo e o
 * seguinte aceita uma folga `seam` (arredondamento entre segmentos seguidos), mas nas pontas exige `edge` a mais de
 * cobertura: perto do começo ou do fim de um trecho da principal ela pode não ter imagem de verdade, e a secundária
 * de lá tem que ficar, para não abrir buraco nenhum na troca.
 */
export function coveredBy(start: number, end: number, ranges: [number, number][], seam = 500, edge = 2000): boolean {
    const from = start - edge;
    const to = end + edge;
    let at: number | null = null;
    for (const [a, b] of ranges) {
        if (at === null) {
            if (a > from) return false;
            at = b;
        } else {
            if (a > at + seam) return false;
            at = Math.max(at, b);
        }
        if (at >= to) return true;
    }
    return at !== null && at >= to;
}

function mergeRanges(r: [number, number][]): [number, number][] {
    const out: [number, number][] = [];
    for (const [a, b] of [...r].sort((x, y) => x[0] - y[0])) {
        const last = out.at(-1);
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else out.push([a, b]);
    }
    return out;
}

/** [a, b) menos a união `cover` (em ordem) */
function subtract(a: number, b: number, cover: [number, number][]): [number, number][] {
    const out: [number, number][] = [];
    let at = a;
    for (const [c, d] of cover) {
        if (d <= at) continue;
        if (c >= b) break;
        if (c > at) out.push([at, Math.min(c, b)]);
        at = Math.max(at, d);
        if (at >= b) break;
    }
    if (at < b) out.push([at, b]);
    return out;
}

/**
 * Linha do tempo de [start, end) em pedaços sem sobreposição: principal onde houver; secundária só no que sobra.
 * `segs` de uma câmera, qualquer ordem.
 */
export function buildPieces(segs: SegLike[], start: number, end: number): Piece[] {
    const pieces: Piece[] = [];
    const mains = segs.filter(s => s.quality !== 'sub').sort((x, y) => x.startAt.getTime() - y.startAt.getTime());
    let last = start;
    for (const s of mains) {
        const from = Math.max(s.startAt.getTime(), start, last);
        const to = Math.min(s.endAt.getTime(), end);
        if (to - from >= MIN_PIECE_MS) { pieces.push({ path: s.path, fileStart: s.startAt.getTime(), from, to, quality: 'main' }); last = to; }
    }
    const cover = mergeRanges(pieces.map(p => [p.from, p.to]));
    const subs = segs.filter(s => s.quality === 'sub').sort((x, y) => x.startAt.getTime() - y.startAt.getTime());
    let lastSub = start;
    for (const s of subs) {
        const a = Math.max(s.startAt.getTime(), start, lastSub);
        const b = Math.min(s.endAt.getTime(), end);
        if (b <= a) continue;
        for (const [from, to] of subtract(a, b, cover)) {
            if (to - from >= MIN_PIECE_MS) pieces.push({ path: s.path, fileStart: s.startAt.getTime(), from, to, quality: 'sub' });
        }
        lastSub = b;
    }
    return pieces.sort((x, y) => x.from - y.from);
}

/** trechos seguidos da mesma imagem (cada um vira um arquivo copiado sem recodificar) */
export function runsOf(pieces: Piece[]): Piece[][] {
    const runs: Piece[][] = [];
    for (const p of pieces) {
        const r = runs.at(-1);
        if (r && r[0].quality === p.quality) r.push(p);
        else runs.push([p]);
    }
    return runs;
}

/** lista do concat do ffmpeg: cada pedaço com o corte no arquivo (segundos relativos ao começo do arquivo) */
export function concatList(pieces: Piece[], root: string, join: (root: string, rel: string) => string): string {
    const lines: string[] = [];
    for (const p of pieces) {
        lines.push(`file '${join(root, p.path).replace(/'/g, "'\\''")}'`);
        const inp = (p.from - p.fileStart) / 1000;
        if (inp > 0.001) lines.push(`inpoint ${inp.toFixed(3)}`);
        lines.push(`outpoint ${((p.to - p.fileStart) / 1000).toFixed(3)}`);
    }
    return `${lines.join('\n')}\n`;
}
