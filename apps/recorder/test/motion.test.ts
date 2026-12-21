/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Detector de movimento: cenas sintéticas com os casos que davam errado (luz, exposição, carro grande)
 * 2026.12.20 - Imagem travando: quadros repetidos, travada com folhas, quadro estragado
 * 2026.12.21 - Troca da imagem lida (secundária <-> principal) depois de quadros estragados, e rebase()
 * 2026.12.21 - Máscara das zonas: movimento fora não dispara, dentro sim
 */
import { describe, expect, it } from 'vitest';
import { ANALYSIS_FRAME_BYTES, ANALYSIS_H, ANALYSIS_W } from '../src/ai';
import { MOTION_GRID, MotionDetector, thresholds, type MotionChange } from '../src/motion';

/** gerador determinístico */
function rng(seed: number) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** fundo com textura (parede, chão, árvore...) em BGR */
function scene(): Uint8Array {
    const f = new Uint8Array(ANALYSIS_FRAME_BYTES);
    for (let y = 0; y < ANALYSIS_H; y++) {
        for (let x = 0; x < ANALYSIS_W; x++) {
            const v = 110 + 40 * Math.sin(x / 23) * Math.cos(y / 17) + 25 * Math.sin((x + y) / 7) + (y > 240 ? -30 : 0);
            const p = (y * ANALYSIS_W + x) * 3;
            f[p] = v * 0.9; f[p + 1] = v; f[p + 2] = v * 1.1;
        }
    }
    return f;
}

type Obj = { x: number, y: number, w: number, h: number, color: [number, number, number] };

/** um quadro: fundo + objetos + luz (ganho/deslocamento) + chiado do sensor (+ região de "folhas") */
function frame(bg: Uint8Array, r: () => number, opts: { objs?: Obj[], gain?: number, offset?: number, leaves?: boolean } = {}) {
    const f = Uint8Array.from(bg);
    for (const o of opts.objs ?? []) {
        for (let y = Math.max(0, o.y); y < Math.min(ANALYSIS_H, o.y + o.h); y++) {
            for (let x = Math.max(0, o.x); x < Math.min(ANALYSIS_W, o.x + o.w); x++) {
                const p = (y * ANALYSIS_W + x) * 3;
                const t = ((x >> 3) + (y >> 3)) & 1 ? 1 : 0.7; // objeto com textura
                f[p] = o.color[0] * t; f[p + 1] = o.color[1] * t; f[p + 2] = o.color[2] * t;
            }
        }
    }
    const gain = opts.gain ?? 1, offset = opts.offset ?? 0;
    for (let i = 0; i < f.length; i++) f[i] = Math.max(0, Math.min(255, Math.round(f[i] * gain + offset + (r() - 0.5) * 6)));
    if (opts.leaves) {
        // canto superior esquerdo: folhas balançando (brilho muda forte, aleatório, sempre)
        for (let y = 10; y < 90; y++) for (let x = 10; x < 110; x++) {
            const p = (y * ANALYSIS_W + x) * 3;
            const v = r() < 0.5 ? 40 : 200;
            f[p] = f[p + 1] = f[p + 2] = v;
        }
    }
    return f;
}

/** roda N quadros a 4/s e devolve as mudanças */
function run(det: MotionDetector, frames: Uint8Array[], t0 = 0) {
    const out: (MotionChange & { i: number })[] = [];
    frames.forEach((f, i) => { const c = det.push(f, t0 + i * 250); if (c) out.push({ ...c, i }); });
    return out;
}

const bg = scene();
const warm = (r: () => number, n = 12, o: Parameters<typeof frame>[2] = {}) => Array.from({ length: n }, () => frame(bg, r, o));

describe('thresholds', () => {
    it('sensibilidade maior = limiar e objeto mínimo menores', () => {
        expect(thresholds(90).cell).toBeLessThan(thresholds(10).cell);
        expect(thresholds(100).minCells).toBe(1);
        expect(thresholds(1).minCells).toBe(10);
        expect(thresholds(50).minCells).toBe(3);
    });
});

describe('MotionDetector', () => {
    it('cena parada com chiado: nada', () => {
        expect(run(new MotionDetector(50, 2000), warm(rng(1), 60))).toEqual([]);
    });

    it('luz do dia mudando devagar (nuvem/sol, -45% em 10 s): nada', () => {
        const r = rng(2);
        const frames = [...warm(r), ...Array.from({ length: 40 }, (_, i) => frame(bg, r, { gain: 1 - 0.45 * (i / 39) }))];
        expect(run(new MotionDetector(80, 2000), frames)).toEqual([]);
    });

    it('câmera reajusta a exposição de uma vez (+35% e +12): nada', () => {
        const r = rng(3);
        const frames = [...warm(r), ...Array.from({ length: 20 }, () => frame(bg, r, { gain: 1.35, offset: 12 }))];
        expect(run(new MotionDetector(80, 2000), frames)).toEqual([]);
    });

    it('infravermelho liga (imagem inteira troca): nada', () => {
        const r = rng(4);
        const inverted = bg.map(v => 255 - v);
        const frames = [...warm(r), ...Array.from({ length: 20 }, () => frame(inverted, r))];
        expect(run(new MotionDetector(80, 2000), frames)).toEqual([]);
    });

    it('pessoa pequena e longe (24x60 px) andando: detecta, com a caixa no lugar certo', () => {
        const r = rng(5);
        const frames = [...warm(r), ...Array.from({ length: 12 }, (_, i) => frame(bg, r, { objs: [{ x: 400 + i * 6, y: 200, w: 24, h: 60, color: [60, 80, 200] }] }))];
        const ch = run(new MotionDetector(50, 2000), frames);
        expect(ch[0]?.type).toBe('start');
        const box = (ch[0] as { box: number[] }).box;
        expect(box[0]).toBeGreaterThan(0.55);
        expect(box[0]).toBeLessThan(0.72);
        expect(box[1]).toBeGreaterThan(0.45);
    });

    it('carro grande e rápido (300x200 px, atravessa em 1 s): detecta já no primeiro quadro', () => {
        const r = rng(6);
        const frames = [...warm(r), ...[0, 1, 2, 3].map(i => frame(bg, r, { objs: [{ x: -300 + i * 300, y: 140, w: 300, h: 200, color: [30, 30, 230] }] })), ...warm(r, 4)];
        const ch = run(new MotionDetector(20, 2000), frames);
        expect(ch[0]?.type).toBe('start');
        expect(ch[0].i).toBe(13); // 12: ainda fora da imagem; 13: primeiro quadro em que aparece
    });

    it('carro enorme de perto (60% da imagem) junto com reajuste de exposição: detecta (antes era "troca de luz")', () => {
        const r = rng(7);
        const frames = [...warm(r), ...[0, 1, 2].map(i => frame(bg, r, { gain: 0.8, objs: [{ x: 40 + i * 20, y: 40, w: 480, h: 290, color: [200, 200, 200] }] }))];
        const ch = run(new MotionDetector(20, 2000), frames);
        expect(ch[0]?.type).toBe('start');
    });

    it('folhas balançando sem parar: param de disparar sozinhas, e a pessoa ao lado continua sendo vista', () => {
        const r = rng(8);
        const det = new MotionDetector(50, 1000);
        // 2 min de folhas
        const leaves = Array.from({ length: 480 }, () => frame(bg, r, { leaves: true }));
        const ch1 = run(det, [...warm(r), ...leaves]);
        const lastStart = ch1.filter(c => c.type === 'start').at(-1)?.i ?? -1;
        const lastEnd = ch1.filter(c => c.type === 'end').at(-1)?.i ?? -1;
        expect(lastEnd).toBeGreaterThan(lastStart); // terminou e não recomeçou
        expect(lastStart).toBeLessThan(12 + 200); // parou de disparar em menos de ~50 s
        // pessoa passando do outro lado da imagem
        const person = Array.from({ length: 8 }, (_, i) => frame(bg, r, { leaves: true, objs: [{ x: 450 + i * 8, y: 180, w: 30, h: 80, color: [40, 160, 40] }] }));
        const ch2 = run(det, person, 1e6);
        expect(ch2[0]?.type).toBe('start');
    }, 60_000);

    it('quadro estranho isolado repetido pelo fps=4 (câmera mais lenta): nada', () => {
        const r = rng(10);
        const odd = frame(bg, r, { objs: [{ x: 300, y: 150, w: 20, h: 60, color: [200, 50, 50] }] });
        const frames = [...warm(r, 20), odd, odd, odd, ...warm(r, 20)];
        expect(run(new MotionDetector(50, 2000), frames)).toEqual([]);
    });

    it('travada de 15 s (cópias do último quadro) com folhas: quando a imagem volta, as folhas não disparam', () => {
        const r = rng(11);
        const det = new MotionDetector(50, 1000);
        // 2 min de folhas: aprende que ali é ruído
        run(det, [...warm(r), ...Array.from({ length: 480 }, () => frame(bg, r, { leaves: true }))]);
        const t0 = 1e6;
        const frozen = frame(bg, r, { leaves: true });
        const after = Array.from({ length: 40 }, () => frame(bg, r, { leaves: true }));
        const ch = run(det, [...Array<Uint8Array>(60).fill(frozen), ...after], t0);
        expect(ch.filter(c => c.type === 'start')).toEqual([]);
    }, 60_000);

    it('quadro estragado (o ffmpeg avisou): mancha não dispara; depois, pessoa de verdade dispara', () => {
        const r = rng(12);
        const det = new MotionDetector(50, 1000);
        run(det, warm(r, 20));
        // metade de baixo borrada de cinza por 2 s (8 quadros), avisada pelo ffmpeg
        const smear = () => {
            const f = frame(bg, r);
            for (let i = (ANALYSIS_H / 2) * ANALYSIS_W * 3; i < f.length; i++) f[i] = 128;
            return f;
        };
        const t0 = 20 * 250;
        det.glitch(t0);
        const ch1 = run(det, Array.from({ length: 8 }, smear), t0);
        expect(ch1).toEqual([]);
        // 5 s depois, imagem boa e uma pessoa
        const t1 = t0 + 5000;
        const person = Array.from({ length: 8 }, (_, i) => frame(bg, r, { objs: [{ x: 300 + i * 8, y: 150, w: 40, h: 90, color: [40, 160, 40] }] }));
        const ch2 = run(det, [...warm(r, 4), ...person], t1);
        expect(ch2[0]?.type).toBe('start');
    });

    it('imagem lida troca depois de quadros estragados (meia imagem diferente): não é movimento; pessoa depois, é', () => {
        const r = rng(21);
        const det = new MotionDetector(10, 1000);
        run(det, warm(r, 40));
        // a outra imagem: enquadramento um pouco diferente na metade de cima (o que a Yoosee fazia a cada ~2 min)
        const other = Uint8Array.from(bg);
        const rowB = ANALYSIS_W * 3;
        for (let y = 0; y < ANALYSIS_H * 0.55; y++) other.copyWithin(y * rowB, y * rowB + 25 * 3, (y + 1) * rowB);
        const t0 = 40 * 250;
        for (let i = 0; i < 16; i++) { det.glitch(t0 + i * 250); det.push(frame(bg, r), t0 + i * 250); }
        // buraco de 2,3 s e a imagem volta, já a outra
        const t1 = t0 + 16 * 250 + 2300;
        const ch = run(det, Array.from({ length: 40 }, () => frame(other, r)), t1);
        expect(ch).toEqual([]);
        const t2 = t1 + 40 * 250;
        const person = Array.from({ length: 10 }, (_, i) => frame(other, r, { objs: [{ x: 300 + i * 8, y: 150, w: 60, h: 120, color: [40, 160, 40] }] }));
        expect(run(det, person, t2)[0]?.type).toBe('start');
    });

    it('rebase (o olheiro trocou de imagem): o fundo recomeça, sem disparo; pessoa depois, dispara', () => {
        const r = rng(22);
        const det = new MotionDetector(50, 1000);
        run(det, warm(r, 30));
        const other = Uint8Array.from(bg);
        for (let i = 0; i < other.length; i++) other[i] = Math.min(255, Math.round(other[(i + 9 * 3) % other.length] * 0.9 + 15));
        det.rebase();
        const t1 = 30 * 250 + 300;
        expect(run(det, Array.from({ length: 20 }, () => frame(other, r)), t1)).toEqual([]);
        const person = Array.from({ length: 10 }, (_, i) => frame(other, r, { objs: [{ x: 300 + i * 8, y: 150, w: 40, h: 90, color: [40, 160, 40] }] }));
        expect(run(det, person, t1 + 20 * 250)[0]?.type).toBe('start');
    });

    it('máscara (zonas): pessoa fora das zonas não dispara; dentro, dispara', () => {
        const r = rng(31);
        const det = new MotionDetector(50, 1000);
        // zona: metade direita da imagem
        const mask = new Uint8Array(MOTION_GRID.w * MOTION_GRID.h).map((_, i) => (i % MOTION_GRID.w >= MOTION_GRID.w / 2 ? 1 : 0));
        det.setMask(mask);
        run(det, warm(r, 30));
        const left = Array.from({ length: 10 }, (_, i) => frame(bg, r, { objs: [{ x: 60 + i * 6, y: 150, w: 50, h: 110, color: [40, 160, 40] }] }));
        expect(run(det, left, 30 * 250)).toEqual([]);
        run(det, Array.from({ length: 30 }, () => frame(bg, r)), 40 * 250);
        const right = Array.from({ length: 10 }, (_, i) => frame(bg, r, { objs: [{ x: 420 + i * 6, y: 150, w: 50, h: 110, color: [40, 160, 40] }] }));
        expect(run(det, right, 70 * 250)[0]?.type).toBe('start');
    });

    it('câmera que reclama sempre: os avisos passam a ser ignorados (não fica sem detecção)', () => {
        const r = rng(13);
        const det = new MotionDetector(50, 1000);
        const frames = warm(r, 300); // 75 s
        frames.forEach((f, i) => { det.glitch(i * 250); det.push(f, i * 250); });
        expect(det.ignoringGlitches).toBe(true);
        const t1 = 300 * 250;
        const person = Array.from({ length: 8 }, (_, i) => frame(bg, r, { objs: [{ x: 300 + i * 8, y: 150, w: 40, h: 90, color: [40, 160, 40] }] }));
        const out: MotionChange[] = [];
        person.forEach((f, i) => { det.glitch(t1 + i * 250); const c = det.push(f, t1 + i * 250); if (c) out.push(c); });
        expect(out[0]?.type).toBe('start');
    }, 30_000);

    it('registro: disparo marcado no quadro, e o fim diz por quanto tempo houve objeto', () => {
        const r = rng(14);
        const det = new MotionDetector(50, 1000);
        run(det, warm(r, 12));
        const traces: string[] = [];
        let end: MotionChange | null = null;
        const frames = [...Array.from({ length: 6 }, (_, i) => frame(bg, r, { objs: [{ x: 300 + i * 8, y: 150, w: 40, h: 90, color: [40, 160, 40] }] })), ...warm(r, 8)];
        frames.forEach((f, i) => {
            const c = det.push(f, 10_000 + i * 250);
            if (c?.type === 'end') end = c;
            if (det.trace?.kind) traces.push(det.trace.kind);
        });
        expect(traces[0]).toBe('s');
        expect(traces).toContain('e');
        expect(end).toMatchObject({ type: 'end', objectFrames: 6, objectMs: 1250 });
    });

    it('fecha depois de postSeconds sem objeto', () => {
        const r = rng(9);
        const frames = [...warm(r), ...Array.from({ length: 4 }, (_, i) => frame(bg, r, { objs: [{ x: 100 + i * 15, y: 100, w: 60, h: 120, color: [200, 50, 50] }] })), ...warm(r, 20)];
        const ch = run(new MotionDetector(50, 2000), frames);
        expect(ch.map(c => c.type)).toEqual(['start', 'end']);
        expect(ch[1].i - 15).toBeGreaterThanOrEqual(8); // 2 s = 8 quadros depois do último com objeto
    });
});
