/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Notifier: aviso (rótulo, zona, intervalo), alarme (armado, uma vez por movimento, sirene da câmera)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALARM_DEFAULTS, ALERTS_DEFAULTS, type AlarmMode, type Zone } from '@nvr/shared';

const db = vi.hoisted(() => ({ sent: [] as { kind: string, title: string, urgent: boolean }[], actions: [] as string[], mode: 'auto' as AlarmMode }));
vi.mock('@nvr/db', () => ({
    getAlarmMode: async () => db.mode,
    pushTargetsFor: async (_id: number, kind: string) => [{ id: 1, endpoint: 'x', p256dh: 'y', auth: 'z', failures: 0, kind }],
    pushToSubscriptions: async (_s: unknown[], p: { kind: string, title: string }, urgent: boolean) => { db.sent.push({ kind: p.kind, title: p.title, urgent }); return { sent: 1, errors: [] }; },
    cameraAction: async (_c: unknown, _x: unknown, which: string, on: boolean, s: number) => { db.actions.push(`${which}:${on}:${s}`); },
}));
const { forgetAlarmMode, Notifier } = await import('../src/notify');

const gate: Zone = { id: 'g', name: 'Portão', points: [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]] };
const cam = { id: 1, connection: null, sourceMain: 'rtsp://x' };
const fresh = () => ({ alerted: false, alarmed: false });
const t0 = new Date();

beforeEach(() => { db.sent = []; db.actions = []; db.mode = 'auto'; forgetAlarmMode(); });

describe('Notifier', () => {
    it('aviso: rótulo e zona certos, uma vez por movimento, respeita o intervalo', async () => {
        const n = new Notifier(1, { name: 'Quintal', zones: [gate], alerts: { ...ALERTS_DEFAULTS, enabled: true, zones: ['g'], cooldownSeconds: 60 }, alarm: null, extras: null, camera: cam });
        const st = fresh();
        await n.seen(st, 'animal', [0.6, 0.6, 0.1, 0.1], t0, 1);
        await n.seen(st, 'person', [0.1, 0.1, 0.1, 0.1], t0, 1); // fora da zona
        expect(db.sent).toEqual([]);
        await n.seen(st, 'person', [0.6, 0.4, 0.1, 0.3], t0, 1);
        await n.seen(st, 'vehicle', [0.6, 0.6, 0.1, 0.1], t0, 1);
        expect(db.sent).toEqual([{ kind: 'alert', title: 'Quintal', urgent: false }]);
        await n.seen(fresh(), 'person', [0.6, 0.6, 0.1, 0.1], t0, 2); // outro movimento, dentro do intervalo
        expect(db.sent).toHaveLength(1);
    });

    it('alarme armado: notificação urgente + sirene da câmera; não manda aviso junto', async () => {
        db.mode = 'armed';
        const extras = { port: 80, light: null, siren: { kind: 'relay' as const, token: 'r1' }, talk: false };
        const n = new Notifier(1, {
            name: 'Quintal', zones: [gate], alerts: { ...ALERTS_DEFAULTS, enabled: true },
            alarm: { ...ALARM_DEFAULTS, enabled: true, zones: ['g'], cameraSiren: true, cameraSeconds: 20 }, extras, camera: cam,
        });
        const st = fresh();
        await n.seen(st, 'person', [0.6, 0.6, 0.1, 0.1], t0, 1);
        await n.seen(st, 'person', [0.6, 0.6, 0.1, 0.1], t0, 1);
        expect(db.sent).toEqual([{ kind: 'alarm', title: '🚨 ALARME: Quintal', urgent: true }]);
        expect(db.actions).toEqual(['siren:true:20']);
    });

    it('desarmado: alarme vira só aviso (se avisos ligados)', async () => {
        db.mode = 'disarmed';
        const n = new Notifier(1, { name: 'Q', zones: [], alerts: { ...ALERTS_DEFAULTS, enabled: true }, alarm: { ...ALARM_DEFAULTS, enabled: true }, extras: null, camera: cam });
        await n.seen(fresh(), 'person', [0.6, 0.6, 0.1, 0.1], t0, 1);
        expect(db.sent.map(s => s.kind)).toEqual(['alert']);
    });
});
