/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Decisão de cada movimento (rótulo, descarte, objetos parados)
 */
import { describe, expect, it } from 'vitest';
import type { Box, Detection } from '../src/ai';
import { inMotion, Judge, Stationary } from '../src/judge';

const det = (label: Detection['label'], box: Box, score = 0.8): Detection => ({ label, cls: 0, score, box });
const ALL = ['person', 'vehicle', 'animal', 'other'] as const;
const motion: Box = [0.4, 0.4, 0.2, 0.3];

describe('inMotion', () => {
    it('dentro, fora e objeto maior que a área que mexeu', () => {
        expect(inMotion([0.45, 0.45, 0.1, 0.2], motion)).toBe(true);
        expect(inMotion([0.0, 0.0, 0.1, 0.1], motion)).toBe(false);
        expect(inMotion([0.1, 0.1, 0.8, 0.8], motion)).toBe(true);
    });
});

describe('Judge', () => {
    it('pessoa na área: evento "person", e a primeira confirmação é anunciada uma vez', () => {
        const j = new Judge([...ALL], true);
        const s = new Stationary();
        expect(j.add([det('person', [0.45, 0.45, 0.1, 0.2])], motion, s, 0)?.label).toBe('person');
        expect(j.add([det('person', [0.46, 0.45, 0.1, 0.2], 0.9)], motion, s, 1000)).toBeNull();
        expect(j.verdict()).toMatchObject({ keep: true, label: 'person', labels: { person: 0.9 } });
    });

    it('animal e depois pessoa: o rótulo sobe para pessoa', () => {
        const j = new Judge([...ALL], true);
        const s = new Stationary();
        expect(j.add([det('animal', [0.45, 0.5, 0.1, 0.1])], motion, s, 0)?.label).toBe('animal');
        expect(j.add([det('person', [0.45, 0.45, 0.1, 0.2])], motion, s, 1000)?.label).toBe('person');
        expect(j.verdict().label).toBe('person');
    });

    it('nada identificado: "outro" se a câmera aceita, descartado se não', () => {
        const a = new Judge([...ALL], true);
        a.add([], motion, new Stationary(), 0);
        expect(a.verdict()).toMatchObject({ keep: true, label: 'other' });
        const b = new Judge(['person', 'vehicle'], true);
        b.add([], motion, new Stationary(), 0);
        expect(b.verdict().keep).toBe(false);
        expect(b.earlyEvent).toBe(false);
    });

    it('só o que a câmera não aceita (animal, aceitando pessoa e outro): descartado', () => {
        const j = new Judge(['person', 'other'], true);
        j.add([det('animal', [0.45, 0.5, 0.1, 0.1])], motion, new Stationary(), 0);
        expect(j.verdict().keep).toBe(false);
    });

    it('objeto fora da área que mexeu (carro estacionado ao lado da árvore) não conta', () => {
        const j = new Judge(['vehicle'], true);
        j.add([det('vehicle', [0.0, 0.6, 0.2, 0.2])], motion, new Stationary(), 0);
        expect(j.verdict().keep).toBe(false);
    });

    it('IA indisponível ou sem nenhuma análise: grava, sem rótulo', () => {
        expect(new Judge(['person'], false).verdict()).toMatchObject({ keep: true, label: null });
        expect(new Judge(['person'], false).earlyEvent).toBe(true);
        expect(new Judge(['person'], true).verdict()).toMatchObject({ keep: true, label: null });
    });
});

describe('Stationary', () => {
    it('carro parado no mesmo lugar deixa de contar depois de 3 vistas em 5+ min; um carro que chega, não', () => {
        const s = new Stationary();
        const car: Box = [0.4, 0.4, 0.2, 0.2];
        expect(s.check(det('vehicle', car), 0)).toBe(false);
        expect(s.check(det('vehicle', car), 60_000)).toBe(false);
        expect(s.check(det('vehicle', car), 6 * 60_000)).toBe(true);
        expect(s.check(det('vehicle', [0.1, 0.4, 0.2, 0.2]), 6 * 60_000)).toBe(false);
        // muito tempo sem ver: esquece
        expect(s.check(det('vehicle', car), 6 * 60_000 + 7 * 3_600_000)).toBe(false);
    });
});
