/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testes da detecção de movimento (quadros sintéticos 160x90 em tons de cinza)
 */
import { describe, expect, it } from 'vitest';
import { MOTION_FRAME_BYTES, MOTION_H, MOTION_W, MotionDetector, thresholds } from '../src/motion';

const flat = (v: number) => new Uint8Array(MOTION_FRAME_BYTES).fill(v);
/** fundo cinza com um quadrado claro em (x, y) */
function withBox(x: number, y: number, size = 20) {
    const f = flat(80);
    for (let r = y; r < Math.min(MOTION_H, y + size); r++) for (let c = x; c < Math.min(MOTION_W, x + size); c++) f[r * MOTION_W + c] = 230;
    return f;
}

function warm(d: MotionDetector, t0: number) {
    let t = t0;
    for (let i = 0; i <= MotionDetector.WARMUP + 1; i++) expect(d.push(flat(80), (t += 250))).toBeNull();
    return t;
}

describe('MotionDetector', () => {
    it('imagem parada não gera evento', () => {
        const d = new MotionDetector(50, 5000);
        let t = warm(d, 0);
        for (let i = 0; i < 40; i++) expect(d.push(flat(80), (t += 250))).toBeNull();
        expect(d.isActive).toBe(false);
    });

    it('objeto andando abre e fecha o evento', () => {
        const d = new MotionDetector(50, 2000);
        let t = warm(d, 0);
        const changes = [];
        for (let i = 0; i < 12; i++) {
            const c = d.push(withBox(10 + i * 8, 30), (t += 250));
            if (c) changes.push(c);
        }
        expect(changes[0]?.type).toBe('start');
        expect(d.isActive).toBe(true);
        // a cena para (volta ao fundo) e o tempo de "depois" passa
        let end = null;
        for (let i = 0; i < 40 && !end; i++) end = d.push(flat(80), (t += 250));
        expect(end?.type).toBe('end');
        expect(d.isActive).toBe(false);
    });

    it('troca de luz da cena inteira não é movimento', () => {
        const d = new MotionDetector(80, 2000);
        let t = warm(d, 0);
        for (let i = 0; i < 6; i++) expect(d.push(flat(200), (t += 250))).toBeNull();
        expect(d.isActive).toBe(false);
    });

    it('quadro de tamanho errado é ignorado', () => {
        const d = new MotionDetector(50, 2000);
        expect(d.push(new Uint8Array(10))).toBeNull();
    });

    it('flush fecha o evento aberto', () => {
        const d = new MotionDetector(50, 60000);
        let t = warm(d, 0);
        for (let i = 0; i < 6; i++) d.push(withBox(10 + i * 10, 20), (t += 250));
        expect(d.isActive).toBe(true);
        expect(d.flush(t + 1000)?.type).toBe('end');
        expect(d.isActive).toBe(false);
    });

    it('mais sensível = limiares menores', () => {
        const lo = thresholds(10), hi = thresholds(90);
        expect(hi.pixel).toBeLessThan(lo.pixel);
        expect(hi.area).toBeLessThan(lo.area);
    });
});
