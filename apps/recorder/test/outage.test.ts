/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Quedas da câmera: carência, início na última imagem, fim quando volta
 * 2026.12.21 - Detecção parada: a mesma lógica com carência própria (DETECTION_STALL_MS)
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nvr/db', () => ({ prisma: {}, getInternal: async () => null }));

const { DETECTION_STALL_MS, OUTAGE_AFTER_MS, OutageTracker } = await import('../src/outage');

function fakeStore() {
    const rows: { id: number, startAt: number, endAt: number | null, reason: string | null }[] = [];
    return {
        rows,
        open: async (startAt: Date, reason: string | null) => { rows.push({ id: rows.length + 1, startAt: startAt.getTime(), endAt: null, reason }); return rows.length; },
        close: async (id: number, endAt: Date) => { rows[id - 1].endAt = endAt.getTime(); },
    };
}

describe('quedas da câmera', () => {
    it('falha curta (reconexão) não vira queda', async () => {
        const s = fakeStore();
        const tr = new OutageTracker(s, 0);
        await tr.update(5_000, true, null);
        await tr.update(10_000, false, 'x');
        await tr.update(20_000, false, 'x');
        await tr.update(25_000, true, null);
        expect(s.rows).toEqual([]);
    });

    it('sem imagem além da carência: queda desde a última imagem até a volta', async () => {
        const s = fakeStore();
        const tr = new OutageTracker(s, 0);
        await tr.update(5_000, true, null);
        for (let t = 10_000; t < 5_000 + OUTAGE_AFTER_MS; t += 5_000) await tr.update(t, false, 'sem rede');
        expect(s.rows).toEqual([]);
        await tr.update(5_000 + OUTAGE_AFTER_MS, false, 'sem rede');
        await tr.update(60_000, false, 'outro');
        expect(s.rows).toEqual([{ id: 1, startAt: 5_000, endAt: null, reason: 'sem rede' }]);
        await tr.update(65_000, true, null);
        expect(s.rows[0].endAt).toBe(65_000);
        expect(tr.isOpen).toBe(false);
    });

    it('câmera que nunca mandou imagem: queda desde que começou a ser lida', async () => {
        const s = fakeStore();
        const tr = new OutageTracker(s, 1_000);
        await tr.update(1_000 + OUTAGE_AFTER_MS, false, null);
        expect(s.rows[0].startAt).toBe(1_000);
    });

    it('parar a câmera fecha a queda aberta; falha ao gravar tenta de novo', async () => {
        const s = fakeStore();
        let fail = true;
        const tr = new OutageTracker({ ...s, open: async (a, r) => { if (fail) throw new Error('banco ocupado'); return s.open(a, r); } }, 0);
        await expect(tr.update(OUTAGE_AFTER_MS, false, null)).rejects.toThrow();
        fail = false;
        await tr.update(OUTAGE_AFTER_MS + 5_000, false, null);
        expect(s.rows).toHaveLength(1);
        await tr.close(90_000);
        expect(s.rows[0].endAt).toBe(90_000);
        await tr.close(95_000);
        expect(s.rows[0].endAt).toBe(90_000);
    });

    it('detecção parada: só vira queda depois da carência própria, desde o último quadro', async () => {
        const s = fakeStore();
        const tr = new OutageTracker(s, 0, DETECTION_STALL_MS);
        await tr.update(5_000, true, null);
        await tr.update(5_000 + OUTAGE_AFTER_MS, false, 'parada');
        expect(s.rows).toEqual([]);
        await tr.update(5_000 + DETECTION_STALL_MS, false, 'parada');
        expect(s.rows).toEqual([{ id: 1, startAt: 5_000, endAt: null, reason: 'parada' }]);
        await tr.update(200_000, true, null);
        expect(s.rows[0].endAt).toBe(200_000);
    });
});
