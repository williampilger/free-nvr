/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Decisão de cada movimento (rótulo, descarte, objetos parados)
 * 2026.12.20 - "Outro" só se o objeto durou
 * 2026.12.21 - Manchas separadas (palete fora delas não conta), Stationary aprende fora do movimento e é guardado
 */
import { describe, expect, it } from 'vitest';
import type { Box, Detection } from '../src/ai';
import { inMotion, Judge, OTHER_MIN_MS, Stationary } from '../src/judge';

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

    it('objeto pequeno com a caixa tremendo (o cone da Yoosee, vistas reais): depois de parado, não volta a contar', () => {
        const s = new Stationary();
        const seen: Box[] = [
            [0.287, 0.185, 0.040, 0.140], [0.289, 0.185, 0.035, 0.138], [0.287, 0.186, 0.039, 0.148], [0.289, 0.182, 0.031, 0.134],
            [0.288, 0.182, 0.035, 0.143], [0.289, 0.186, 0.029, 0.123], [0.288, 0.194, 0.036, 0.137], [0.289, 0.190, 0.035, 0.146],
        ];
        const res = seen.map((b, i) => s.check(det('person', b), i * 3 * 60_000));
        expect(res.slice(0, 2)).toEqual([false, false]);
        expect(res.slice(3)).toEqual([true, true, true, true, true]);
        // uma pessoa de verdade passando perto do cone (outro lugar) conta
        expect(s.check(det('person', [0.33, 0.2, 0.05, 0.2]), 30 * 60_000)).toBe(false);
    });

    it('isStill só consulta (não conta como vista)', () => {
        const s = new Stationary();
        const cone: Box = [0.29, 0.19, 0.035, 0.14];
        [0, 3, 6].forEach(m => s.check(det('person', cone), m * 60_000));
        expect(s.isStill(det('person', [0.288, 0.186, 0.037, 0.145]), 7 * 60_000)).toBe(true);
        expect(s.isStill(det('person', [0.6, 0.5, 0.05, 0.2]), 7 * 60_000)).toBe(false);
        const fresh = new Stationary();
        for (let i = 0; i < 5; i++) expect(fresh.isStill(det('person', cone), i * 60_000)).toBe(false);
    });

    it('"outro" curto demais (piscada): descartado; durou 1 s: fica; o que a IA identificou fica mesmo curto', () => {
        const s = new Stationary();
        const nothing = new Judge([...ALL], true);
        nothing.add([], motion, s, 0);
        expect(nothing.verdict({ objectFrames: 2, objectMs: 250 })).toMatchObject({ keep: false, short: true });
        expect(nothing.verdict({ objectFrames: 5, objectMs: OTHER_MIN_MS })).toMatchObject({ keep: true, label: 'other' });
        const car = new Judge([...ALL], true);
        car.add([det('vehicle', [0.45, 0.45, 0.1, 0.2])], motion, s, 0);
        expect(car.verdict({ objectFrames: 1, objectMs: 0 })).toMatchObject({ keep: true, label: 'vehicle' });
        // sem IA (modo simples): todo movimento fica
        expect(new Judge([...ALL], false).verdict({ objectFrames: 1, objectMs: 0 })).toMatchObject({ keep: true, label: null });
    });
});

describe('palete da Yoosee (2026.12.21)', () => {
    const pallet: Box = [0.62, 0.32, 0.16, 0.2];
    // manchas soltas: uma no cone (em cima, à esquerda) e duas embaixo, à direita — a caixa que junta tudo cobre o palete
    const blobs: Box[] = [[0.344, 0.167, 0.125, 0.333], [0.5, 0.67, 0.22, 0.33], [0.8, 0.8, 0.15, 0.15]];

    it('com a caixa que junta tudo, o palete "estava no movimento"; com as manchas, não', () => {
        const union: Box = [0.344, 0.167, 0.606, 0.783];
        expect(inMotion(pallet, union)).toBe(true);
        expect(inMotion(pallet, blobs)).toBe(false);
        expect(inMotion([0.36, 0.2, 0.08, 0.25], blobs)).toBe(true);
        expect(inMotion(pallet, [])).toBe(true);
    });

    it('o juiz ignora o palete fora das manchas', () => {
        const j = new Judge([...ALL], true);
        j.add([det('vehicle', pallet, 0.81)], blobs, new Stationary(), 1000);
        expect(j.verdict({ objectFrames: 10, objectMs: 5000 }).label).toBe('other');
    });

    it('Stationary aprende o palete mesmo fora do movimento e, guardado e lido de volta, continua sabendo', () => {
        const st = new Stationary();
        const t0 = 1_000_000;
        // 3 análises em 10 min, palete sempre fora das manchas
        for (const [i, t] of [t0, t0 + 300_000, t0 + 600_000].entries()) {
            new Judge([...ALL], true).add([det('vehicle', pallet)], blobs, st, t);
            expect(st.dirty).toBe(true);
            void i;
        }
        const saved = JSON.parse(JSON.stringify(st.toJSON()));
        expect(st.dirty).toBe(false);
        const back = Stationary.fromJSON(saved, t0 + 700_000);
        // agora uma mancha passa por cima do palete (alguém andando na frente): ele continua sendo cenário
        const j = new Judge([...ALL], true);
        j.add([det('vehicle', pallet)], [pallet], back, t0 + 700_000);
        expect(j.best()).toBeNull();
        // lixo no banco: começa vazio, sem erro
        expect(Stationary.fromJSON('x').isStill(det('vehicle', pallet), 0)).toBe(false);
        expect(Stationary.fromJSON([{ label: 'vehicle', box: [1, 2] }]).toJSON()).toEqual([]);
        // esquece o que não é visto há mais de 6 h
        expect(Stationary.fromJSON(saved, t0 + 600_000 + Stationary.FORGET + 1).toJSON()).toEqual([]);
    });
});
