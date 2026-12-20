/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.20 - Registro do movimento: grade em hex (ida e volta) e linhas só com o que interessa
 */
import { describe, expect, it } from 'vitest';
import { motionCells, MOTION_GRID_H, MOTION_GRID_W } from '@nvr/shared';
import { MOTION_GRID } from '../src/motion';
import { cellsHex, traceEntry } from '../src/motionlog';

describe('registro do movimento', () => {
    it('a grade do detector é a mesma que a web desenha', () => {
        expect(MOTION_GRID).toEqual({ w: MOTION_GRID_W, h: MOTION_GRID_H });
    });

    it('blocos -> hex -> blocos', () => {
        const a = new Uint8Array(MOTION_GRID_W * MOTION_GRID_H);
        for (const i of [0, 3, 4, 31, 32, 300, 575]) a[i] = 1;
        const hex = cellsHex(a);
        expect(hex).toHaveLength(144);
        expect(motionCells(hex)).toEqual([0, 3, 4, 31, 32, 300, 575]);
    });

    it('quadro sem nada não vira linha; disparo e quadro estragado viram', () => {
        const none = new Uint8Array(MOTION_GRID_W * MOTION_GRID_H);
        expect(traceEntry({ at: 1, active: none, objects: [], on: false })).toBeNull();
        expect(traceEntry({ at: 2, active: null, objects: [], on: false, kind: 'g' })).toEqual({ t: 2, k: 'g' });
        expect(traceEntry({ at: 3, active: null, objects: [[0.1234567, 0.2, 0.3, 0.4]], on: true, kind: 's' })).toEqual({ t: 3, o: [[0.123, 0.2, 0.3, 0.4]], on: 1, k: 's' });
    });
});
