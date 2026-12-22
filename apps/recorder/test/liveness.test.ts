/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Principal "não ao vivo" (comparada com a secundária) e o que é descartado
 */
import { describe, expect, it } from 'vitest';
import { compareThumbs, LiveCheck, THUMB_H, THUMB_W, thumbAgreement, thumbFromRgb, type Thumb } from '../src/liveness';
import { notLiveOverlap } from '../src/camera';

const N = THUMB_W * THUMB_H;
/** cena: gradiente com uns "objetos" */
const scene = (f: (x: number, y: number) => number) => Uint8Array.from({ length: N }, (_, i) => Math.max(0, Math.min(255, Math.round(f(i % THUMB_W, Math.floor(i / THUMB_W))))));
const day = scene((x, y) => 60 + x * 4 + y * 3 + (x > 20 && y > 8 ? 60 : 0));

describe('thumbAgreement', () => {
    it('mesma cena (até com brilho/contraste diferentes) ≈ 1; outra cena, baixa; invertida, -1', () => {
        expect(thumbAgreement(day, day)).toBeCloseTo(1, 5);
        expect(thumbAgreement(day, scene((x, y) => (60 + x * 4 + y * 3 + (x > 20 && y > 8 ? 60 : 0)) * 0.5 + 10))).toBeGreaterThan(0.99);
        const other = scene((x, y) => 200 - y * 9 + ((x * 7) % 13) * 6);
        expect(thumbAgreement(day, other)).toBeLessThan(0.4);
        expect(thumbAgreement(day, scene((x, y) => 255 - (60 + x * 4 + y * 3 + (x > 20 && y > 8 ? 60 : 0))))).toBeCloseTo(-1, 5);
    });

    it('ignora o relógio na faixa de cima e não quebra com imagem lisa', () => {
        const clock = Uint8Array.from(day);
        for (let i = 0; i < 3 * THUMB_W; i++) clock[i] = 255 - clock[i];
        expect(thumbAgreement(day, clock)).toBeCloseTo(1, 5);
        expect(thumbAgreement(day, new Uint8Array(N).fill(30))).toBe(0);
    });
});

describe('compareThumbs (cor e brilho)', () => {
    // valores medidos na Yoosee em 21/12: dia cor 49..95, noite com IR 0,0..0,2; principal e secundária ao vivo iguais
    const t = (chroma: number, mean: number, gray = day): Thumb => ({ gray, chroma, mean });
    it('dia colorido x noite cinza da mesma cena: diferente, mesmo com a forma igual', () => {
        expect(thumbAgreement(day, day)).toBeCloseTo(1);
        expect(compareThumbs(t(51, 109), t(0, 92))).toBe(-1);
        expect(compareThumbs(t(0.1, 89), t(94, 128))).toBe(-1);
    });
    it('as duas cinza (noite) ou as duas coloridas (dia): vale a forma', () => {
        expect(compareThumbs(t(0, 92), t(0, 92))).toBeCloseTo(1);
        expect(compareThumbs(t(60, 120), t(55, 118))).toBeCloseTo(1);
        // entardecer: pouca cor numa, um pouco mais na outra — não é "cinza x colorida"
        expect(compareThumbs(t(8, 80), t(14, 82))).toBeCloseTo(1);
    });
    it('brilho muito diferente', () => {
        expect(compareThumbs(t(0, 20), t(0, 120))).toBe(-1);
    });
    it('thumbFromRgb: cinza, cor e brilho sem a faixa de cima', () => {
        const rgb = new Uint8Array(N * 3);
        for (let i = 0; i < N; i++) { rgb[i * 3] = 200; rgb[i * 3 + 1] = 100; rgb[i * 3 + 2] = 50; }
        for (let i = 0; i < 3 * THUMB_W; i++) { rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = 255; }
        const th = thumbFromRgb(rgb);
        expect(th.chroma).toBe(150);
        expect(th.mean).toBeCloseTo(0.299 * 200 + 0.587 * 100 + 0.114 * 50, 0);
        expect(th.gray[0]).toBe(255);
    });
});

describe('LiveCheck', () => {
    it('aprende o normal, só vira "não ao vivo" depois de 3 diferentes seguidas, e volta', () => {
        const lc = new LiveCheck();
        for (const v of [0.95, 0.93, 0.96]) lc.add(v);
        expect(lc.add(0.94)).toBe('live');
        expect(lc.add(0.2)).toBe('live');
        expect(lc.add(0.3)).toBe('live');
        expect(lc.add(0.9)).toBe('live'); // quebrou a sequência
        lc.add(0.2); lc.add(0.25);
        expect(lc.add(0.1)).toBe('notLive');
        expect(lc.add(0.92)).toBe('notLive');
        lc.add(0.93);
        expect(lc.add(0.95)).toBe('live');
    });

    it('enquadramentos diferentes demais (normal baixo): não confere', () => {
        const lc = new LiveCheck();
        for (const v of [0.4, 0.45, 0.42, 0.1, 0.1, 0.1]) lc.add(v);
        expect(lc.usable).toBe(false);
        expect(lc.state).toBe('unknown');
    });

    it('normal mais baixo (0,75): "diferente" é abaixo de 0,45, não de 0,6', () => {
        const lc = new LiveCheck();
        for (const v of [0.75, 0.75, 0.75, 0.55, 0.55, 0.55]) lc.add(v);
        expect(lc.state).toBe('live');
        for (const v of [0.4, 0.4, 0.4]) lc.add(v);
        expect(lc.state).toBe('notLive');
    });
});

describe('notLiveOverlap', () => {
    it('fração do arquivo dentro dos períodos', () => {
        const spans: [number, number | null][] = [[1000, 2000], [5000, null]];
        expect(notLiveOverlap(spans, 0, 1000)).toBe(0);
        expect(notLiveOverlap(spans, 1500, 2500)).toBeCloseTo(0.5);
        expect(notLiveOverlap(spans, 6000, 7000, 10_000)).toBe(1);
        expect(notLiveOverlap(spans, 4000, 6000, 10_000)).toBeCloseTo(0.5);
    });
});
