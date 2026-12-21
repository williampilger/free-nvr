/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ: travas, limites, inversão, estimativa da posição, passo do seguir e caminho até a posição padrão
 */
import { describe, expect, it } from 'vitest';
import { parsePtzConfig, PTZ_DEFAULTS, ptzIntegrate, ptzPathByTime, ptzTrackStep, ptzVelocity, zodSchema_cameraSave, type PtzConfig } from '../src';

const cfg = (p: Partial<PtzConfig> = {}): PtzConfig => ({ ...PTZ_DEFAULTS, enabled: true, speed: 1, travelSeconds: 20, ...p });
const at = (pan: number, tilt: number) => ({ pan, tilt, zoom: 0 });

describe('ptzVelocity', () => {
    it('velocidade máxima e travas', () => {
        const r = ptzVelocity(cfg({ speed: 0.5, lockTilt: true }), null, { pan: 1, tilt: 1, zoom: 0 });
        expect(r.screen).toEqual({ pan: 0.5, tilt: 0, zoom: 0 });
        expect(r.msToLimit).toBeNull();
    });
    it('inversão só no que vai para a câmera (a estimativa fica na régua da tela)', () => {
        const r = ptzVelocity(cfg({ invertPan: true }), null, { pan: 0.4, tilt: -0.2, zoom: 0 });
        expect(r.screen.pan).toBeCloseTo(0.4);
        expect(r.device.pan).toBeCloseTo(-0.4);
        expect(r.device.tilt).toBeCloseTo(-0.2);
    });
    it('no limite não passa; antes dele, diz em quanto tempo chega', () => {
        const c = cfg({ limits: { panMin: -0.5, panMax: 0.5, tiltMin: null, tiltMax: null } });
        expect(ptzVelocity(c, at(0.5, 0), { pan: 1, tilt: 0, zoom: 0 }).screen.pan).toBe(0);
        expect(ptzVelocity(c, at(0.5, 0), { pan: -1, tilt: 0, zoom: 0 }).screen.pan).toBe(-1);
        // 0,5 unidade a 1 (2 unidades em 20 s) = 5 s
        expect(ptzVelocity(c, at(0, 0), { pan: 1, tilt: 0, zoom: 0 }).msToLimit).toBeCloseTo(5000);
        // sem posição conhecida, limite não se aplica
        expect(ptzVelocity(c, null, { pan: 1, tilt: 0, zoom: 0 }).screen.pan).toBe(1);
    });
});

describe('estimativa', () => {
    it('anda pelo tempo e velocidade', () => {
        expect(ptzIntegrate(at(0, 0), { pan: 1, tilt: -0.5, zoom: 0 }, 5000, 20)).toEqual({ pan: 0.5, tilt: -0.25, zoom: 0 });
    });
    it('caminho até a posição padrão: eixo por eixo, no tempo certo', () => {
        const steps = ptzPathByTime(at(0.5, -0.2), at(0, 0), cfg({ speed: 0.5 }));
        expect(steps).toHaveLength(2);
        expect(steps[0].want.pan).toBe(-1);
        expect(steps[0].ms).toBeCloseTo(10_000); // 0,5 a 0,5 de velocidade
        expect(steps[1].want.tilt).toBe(1);
        expect(ptzPathByTime(at(0, 0), at(0, 0), cfg())).toEqual([]);
        expect(ptzPathByTime(at(0.5, 0.5), at(0, 0), cfg({ lockTilt: true }))).toHaveLength(1);
    });
});

describe('seguir movimento', () => {
    it('no meio (zona morta): não mexe', () => {
        expect(ptzTrackStep([0.45, 0.4, 0.1, 0.2], cfg())).toBeNull();
    });
    it('à direita e embaixo: gira para a direita e para baixo', () => {
        const s = ptzTrackStep([0.8, 0.7, 0.1, 0.2], cfg())!;
        expect(s.want.pan).toBe(1);
        expect(s.want.tilt).toBe(-1);
        expect(s.ms).toBeGreaterThan(150);
    });
    it('eixo travado não entra no passo', () => {
        expect(ptzTrackStep([0.45, 0.8, 0.1, 0.15], cfg({ lockTilt: true }))).toBeNull();
    });
});

describe('configuração', () => {
    it('JSON inválido ou ausente = sem PTZ; padrões preenchidos', () => {
        expect(parsePtzConfig(null)).toBeNull();
        expect(parsePtzConfig('{x')).toBeNull();
        const c = parsePtzConfig('{"enabled":true,"port":5000}')!;
        expect(c.port).toBe(5000);
        expect(c.track.targets).toEqual(['person', 'vehicle']);
    });
    it('câmera sem o campo ptz (formulário antigo) salva sem PTZ', () => {
        const d = zodSchema_cameraSave.parse({ name: 'x', sourceMain: 'rtsp://a', recordMode: 'continuous' });
        expect(d.ptz).toBeNull();
    });
});
