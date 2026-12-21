/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Zonas (ponto no polígono, pé da caixa, máscara), horários do alarme (inclusive virando a noite),
 *   modo geral, chute do comando de luz/sirene
 */
import { describe, expect, it } from 'vitest';
import { ALARM_DEFAULTS, alarmArmed, boxInZones, guessAux, pointInPolygon, scheduleActive, zonesMask, zodSchema_cameraSave, type Zone } from '../src';

const gate: Zone = { id: 'g', name: 'Portão', points: [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]] };
const at = (day: number, h: number, m = 0) => { const d = new Date(2026, 11, 20 + day, h, m); return d; }; // 20/12/2026 = domingo

describe('zonas', () => {
    it('ponto no polígono', () => {
        expect(pointInPolygon(0.7, 0.7, gate.points)).toBe(true);
        expect(pointInPolygon(0.2, 0.7, gate.points)).toBe(false);
    });
    it('pessoa conta pelo pé: corpo fora, pé dentro = dentro', () => {
        expect(boxInZones([0.6, 0.2, 0.1, 0.5], [gate], ['g'])).toBe(true);
        expect(boxInZones([0.1, 0.6, 0.1, 0.3], [gate], ['g'])).toBe(false);
        expect(boxInZones([0.1, 0.6, 0.1, 0.3], [gate], [])).toBe(true); // sem zona escolhida = imagem inteira
        expect(boxInZones(null, [gate], ['g'])).toBe(false);
        expect(boxInZones([0.1, 0.1, 0.1, 0.1], [gate], ['apagada'])).toBe(true); // zona apagada não bloqueia
    });
    it('máscara da grade', () => {
        const m = zonesMask([gate], 4, 2);
        expect([...m]).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
    });
});

describe('alarme', () => {
    const night = [{ days: [1, 2, 3, 4, 5], start: '22:00', end: '06:00' }];
    it('horário que vira a noite vale até a manhã seguinte', () => {
        expect(scheduleActive(night, at(1, 23))).toBe(true); // segunda 23h
        expect(scheduleActive(night, at(2, 5, 59))).toBe(true); // terça 5h59 (começou segunda)
        expect(scheduleActive(night, at(2, 6))).toBe(false);
        expect(scheduleActive(night, at(1, 5))).toBe(false); // segunda 5h: domingo não está marcado
        expect(scheduleActive(night, at(6, 23))).toBe(false); // sábado
    });
    it('horário no mesmo dia', () => {
        const day = [{ days: [0], start: '08:00', end: '18:00' }];
        expect(scheduleActive(day, at(0, 8))).toBe(true);
        expect(scheduleActive(day, at(0, 18))).toBe(false);
    });
    it('modo geral manda nos horários', () => {
        const r = { ...ALARM_DEFAULTS, enabled: true, schedules: night };
        expect(alarmArmed(r, 'auto', at(1, 12))).toBe(false);
        expect(alarmArmed(r, 'armed', at(1, 12))).toBe(true);
        expect(alarmArmed(r, 'disarmed', at(1, 23))).toBe(false);
        expect(alarmArmed({ ...r, enabled: false }, 'armed', at(1, 12))).toBe(false);
    });
});

describe('recursos', () => {
    it('chute da luz e da sirene pelos nomes (IR não é luz branca)', () => {
        const cmds = ['tt:IRLamp|On', 'tt:Light|On', 'tt:Light|Off', 'tt:Siren|On', 'tt:Wiper|On'];
        expect(guessAux(cmds, 'light')).toEqual({ on: 'tt:Light|On', off: 'tt:Light|Off' });
        expect(guessAux(cmds, 'siren')).toEqual({ on: 'tt:Siren|On', off: null });
        expect(guessAux(['tt:IRLamp|On'], 'light')).toBeNull();
    });
    it('detectar só nas zonas exige zona', () => {
        const base = { name: 'x', sourceMain: 'rtsp://a', recordMode: 'continuous' };
        expect(zodSchema_cameraSave.safeParse({ ...base, motionInZonesOnly: true }).success).toBe(false);
        expect(zodSchema_cameraSave.safeParse({ ...base, motionInZonesOnly: true, zones: [gate] }).success).toBe(true);
    });
});
