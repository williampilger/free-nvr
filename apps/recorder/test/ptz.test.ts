/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PtzController: seguir dá um passo e pausa a detecção; joystick em uso manda; alvo de antes do giro
 *   não conta; volta para a posição padrão depois do tempo configurado
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PTZ_DEFAULTS, type PtzConfig } from '@nvr/shared';

type State = { velSince: Date | null, lastMoveAt: Date | null, manualUntil: Date | null, caps: string | null, pan: number, tilt: number, zoom: number, velPan: number, velTilt: number, velZoom: number };
const db = vi.hoisted(() => ({
    state: null as unknown as State,
    started: [] as { pan: number, tilt: number }[],
    stops: 0,
    homes: 0,
}));

vi.mock('@nvr/db', () => ({
    getPtzState: async () => db.state,
    ptzCaps: () => null,
    ptzManualActive: (s: State, now = Date.now()) => !!s.manualUntil && s.manualUntil.getTime() > now,
    ptzPositionNow: (s: State) => ({ pan: s.pan, tilt: s.tilt, zoom: s.zoom }),
    ptzSession: async () => ({}),
    ptzStartMove: async (_id: number, _c: unknown, _p: unknown, want: { pan: number, tilt: number }) => {
        db.started.push({ pan: want.pan, tilt: want.tilt });
        db.state.lastMoveAt = new Date();
        return { still: false, msToLimit: null, screen: want };
    },
    ptzStopMove: async () => { db.stops++; db.state.lastMoveAt = new Date(); },
    ptzGoHome: async () => { db.homes++; db.state.lastMoveAt = new Date(); return true; },
}));

const { PtzController, PTZ_SETTLE_MS } = await import('../src/ptz');

const cfg = (p: Partial<PtzConfig> = {}): PtzConfig => ({ ...PTZ_DEFAULTS, enabled: true, track: { enabled: true, targets: ['person'], deadZone: 0.2 }, ...p });
const target = { host: 'x', port: 5000, user: 'admin', password: 'p' };

beforeEach(() => {
    db.state = { velSince: null, lastMoveAt: null, manualUntil: null, caps: null, pan: 0, tilt: 0, zoom: 0, velPan: 0, velTilt: 0, velZoom: 0 };
    db.started = [];
    db.stops = 0;
    db.homes = 0;
});

/** roda um ciclo de leitura do banco (o poll é privado; o laço de 500 ms não importa aqui) */
const poll = (c: InstanceType<typeof PtzController>) => (c as unknown as { poll: () => Promise<void> }).poll();

describe('PtzController', () => {
    it('pessoa à direita: um passo para a direita, para, e a detecção fica pausada até assentar', async () => {
        const c = new PtzController(1, cfg(), target, () => true);
        await poll(c);
        await c.track('person', [0.85, 0.4, 0.1, 0.2], Date.now());
        expect(db.started).toEqual([{ pan: 1, tilt: 0 }]);
        expect(db.stops).toBe(1);
        expect(c.busy()).toBe(true);
        expect(c.busy(Date.now() + PTZ_SETTLE_MS + 50)).toBe(false);
    });

    it('não segue: tipo não marcado, alvo no meio, alvo de antes do giro, joystick em uso', async () => {
        const c = new PtzController(1, cfg(), target, () => true);
        await poll(c);
        await c.track('vehicle', [0.85, 0.4, 0.1, 0.2], Date.now());
        await c.track('person', [0.45, 0.4, 0.1, 0.2], Date.now());
        expect(db.started).toEqual([]);
        // um giro agora: o alvo visto num quadro de antes dele é de outra posição
        const before = Date.now() - 10;
        db.state.lastMoveAt = new Date();
        await poll(c);
        await c.track('person', [0.85, 0.4, 0.1, 0.2], before);
        expect(db.started).toEqual([]);
        // alguém no joystick
        db.state.lastMoveAt = null;
        db.state.manualUntil = new Date(Date.now() + 10_000);
        const c2 = new PtzController(1, cfg(), target, () => true);
        await poll(c2);
        await c2.track('person', [0.85, 0.4, 0.1, 0.2], Date.now());
        expect(db.started).toEqual([]);
    });

    it('volta para a posição padrão depois do tempo parado (e só uma vez), nunca com movimento em andamento', async () => {
        let motion = true;
        const c = new PtzController(1, cfg({ returnAfterSeconds: 5, home: { pan: 0, tilt: 0, zoom: 0 } }), target, () => motion);
        db.state.pan = 0.4;
        db.state.lastMoveAt = new Date(Date.now() - 6000);
        await poll(c);
        expect(db.homes).toBe(0); // movimento em andamento
        motion = false;
        await poll(c);
        expect(db.homes).toBe(1);
        await poll(c);
        expect(db.homes).toBe(1);
    });

    it('já na posição padrão: não gira à toa', async () => {
        const c = new PtzController(1, cfg({ returnAfterSeconds: 5, home: { pan: 0, tilt: 0, zoom: 0 } }), target, () => false);
        db.state.lastMoveAt = new Date(Date.now() - 6000);
        await poll(c);
        expect(db.homes).toBe(0);
    });
});
