/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Detecção de movimento por diferença de quadros (sem IA), barata o bastante para CPU antiga
 * 2026.12.19 - Refeita: compensa luz/exposição, trabalha por blocos com ruído aprendido e exige uma mancha (objeto)
 *
 * Entrada: o quadro de análise (640x360, BGR, ver ai.ts), reduzido aqui para 160x90 em cinza (média de 4x4).
 * Para cada quadro:
 *  1. luz e exposição: estima ganho e deslocamento de brilho do quadro em relação ao fundo (medianas, então um objeto
 *     ocupando parte da imagem não atrapalha) e compara já descontando isso. Nuvem, sol, a câmera reajustando a
 *     exposição: mudam a imagem toda de forma parecida e somem aqui;
 *  2. blocos de 5x5 (grade 32x18): um bloco "mexeu" se a diferença média passa do limiar E de 3x o ruído normal
 *     daquele bloco (aprendido: folhas e água viram ruído alto e pesam menos que a parede ao lado; o que mexe sem parar
 *     no mesmo lugar por ~30 s vira "normal");
 *  3. objeto = mancha de blocos vizinhos com tamanho mínimo (a sensibilidade). Bloco solto não conta;
 *  4. quase tudo mexeu ao mesmo tempo (infravermelho ligou, câmera mexeu): não é objeto, o fundo recomeça. O limite
 *     é alto (75%) porque, já sem a luz, um carro grande de perto não chega nisso;
 *  5. objeto em 2 quadros seguidos abre o movimento (objeto grande: no primeiro quadro, para não perder um carro
 *     passando rápido); `postSeconds` sem objeto fecha.
 * O fundo acompanha devagar o que não mexeu e muito devagar o que mexeu (um carro que estacionou vira fundo em ~1 min).
 * Cada abertura traz a caixa da área que mexeu, que a IA usa para olhar mais de perto.
 * 2026.12.20 - Imagem travando não é movimento:
 *  - quadro repetido (o filtro fps=N do ffmpeg completa com cópias do último quadro quando a câmera manda menos quadros
 *    ou trava) não é informação nova: não conta como "2 quadros seguidos", não mexe no fundo nem no ruído aprendido
 *    (antes, uma travada de alguns segundos ensinava "tudo parado", o ruído das folhas caía e elas disparavam quando a
 *    imagem voltava);
 *  - quadro estragado (perda de pacote: manchas cinzas/borradas até o próximo quadro-chave), avisado de fora por
 *    `glitch()` quando o ffmpeg reclama da decodificação: os quadros dos próximos GLITCH_MS não são analisados;
 *  - depois de travada, buraco ou quadro estragado, o objeto precisa aparecer em SETTLE quadros seguidos (sem o atalho
 *    do objeto grande no primeiro quadro);
 *  - câmera que reclama quase sempre (mais da metade dos quadros num minuto) não fica sem detecção: os avisos passam a
 *    ser ignorados até ela melhorar.
 * 2026.12.20 - `trace`: o que foi visto no último quadro (blocos, objetos, disparo), para o registro do movimento; e o
 *   fim do movimento diz por quanto tempo houve objeto (`objectMs`, `objectFrames`): piscada curta não é "outro".
 * 2026.12.21 - Imagem inteira "mexendo" depois de travada/troca da imagem lida: a Yoosee disparava a cada ~2 min um
 *   movimento de ~40 s sem nada na cena (meia imagem acesa, IA chamando o cone de pessoa). Era o olheiro voltando da
 *   imagem secundária para a principal e de volta: cada imagem tem enquadramento/nitidez próprios, e o fundo aprendido
 *   numa não serve para a outra. Agora:
 *  - `rebase()`: o olheiro trocou de imagem ou reconectou: o fundo recomeça (o ruído aprendido e o movimento em
 *    andamento ficam);
 *  - logo depois de travada, buraco ou quadro estragado (settle), mais de GLOBAL_AFTER_GAP dos blocos mexendo é troca
 *    da imagem (o fundo recomeça), não objeto. Fora disso continua 75%, para não perder o carro grande de perto.
 * 2026.12.21 - Máscara (zonas): com `setMask`, bloco fora das zonas não decide (nem conta na troca da imagem inteira).
 * 2026.12.21 - `recentObjects()`: as manchas (cada objeto que mexeu) do último instante, separadas. A IA confere o que
 *   achou contra elas: com manchas soltas pela imagem (IR, inseto), a caixa que junta tudo cobria quase a imagem toda e o
 *   palete parado "estava na área que mexeu".
 */
import { ANALYSIS_FRAME_BYTES, ANALYSIS_W, type Box } from './ai';

export const MOTION_W = 160;
export const MOTION_H = 90;
const CELL = 5;
const GW = MOTION_W / CELL; // 32
const GH = MOTION_H / CELL; // 18
const CELLS = GW * GH;

export function thresholds(sensitivity: number) {
    const s = Math.min(100, Math.max(1, sensitivity));
    const k = (100 - s) / 99; // 0 (máxima) .. 1 (mínima)
    return {
        /** diferença média de brilho (0..255) que um bloco precisa ter, já descontada a luz */
        cell: 4 + 12 * k,
        /** tamanho mínimo do objeto, em blocos (cada bloco = 1/576 da imagem) */
        minCells: Math.round(1 + 9 * k * k),
    };
}

export type MotionChange =
    | { type: 'start', at: number, score: number, box: Box }
    | { type: 'end', at: number, score: number, objectFrames: number, objectMs: number };

/** o que o detector viu no último quadro (para o registro do movimento); kind: s disparou, e terminou, g estragado, r troca da imagem */
export type MotionTrace = { at: number, active: Uint8Array | null, objects: Box[], on: boolean, kind?: 's' | 'e' | 'g' | 'r' };

export const MOTION_GRID = { w: GW, h: GH };

/** 640x360 BGR -> 160x90 cinza (média de blocos 4x4) */
export function toGray(frame: Uint8Array, out: Float32Array) {
    const f = ANALYSIS_W / MOTION_W; // 4
    for (let y = 0; y < MOTION_H; y++) {
        for (let x = 0; x < MOTION_W; x++) {
            let sum = 0;
            for (let dy = 0; dy < f; dy++) {
                let p = ((y * f + dy) * ANALYSIS_W + x * f) * 3;
                for (let dx = 0; dx < f; dx++, p += 3) sum += frame[p] + 2 * frame[p + 1] + frame[p + 2];
            }
            out[y * MOTION_W + x] = sum / (f * f * 4);
        }
    }
}

/** imagem integral de uma grade GWxGH */
function integral(v: Float32Array, out: Float64Array) {
    for (let y = 0; y < GH; y++) {
        let row = 0;
        for (let x = 0; x < GW; x++) {
            row += v[y * GW + x];
            out[(y + 1) * (GW + 1) + x + 1] = out[y * (GW + 1) + x + 1] + row;
        }
    }
}

/** média de `v` nos blocos em volta de (cx, cy), 7x7, sem o próprio */
function neighborhoodMean(v: Float32Array, sat: Float64Array, cx: number, cy: number): number {
    const x0 = Math.max(0, cx - 3), x1 = Math.min(GW - 1, cx + 3) + 1, y0 = Math.max(0, cy - 3), y1 = Math.min(GH - 1, cy + 3) + 1;
    const W = GW + 1;
    const sum = sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0] - v[cy * GW + cx];
    return sum / ((x1 - x0) * (y1 - y0) - 1);
}

export class MotionDetector {
    private bg: Float32Array | null = null;
    private gray = new Float32Array(MOTION_W * MOTION_H);
    private noise = new Float32Array(CELLS).fill(3);
    private cellDiff = new Float32Array(CELLS);
    private stats = { mg: new Float32Array(CELLS), mb: new Float32Array(CELLS), sg: new Float32Array(CELLS), sb: new Float32Array(CELLS), dm: new Float32Array(CELLS), dr: new Float32Array(CELLS), clip: new Float32Array(CELLS), sat: new Float64Array((GW + 1) * (GH + 1)), satR: new Float64Array((GW + 1) * (GH + 1)) };
    private active = new Uint8Array(CELLS);
    private frames = 0;
    private streak = 0;
    private on = false;
    private lastMotionAt = 0;
    private peak = 0;
    private th: ReturnType<typeof thresholds>;
    /** último quadro (cinza) que chegou, para reconhecer o repetido */
    private prev = new Float32Array(MOTION_W * MOTION_H);
    private hasPrev = false;
    /** hora do último quadro novo (não repetido) */
    private lastFreshAt = 0;
    /** quadros novos que ainda precisam passar sem atalho depois de uma travada / quadro estragado */
    private settle = 0;
    private glitchUntil = 0;
    /** janela de 1 min para saber se a câmera reclama quase sempre */
    private win = { start: 0, frames: 0, glitched: 0 };
    /** a câmera reclama quase sempre: os avisos de quadro estragado são ignorados */
    ignoringGlitches = false;
    /** quadros com objeto no movimento aberto, e o primeiro deles */
    private objectFrames = 0;
    private firstObjectAt = 0;
    /** o que foi visto no último quadro analisado (null = quadro repetido / nada analisado) */
    trace: MotionTrace | null = null;
    /** caixa da área que mexeu no último quadro com objeto */
    box: Box | null = null;
    /** manchas dos últimos quadros (hora em que foram vistas) */
    private recent: { at: number, boxes: Box[] }[] = [];
    /** quanto tempo uma mancha vale para a IA (a análise é de um quadro que pode ser um pouco anterior/posterior) */
    static RECENT_MS = 1500;

    /** as manchas (objetos que mexeram) vistas em [at - RECENT_MS, at + RECENT_MS] */
    recentObjects(at: number): Box[] {
        return this.recent.filter(r => Math.abs(r.at - at) <= MotionDetector.RECENT_MS).flatMap(r => r.boxes);
    }
    /** blocos que valem (1) — zonas; null = imagem inteira */
    private mask: Uint8Array | null = null;

    /** só estes blocos contam (MOTION_GRID, linha a linha); null = todos */
    setMask(mask: Uint8Array | null) {
        this.mask = mask && mask.length === CELLS && mask.some(v => v) ? mask : null;
    }

    /** quadros ignorados no começo (o fundo e o ruído ainda estão se formando) */
    static WARMUP = 8;
    /** absorção do fundo: blocos parados / com objeto */
    static ALPHA = 0.05;
    static ALPHA_ACTIVE = 0.004;
    /** acima disso (fração dos blocos) é troca de imagem, não objeto */
    static GLOBAL_CHANGE = 0.75;
    /** o mesmo, logo depois de travada/buraco/quadro estragado (settle): a imagem que volta pode ter mudado inteira */
    static GLOBAL_AFTER_GAP = 0.35;
    /** diferença média (0..255) abaixo da qual o quadro é cópia do anterior */
    static DUP_EPS = 0.05;
    /** sem quadro novo por mais que isso: houve travada/buraco */
    static GAP_MS = 2500;
    /** quanto tempo depois do último aviso de decodificação os quadros ficam sob suspeita */
    static GLITCH_MS = 4000;
    /** quadros seguidos com objeto exigidos depois de travada / quadro estragado */
    static SETTLE = 3;

    constructor(sensitivity: number, private postMs: number) {
        this.th = thresholds(sensitivity);
    }

    get isActive() { return this.on; }

    /** o ffmpeg reclamou da decodificação: os quadros dos próximos GLITCH_MS podem estar estragados */
    glitch(now = Date.now()) {
        if (!this.ignoringGlitches) this.glitchUntil = Math.max(this.glitchUntil, now + MotionDetector.GLITCH_MS);
    }

    /** conta os quadros da janela de 1 min; ao virar, decide se os avisos passam a ser ignorados */
    private countWindow(now: number, glitched: boolean) {
        if (now - this.win.start >= 60_000) {
            if (this.win.frames >= 20) this.ignoringGlitches = this.win.glitched > this.win.frames * 0.5;
            this.win = { start: now, frames: 0, glitched: 0 };
            if (this.ignoringGlitches) this.glitchUntil = 0;
        }
        this.win.frames++;
        if (glitched) this.win.glitched++;
    }

    /** Processa um quadro de análise (ANALYSIS_FRAME_BYTES). Retorna a mudança de estado, se houver. */
    push(frame: Uint8Array, now = Date.now()): MotionChange | null {
        if (frame.length !== ANALYSIS_FRAME_BYTES) return null;
        this.trace = null;
        const g = this.gray;
        toGray(frame, g);
        // cópia do quadro anterior: nada de novo (só o relógio do fim do movimento anda)
        if (this.hasPrev) {
            let d = 0;
            for (let i = 0; i < g.length; i++) d += Math.abs(g[i] - this.prev[i]);
            if (d / g.length < MotionDetector.DUP_EPS) return this.checkEnd(now);
        }
        this.prev.set(g);
        this.hasPrev = true;
        if (this.lastFreshAt && now - this.lastFreshAt > MotionDetector.GAP_MS) this.settle = MotionDetector.SETTLE;
        this.lastFreshAt = now;
        // quadro possivelmente estragado: não compara nem ensina o fundo
        const glitched = now < this.glitchUntil;
        this.countWindow(now, glitched);
        if (glitched) {
            this.streak = 0;
            this.settle = MotionDetector.SETTLE;
            this.trace = { at: now, active: null, objects: [], on: this.on, kind: 'g' };
            return this.checkEnd(now);
        }
        this.frames++;
        if (!this.bg) {
            this.bg = Float32Array.from(g);
            return null;
        }
        const bg = this.bg;

        // 1. por bloco: média e contraste, do quadro e do fundo
        const { cell: cellTh } = this.th;
        const st = this.stats;
        for (let cy = 0; cy < GH; cy++) {
            for (let cx = 0; cx < GW; cx++) {
                let sg = 0, sb = 0, qg = 0, qb = 0, clip = 0;
                for (let y = cy * CELL; y < cy * CELL + CELL; y++) {
                    for (let x = cx * CELL, i = y * MOTION_W + x; x < cx * CELL + CELL; x++, i++) {
                        sg += g[i]; sb += bg[i]; qg += g[i] * g[i]; qb += bg[i] * bg[i];
                        if (g[i] < 6 || g[i] > 249 || bg[i] < 6 || bg[i] > 249) clip++;
                    }
                }
                const k = CELL * CELL, c = cy * GW + cx;
                const mg = sg / k, mb = sb / k;
                st.mg[c] = mg; st.mb[c] = mb;
                st.sg[c] = Math.sqrt(Math.max(0, qg / k - mg * mg));
                st.sb[c] = Math.sqrt(Math.max(0, qb / k - mb * mb));
                st.clip[c] = clip / k;
            }
        }
        // 2. diferença de cada bloco, sem a luz:
        //  - estrutura: o desenho do bloco, com o brilho médio e o contraste dele já descontados (luz que muda, mesmo
        //    desigual — sombra, lâmpada estourada, exposição — não muda o desenho; um objeto que entra, muda);
        //  - brilho: quanto o bloco mudou A MAIS que os vizinhos (pega objeto liso, de cor única; luz muda parecido
        //    numa região inteira e se anula).
        //  Bloco quase preto ou estourado (no quadro ou no fundo, inclusive em parte) não tem informação: não decide.
        // mudança de brilho de cada bloco, nos dois jeitos que a luz muda: somando (diferença) e multiplicando (razão,
        // em log). Imagem integral de cada um: média da vizinhança em tempo constante
        for (let c = 0; c < CELLS; c++) {
            st.dm[c] = st.mg[c] - st.mb[c];
            st.dr[c] = Math.log((st.mg[c] + 8) / (st.mb[c] + 8));
        }
        integral(st.dm, st.sat);
        integral(st.dr, st.satR);
        let nActive = 0, nValid = 0;
        for (let cy = 0; cy < GH; cy++) {
            for (let cx = 0; cx < GW; cx++) {
                const c = cy * GW + cx;
                const mg = st.mg[c], mb = st.mb[c];
                const valid = mg > 12 && mg < 243 && mb > 12 && mb < 243 && st.clip[c] < 0.2 && (!this.mask || this.mask[c] === 1);
                let m = 0;
                if (valid) {
                    nValid++;
                    const kc = st.sg[c] > 4 && st.sb[c] > 4 ? Math.min(2, Math.max(0.5, st.sb[c] / st.sg[c])) : 1;
                    let sum = 0;
                    for (let y = cy * CELL; y < cy * CELL + CELL; y++) {
                        for (let x = cx * CELL, i = y * MOTION_W + x; x < cx * CELL + CELL; x++, i++) sum += Math.abs((g[i] - mg) * kc - (bg[i] - mb));
                    }
                    const structure = sum / (CELL * CELL);
                    // fora do que a luz explicaria pelos vizinhos, nos dois jeitos (em brilho 0..255, como o limiar)
                    const add = Math.abs(st.dm[c] - neighborhoodMean(st.dm, st.sat, cx, cy));
                    const mul = Math.abs(st.dr[c] - neighborhoodMean(st.dr, st.satR, cx, cy)) * mb;
                    const local = Math.min(add, mul) * 0.6;
                    m = Math.max(structure, local);
                }
                this.cellDiff[c] = m;
                const hit = valid && m > cellTh && m > 3 * this.noise[c];
                this.active[c] = hit ? 1 : 0;
                if (hit) nActive++;
            }
        }

        // 4. troca da imagem inteira
        const globalTh = this.settle > 0 ? MotionDetector.GLOBAL_AFTER_GAP : MotionDetector.GLOBAL_CHANGE;
        if (nActive > Math.max(1, nValid) * globalTh) {
            bg.set(g);
            this.streak = 0;
            if (this.settle > 0) this.settle--;
            this.trace = { at: now, active: null, objects: [], on: this.on, kind: 'r' };
            return this.checkEnd(now);
        }

        // ruído normal de cada bloco: rápido nos que não mexeram; devagar (~30 s) nos que mexem sem parar, senão folhas
        // ao vento disparariam para sempre
        for (let c = 0; c < CELLS; c++) {
            const r = this.active[c] ? 0.002 : 0.03;
            this.noise[c] = Math.max(1, this.noise[c] + r * (this.cellDiff[c] - this.noise[c]));
        }
        for (let cy = 0; cy < GH; cy++) {
            for (let cx = 0; cx < GW; cx++) {
                const a = this.active[cy * GW + cx] ? MotionDetector.ALPHA_ACTIVE : MotionDetector.ALPHA;
                for (let y = cy * CELL; y < cy * CELL + CELL; y++) {
                    for (let x = cx * CELL, i = y * MOTION_W + x; x < cx * CELL + CELL; x++, i++) {
                        // o fundo vai para o quadro atual já na luz de agora (senão a luz voltaria como diferença)
                        bg[i] += a * (g[i] - bg[i]);
                    }
                }
            }
        }

        if (this.frames <= MotionDetector.WARMUP) return null;

        // 3. manchas
        const blobs = this.blobs();
        const big = blobs.filter(b => b.cells >= this.th.minCells);
        this.trace = { at: now, active: nActive ? this.active : null, objects: big.map(b => [b.x0 / GW, b.y0 / GH, (b.x1 - b.x0 + 1) / GW, (b.y1 - b.y0 + 1) / GH]), on: this.on };
        this.recent = this.recent.filter(r => now - r.at <= 2 * MotionDetector.RECENT_MS);
        if (this.trace.objects.length) this.recent.push({ at: now, boxes: this.trace.objects });
        if (big.length) {
            let x0 = GW, y0 = GH, x1 = 0, y1 = 0, cells = 0;
            for (const b of big) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); cells += b.cells; }
            this.box = [x0 / GW, y0 / GH, (x1 - x0 + 1) / GW, (y1 - y0 + 1) / GH];
            const score = cells / CELLS;
            this.streak++;
            if (this.streak === 1 && !this.on) this.firstObjectAt = now;
            if (this.on) this.objectFrames++;
            this.lastMotionAt = now;
            this.peak = Math.max(this.peak, score);
            const largest = Math.max(...big.map(b => b.cells));
            const confirmed = this.settle > 0
                ? this.streak >= MotionDetector.SETTLE
                : this.streak >= 2 || largest >= Math.max(6, this.th.minCells * 3);
            if (this.settle > 0) this.settle--;
            if (!this.on && confirmed) {
                this.on = true;
                this.objectFrames = this.streak;
                this.trace.on = true;
                this.trace.kind = 's';
                return { type: 'start', at: now, score, box: this.box };
            }
            return null;
        }
        this.streak = 0;
        if (this.settle > 0) this.settle--;
        return this.checkEnd(now);
    }

    /** componentes conexos (vizinhança de 8) dos blocos que mexeram */
    private blobs() {
        const seen = new Uint8Array(CELLS);
        const out: { cells: number, x0: number, y0: number, x1: number, y1: number }[] = [];
        const stack: number[] = [];
        for (let s = 0; s < CELLS; s++) {
            if (!this.active[s] || seen[s]) continue;
            const b = { cells: 0, x0: GW, y0: GH, x1: 0, y1: 0 };
            stack.push(s);
            seen[s] = 1;
            while (stack.length) {
                const c = stack.pop()!;
                const cx = c % GW, cy = (c / GW) | 0;
                b.cells++;
                b.x0 = Math.min(b.x0, cx); b.x1 = Math.max(b.x1, cx); b.y0 = Math.min(b.y0, cy); b.y1 = Math.max(b.y1, cy);
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const nx = cx + dx, ny = cy + dy;
                        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
                        const nc = ny * GW + nx;
                        if (this.active[nc] && !seen[nc]) { seen[nc] = 1; stack.push(nc); }
                    }
                }
            }
            out.push(b);
        }
        return out;
    }

    private checkEnd(now: number): MotionChange | null {
        if (this.on && now - this.lastMotionAt >= this.postMs) {
            if (this.trace) { this.trace.kind = 'e'; this.trace.on = false; } else this.trace = { at: now, active: null, objects: [], on: false, kind: 'e' };
            return this.close(this.lastMotionAt);
        }
        return null;
    }

    private close(at: number): MotionChange {
        this.on = false;
        const score = this.peak;
        this.peak = 0;
        return { type: 'end', at, score, objectFrames: this.objectFrames, objectMs: Math.max(0, this.lastMotionAt - this.firstObjectAt) };
    }

    /**
     * O olheiro passou a ler outra imagem (principal/secundária) ou reconectou: o fundo recomeça do próximo quadro
     * (com aquecimento). O ruído aprendido e o movimento em andamento ficam (o fim vem por postSeconds, como sempre).
     */
    rebase() {
        this.bg = null;
        this.frames = 0;
        this.streak = 0;
        this.hasPrev = false;
        this.lastFreshAt = 0;
        this.settle = MotionDetector.SETTLE;
    }

    /** a câmera parou de mandar quadros: fecha o movimento aberto */
    flush(now = Date.now()): MotionChange | null {
        this.bg = null;
        this.frames = 0;
        this.streak = 0;
        this.box = null;
        this.recent = [];
        this.hasPrev = false;
        this.lastFreshAt = 0;
        this.settle = 0;
        this.glitchUntil = 0;
        this.trace = null;
        if (!this.on) return null;
        return this.close(Math.min(now, this.lastMotionAt || now));
    }
}
