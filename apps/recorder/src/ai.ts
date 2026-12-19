/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Identificação do que se moveu (pessoa, veículo, animal) com IA na CPU
 *
 * Modelo: YOLOX-tiny (Megvii, Apache-2.0, treinado no COCO), em ONNX, rodando no onnxruntime-node (MIT). Só roda quando
 * a detecção de movimento dispara, sobre o mesmo quadro de análise (640x360, BGR) que ela usa.
 *  - passada 1: a imagem inteira reduzida para 416x234 (+ faixa cinza até 416x416);
 *  - passada 2 (se a área que mexeu é pequena): um recorte quadrado em volta dela, ampliado para 416x416, para quem está
 *    longe.
 * Saída em coordenadas normalizadas do quadro de análise (0..1).
 *
 * Fila única para todas as câmeras (a CPU é uma só): no máximo um pedido pendente por câmera (o novo substitui o
 * antigo, que responde null). Sem modelo / falha ao carregar: `available` fica false com o motivo em `error`, e quem
 * chama grava todo movimento (nunca deixa de gravar por causa da IA).
 */
import fs from 'node:fs';
import os from 'node:os';
import LogSystem from './log';

export const ANALYSIS_W = 640;
export const ANALYSIS_H = 360;
export const ANALYSIS_FRAME_BYTES = ANALYSIS_W * ANALYSIS_H * 3;

export const DETECT_LABELS = ['person', 'vehicle', 'animal'] as const;
export type DetectLabel = typeof DETECT_LABELS[number];

/** [x, y, largura, altura], normalizados (0..1) */
export type Box = [number, number, number, number];
export type Detection = { label: DetectLabel, cls: number, score: number, box: Box };

const SIZE = 416;
const STRIDES = [8, 16, 32];
const PAD = 114;
/** confiança mínima por rótulo (pessoa um pouco mais exigente: é o que mais gera alarme) */
const MIN_SCORE: Record<DetectLabel, number> = { person: 0.5, vehicle: 0.45, animal: 0.45 };
const NMS_IOU = 0.45;

/** classe COCO -> rótulo do app (o resto do COCO é ignorado: cadeira, garrafa...) */
export function labelOf(cls: number): DetectLabel | null {
    if (cls === 0) return 'person';
    if (cls === 1 || cls === 2 || cls === 3 || cls === 5 || cls === 7) return 'vehicle'; // bicicleta, carro, moto, ônibus, caminhão
    if (cls >= 14 && cls <= 23) return 'animal'; // ave, gato, cão, cavalo, ovelha, vaca, elefante, urso, zebra, girafa
    return null;
}

export function iou(a: Box, b: Box): number {
    const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
    const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const uni = a[2] * a[3] + b[2] * b[3] - inter;
    return uni > 0 ? inter / uni : 0;
}

/** fração da caixa `a` que fica dentro de `b` */
export function coverage(a: Box, b: Box): number {
    const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
    const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
    const area = a[2] * a[3];
    return area > 0 ? (Math.max(0, x2 - x1) * Math.max(0, y2 - y1)) / area : 0;
}

export function nms(dets: Detection[], thr = NMS_IOU): Detection[] {
    const out: Detection[] = [];
    for (const d of [...dets].sort((a, b) => b.score - a.score)) {
        if (!out.some(o => o.label === d.label && iou(o.box, d.box) > thr)) out.push(d);
    }
    return out;
}

/**
 * Monta a entrada (1x3x416x416, BGR, 0..255, sem normalização: o que o YOLOX espera) a partir de uma região do quadro.
 * Região em pixels do quadro de análise; escala = 416 / maior lado da região (o que sobra fica cinza).
 */
export function prepare(frame: Uint8Array, rx: number, ry: number, rw: number, rh: number): { input: Float32Array, scale: number } {
    const scale = SIZE / Math.max(rw, rh);
    const input = new Float32Array(3 * SIZE * SIZE).fill(PAD);
    const ow = Math.min(SIZE, Math.round(rw * scale));
    const oh = Math.min(SIZE, Math.round(rh * scale));
    const plane = SIZE * SIZE;
    for (let y = 0; y < oh; y++) {
        // bilinear (reduzir 640 -> 416 com vizinho mais próximo serrilha e piora a detecção de coisas finas)
        const fy = Math.min(rh - 1, Math.max(0, (y + 0.5) / scale - 0.5)) + ry;
        const y0 = Math.floor(fy), y1 = Math.min(ANALYSIS_H - 1, y0 + 1), wy = fy - y0;
        for (let x = 0; x < ow; x++) {
            const fx = Math.min(rw - 1, Math.max(0, (x + 0.5) / scale - 0.5)) + rx;
            const x0 = Math.floor(fx), x1 = Math.min(ANALYSIS_W - 1, x0 + 1), wx = fx - x0;
            const a = (y0 * ANALYSIS_W + x0) * 3, b = (y0 * ANALYSIS_W + x1) * 3, c = (y1 * ANALYSIS_W + x0) * 3, d = (y1 * ANALYSIS_W + x1) * 3;
            const o = y * SIZE + x;
            for (let ch = 0; ch < 3; ch++) {
                const top = frame[a + ch] * (1 - wx) + frame[b + ch] * wx;
                const bot = frame[c + ch] * (1 - wx) + frame[d + ch] * wx;
                input[ch * plane + o] = top * (1 - wy) + bot * wy;
            }
        }
    }
    return { input, scale };
}

/** Decodifica a saída do YOLOX (grades de 8/16/32 px) para caixas no quadro de análise */
export function decode(out: Float32Array, rx: number, ry: number, scale: number): Detection[] {
    const dets: Detection[] = [];
    let row = 0;
    for (const s of STRIDES) {
        const g = SIZE / s;
        for (let gy = 0; gy < g; gy++) {
            for (let gx = 0; gx < g; gx++, row++) {
                const p = row * 85;
                const obj = out[p + 4];
                if (obj < 0.25) continue;
                let best = 0, cls = -1;
                for (let k = 0; k < 80; k++) if (out[p + 5 + k] > best) { best = out[p + 5 + k]; cls = k; }
                const label = labelOf(cls);
                const score = obj * best;
                if (!label || score < MIN_SCORE[label]) continue;
                const cx = (out[p] + gx) * s, cy = (out[p + 1] + gy) * s;
                const w = Math.exp(out[p + 2]) * s, h = Math.exp(out[p + 3]) * s;
                // de volta ao quadro de análise, normalizado e recortado na imagem
                const x0 = Math.max(0, (cx - w / 2) / scale + rx), y0 = Math.max(0, (cy - h / 2) / scale + ry);
                const x1 = Math.min(ANALYSIS_W, (cx + w / 2) / scale + rx), y1 = Math.min(ANALYSIS_H, (cy + h / 2) / scale + ry);
                if (x1 <= x0 || y1 <= y0) continue;
                dets.push({ label, cls, score, box: [x0 / ANALYSIS_W, y0 / ANALYSIS_H, (x1 - x0) / ANALYSIS_W, (y1 - y0) / ANALYSIS_H] });
            }
        }
    }
    return dets;
}

/**
 * Recorte quadrado em volta da área do movimento (pixels do quadro), ou null se ela já é grande. O lado é ~3x o
 * tamanho da área (entre 160 e 416 px): coisa pequena e longe ganha zoom de até 2,6x, e o modelo a enxerga.
 */
export function focusRegion(focus: Box | null): [number, number, number, number] | null {
    if (!focus) return null;
    const fw = focus[2] * ANALYSIS_W, fh = focus[3] * ANALYSIS_H;
    if (fw > SIZE * 0.6 || fh > ANALYSIS_H * 0.6) return null; // a passada inteira já vê bem
    const side = Math.round(Math.min(ANALYSIS_H, SIZE, Math.max(160, Math.max(fw, fh) * 3)));
    const cx = (focus[0] + focus[2] / 2) * ANALYSIS_W;
    const cy = (focus[1] + focus[3] / 2) * ANALYSIS_H;
    const x = Math.round(Math.min(ANALYSIS_W - side, Math.max(0, cx - side / 2)));
    const y = Math.round(Math.min(ANALYSIS_H - side, Math.max(0, cy - side / 2)));
    return [x, y, side, side];
}

// ─── Sessão e fila ─────────────────────────────────────────────────────────

type Ort = typeof import('onnxruntime-node');
type Job = { cameraId: number, frame: Uint8Array, focus: Box | null, resolve: (d: Detection[] | null) => void };

class ObjectDetectorService {
    available = false;
    error: string | null = 'carregando';
    /** tempo médio de uma análise (ms), para o log */
    avgMs = 0;
    private ort: Ort | null = null;
    private session: import('onnxruntime-node').InferenceSession | null = null;
    private loading: Promise<void> | null = null;
    private queue: Job[] = [];
    private busy = false;

    /** carrega o modelo (uma vez); falha = IA indisponível, com o motivo */
    load(modelPath: string | null, threads: number) {
        this.loading ??= (async () => {
            try {
                if (!modelPath || !fs.existsSync(modelPath)) throw new Error(`modelo não encontrado${modelPath ? ` (${modelPath})` : ''}`);
                this.ort = await import('onnxruntime-node');
                this.session = await this.ort.InferenceSession.create(modelPath, {
                    intraOpNumThreads: threads,
                    interOpNumThreads: 1,
                    graphOptimizationLevel: 'all',
                    executionProviders: ['cpu'],
                });
                this.available = true;
                this.error = null;
                LogSystem.info(261219090101, `identificação por IA pronta (YOLOX-tiny, ${threads} thread(s))`);
            } catch (e) {
                this.available = false;
                this.error = (e as Error).message;
                LogSystem.warn(261219090102, `identificação por IA indisponível: ${this.error}. Todo movimento será gravado.`);
            }
        })();
        return this.loading;
    }

    /** Analisa um quadro (BGR 640x360). null = descartado (chegou um mais novo da mesma câmera) ou IA fora. */
    detect(cameraId: number, frame: Uint8Array, focus: Box | null): Promise<Detection[] | null> {
        if (!this.available) return Promise.resolve(null);
        return new Promise(resolve => {
            const old = this.queue.findIndex(j => j.cameraId === cameraId);
            if (old >= 0) this.queue.splice(old, 1)[0].resolve(null);
            this.queue.push({ cameraId, frame, focus, resolve });
            void this.pump();
        });
    }

    private async pump() {
        if (this.busy) return;
        this.busy = true;
        try {
            for (let job = this.queue.shift(); job; job = this.queue.shift()) {
                const t0 = performance.now();
                try {
                    job.resolve(await this.run(job.frame, job.focus));
                } catch (e) {
                    LogSystem.warn(261219090103, `análise por IA falhou: ${(e as Error).message}`, { cameraId: job.cameraId });
                    job.resolve(null);
                }
                const ms = performance.now() - t0;
                this.avgMs = this.avgMs ? this.avgMs * 0.9 + ms * 0.1 : ms;
            }
        } finally {
            this.busy = false;
        }
    }

    private async run(frame: Uint8Array, focus: Box | null): Promise<Detection[]> {
        const regions: [number, number, number, number][] = [[0, 0, ANALYSIS_W, ANALYSIS_H]];
        const f = focusRegion(focus);
        if (f) regions.push(f);
        const all: Detection[] = [];
        for (const [x, y, w, h] of regions) {
            const { input, scale } = prepare(frame, x, y, w, h);
            const name = this.session!.inputNames[0];
            const res = await this.session!.run({ [name]: new this.ort!.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
            const out = res[this.session!.outputNames[0]].data as Float32Array;
            all.push(...decode(out, x, y, scale));
        }
        return nms(all);
    }
}

export const objectDetector = new ObjectDetectorService();

/** threads da IA: metade dos núcleos, entre 1 e 4 (deixa CPU para o ffmpeg e o resto do servidor) */
export const defaultAiThreads = () => Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
