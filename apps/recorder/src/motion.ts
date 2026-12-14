/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Detecção de movimento por diferença de quadros (sem IA), barata o bastante para CPU antiga
 *
 * O ffmpeg entrega a imagem secundária reduzida (160x90, tons de cinza, poucos quadros/s, com um leve desfoque que
 * tira o chiado). Para cada quadro:
 *  1. compara cada pixel com o "fundo" (média móvel dos quadros anteriores);
 *  2. fração de pixels que mudou mais que o limiar = intensidade do movimento;
 *  3. mudou quase tudo de uma vez (luz acendeu, câmera trocou para infravermelho): não é movimento, o fundo recomeça;
 *  4. movimento em 2 quadros seguidos abre o evento; `postSeconds` sem movimento fecha.
 * Sensibilidade 1..100: quanto maior, menor a diferença por pixel e a área que contam como movimento.
 */

export const MOTION_W = 160;
export const MOTION_H = 90;
export const MOTION_FRAME_BYTES = MOTION_W * MOTION_H;

export function thresholds(sensitivity: number) {
    const s = Math.min(100, Math.max(1, sensitivity));
    return {
        /** diferença mínima de brilho (0..255) para um pixel contar como mudado */
        pixel: Math.round(45 - s * 0.3),
        /** fração mínima da imagem mudada para contar como movimento */
        area: 0.002 + ((100 - s) / 100) * 0.04,
    };
}

export type MotionChange =
    | { type: 'start', at: number, score: number }
    | { type: 'end', at: number, score: number };

export class MotionDetector {
    private bg: Float32Array | null = null;
    private frames = 0;
    private streak = 0;
    private active = false;
    private lastMotionAt = 0;
    private peak = 0;
    private th: { pixel: number, area: number };

    /** quadros ignorados no começo (o fundo ainda está se formando) */
    static WARMUP = 8;
    /** velocidade com que o fundo absorve mudanças lentas (sombra, nuvem) */
    static ALPHA = 0.05;
    /** acima disso é troca de luz, não movimento */
    static LIGHT_CHANGE = 0.6;

    constructor(sensitivity: number, private postMs: number) {
        this.th = thresholds(sensitivity);
    }

    get isActive() { return this.active; }

    /** Processa um quadro (MOTION_FRAME_BYTES bytes). Retorna a mudança de estado, se houver. */
    push(frame: Uint8Array, now = Date.now()): MotionChange | null {
        if (frame.length !== MOTION_FRAME_BYTES) return null;
        this.frames++;
        if (!this.bg) {
            this.bg = Float32Array.from(frame);
            return null;
        }
        const bg = this.bg;
        let changed = 0;
        for (let i = 0; i < frame.length; i++) {
            if (Math.abs(frame[i] - bg[i]) > this.th.pixel) changed++;
        }
        const ratio = changed / frame.length;

        if (ratio > MotionDetector.LIGHT_CHANGE) {
            bg.set(frame);
            this.streak = 0;
            return this.checkEnd(now);
        }
        const a = MotionDetector.ALPHA;
        for (let i = 0; i < frame.length; i++) bg[i] = bg[i] * (1 - a) + frame[i] * a;

        if (this.frames <= MotionDetector.WARMUP) return null;

        if (ratio >= this.th.area) {
            this.streak++;
            this.lastMotionAt = now;
            this.peak = Math.max(this.peak, ratio);
            if (!this.active && this.streak >= 2) {
                this.active = true;
                return { type: 'start', at: now, score: ratio };
            }
            return null;
        }
        this.streak = 0;
        return this.checkEnd(now);
    }

    private checkEnd(now: number): MotionChange | null {
        if (this.active && now - this.lastMotionAt >= this.postMs) {
            this.active = false;
            const score = this.peak;
            this.peak = 0;
            return { type: 'end', at: this.lastMotionAt, score };
        }
        return null;
    }

    /** a câmera parou de mandar quadros: fecha o evento aberto */
    flush(now = Date.now()): MotionChange | null {
        this.bg = null;
        this.frames = 0;
        this.streak = 0;
        if (!this.active) return null;
        this.active = false;
        const score = this.peak;
        this.peak = 0;
        return { type: 'end', at: Math.min(now, this.lastMotionAt || now), score };
    }
}
