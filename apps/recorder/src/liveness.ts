/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - A principal está mostrando o ao vivo?
 *
 * A Yoosee passou a mandar na principal um vídeo de 2h20 antes (o relógio na imagem dizia 16:59 com o servidor em
 * 19:17), enquanto a secundária seguia ao vivo — provavelmente a reprodução do cartão aberta no app do fabricante. O
 * gravador carimba o que chega com a hora de chegada: a tarde foi parar na noite da linha do tempo, por baixo do
 * registro do movimento da noite.
 *
 * De tempos em tempos pega um quadro de cada imagem, em miniatura cinza (32x18), e mede o quanto elas se parecem
 * (correlação, sem a faixa de cima, onde fica o relógio). Cada câmera tem seu "normal" (média das conferências boas;
 * principal e secundária com enquadramento diferente parecem menos): só é "não ao vivo" quando fica bem abaixo dele em
 * várias conferências seguidas. Enquadramento muito diferente (normal baixo demais): não dá para conferir, desliga.
 * A correlação não vê brilho nem cor (dia colorido x noite cinza da mesma cena dá 0,94): à noite o IR deixa as DUAS
 * imagens cinza ao mesmo tempo (mesmo sensor), então uma colorida e outra cinza, ou brilhos muito diferentes, é
 * "diferente" por si só (compareThumbs).
 */
import { spawn } from 'node:child_process';
import ENV from './env';

export const THUMB_W = 32;
export const THUMB_H = 18;
/** linhas de cima ignoradas (relógio/nome que a câmera escreve na imagem) */
const SKIP_ROWS = 3;

/** miniatura: cinza (THUMB_W x THUMB_H), cor média (max-min de RGB, 0..255) e brilho médio, sem a faixa de cima */
export type Thumb = { gray: Uint8Array, chroma: number, mean: number };

/** de RGB (THUMB_W x THUMB_H x 3) */
export function thumbFromRgb(rgb: Uint8Array): Thumb {
    const n = THUMB_W * THUMB_H;
    const gray = new Uint8Array(n);
    let chroma = 0, mean = 0, k = 0;
    for (let i = 0; i < n; i++) {
        const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
        gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        if (i >= SKIP_ROWS * THUMB_W) { chroma += Math.max(r, g, b) - Math.min(r, g, b); mean += gray[i]; k++; }
    }
    return { gray, chroma: chroma / k, mean: mean / k };
}

/** uma é colorida e a outra cinza (IR), ou o brilho é muito diferente */
export const CHROMA_GRAY = 6;
export const CHROMA_COLOR = 18;
export const MEAN_DIFF = 70;

/** -1..1: a correlação, ou -1 quando cor/brilho já mostram que não é a mesma hora */
export function compareThumbs(a: Thumb, b: Thumb): number {
    const colorVsGray = (a.chroma < CHROMA_GRAY && b.chroma > CHROMA_COLOR) || (b.chroma < CHROMA_GRAY && a.chroma > CHROMA_COLOR);
    if (colorVsGray || Math.abs(a.mean - b.mean) > MEAN_DIFF) return -1;
    return thumbAgreement(a.gray, b.gray);
}

/** um quadro da imagem em miniatura, ou null */
export function grabThumb(url: string, timeoutMs = 10_000): Promise<Thumb | null> {
    return new Promise(resolve => {
        const p = spawn(ENV.FFMPEG, [
            '-hide_banner', '-loglevel', 'error', '-nostdin', '-rtsp_transport', 'tcp', '-timeout', '5000000',
            '-i', url, '-frames:v', '1', '-vf', `scale=${THUMB_W}:${THUMB_H},format=rgb24`, '-f', 'rawvideo', 'pipe:1',
        ], { stdio: ['ignore', 'pipe', 'ignore'] });
        const chunks: Buffer[] = [];
        const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
        p.stdout.on('data', (d: Buffer) => chunks.push(d));
        p.on('error', () => { clearTimeout(t); resolve(null); });
        p.on('close', () => {
            clearTimeout(t);
            const b = Buffer.concat(chunks);
            resolve(b.length >= THUMB_W * THUMB_H * 3 ? thumbFromRgb(new Uint8Array(b.subarray(0, THUMB_W * THUMB_H * 3))) : null);
        });
    });
}

/** correlação (-1..1) entre duas miniaturas, sem as linhas de cima. Imagem lisa (sem variação): 0 */
export function thumbAgreement(a: Uint8Array, b: Uint8Array): number {
    const from = SKIP_ROWS * THUMB_W;
    const n = THUMB_W * THUMB_H - from;
    let ma = 0, mb = 0;
    for (let i = from; i < from + n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = from; i < from + n; i++) {
        const da = a[i] - ma, db = b[i] - mb;
        sab += da * db; saa += da * da; sbb += db * db;
    }
    if (saa < n || sbb < n) return 0;
    return sab / Math.sqrt(saa * sbb);
}

export type LiveVerdict = 'live' | 'notLive' | 'unknown';

/** decide com várias conferências (uma só pode pegar um quadro em transição: IR ligando, câmera girando) */
export class LiveCheck {
    /** "normal" desta câmera (média das conferências boas); null = ainda aprendendo */
    private baseline: number | null = null;
    private samples = 0;
    private bad = 0;
    private good = 0;
    state: LiveVerdict = 'unknown';
    /** última correlação medida (para a mensagem) */
    last: number | null = null;

    static LEARN = 3;
    /** abaixo do normal menos isso conta como "diferente" */
    static DROP = 0.3;
    /** e sempre abaixo disso */
    static MAX_BAD = 0.6;
    /** seguidas para mudar de estado */
    static STREAK = 3;
    /** normal abaixo disso: enquadramentos diferentes demais para comparar */
    static MIN_BASELINE = 0.6;

    /** conferências "diferentes" seguidas agora */
    get badStreak() { return this.bad; }

    get usable() { return this.baseline === null || this.baseline >= LiveCheck.MIN_BASELINE; }

    /** junta uma conferência; devolve o estado (muda só depois de STREAK seguidas) */
    add(corr: number): LiveVerdict {
        this.last = corr;
        const learning = this.samples < LiveCheck.LEARN;
        if (learning) {
            // primeiras: o normal é a média
            this.baseline = this.baseline === null ? corr : this.baseline + (corr - this.baseline) / (this.samples + 1);
            this.samples++;
        }
        const base = this.baseline ?? 1;
        const isBad = !learning && corr < Math.min(LiveCheck.MAX_BAD, base - LiveCheck.DROP);
        // depois, o normal só anda com o que se parece com ele: uma sequência de valores medianos não o puxa para baixo
        if (!learning && corr >= base - LiveCheck.DROP / 2) {
            this.baseline = base + 0.2 * (corr - base);
            this.samples++;
        }
        if (!this.usable) { this.state = 'unknown'; return this.state; }
        if (learning) return this.state;
        if (isBad) { this.bad++; this.good = 0; } else { this.good++; this.bad = 0; }
        if (this.bad >= LiveCheck.STREAK) this.state = 'notLive';
        else if (this.good >= LiveCheck.STREAK || (this.state === 'unknown' && this.good > 0)) this.state = 'live';
        return this.state;
    }

    reset() {
        this.bad = 0;
        this.good = 0;
        this.state = 'unknown';
    }
}
