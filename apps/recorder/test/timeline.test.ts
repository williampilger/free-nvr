/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Testes da gravação única (principal + secundária)
 */
import { describe, expect, it } from 'vitest';
import { qualityOfFile } from '../src/stream-recorder';
import { buildPieces, concatList, coveredBy, runsOf } from '../src/timeline';

const T = Date.UTC(2026, 11, 17, 12, 0, 0);
const at = (s: number) => new Date(T + s * 1000);
const seg = (path: string, a: number, b: number, quality: 'main' | 'sub') => ({ path, startAt: at(a), endAt: at(b), quality });
const span = (p: { from: number, to: number, quality: string }) => [(p.from - T) / 1000, (p.to - T) / 1000, p.quality];

describe('gravação única', () => {
    it('nomes dos arquivos: principal e secundária', () => {
        expect(qualityOfFile('12-00-00.mp4')).toBe('main');
        expect(qualityOfFile('12-00-00.sd.mp4')).toBe('sub');
        expect(qualityOfFile('live.jpg')).toBeNull();
    });
    it('secundária coberta pela principal (com folga de 1 s) é apagável; com buraco, não', () => {
        // no meio de um trecho da principal: emendas pequenas aceitas
        expect(coveredBy(T, T + 60_000, [[T - 10_000, T + 30_000], [T + 30_400, T + 75_000]])).toBe(true);
        // na ponta de um trecho (a principal volta 1 s depois do começo): a secundária fica
        expect(coveredBy(T, T + 60_000, [[T + 1000, T + 75_000]])).toBe(false);
        expect(coveredBy(T, T + 60_000, [[T - 10_000, T + 59_500]])).toBe(false);
        expect(coveredBy(T, T + 60_000, [[T, T + 30_000], [T + 35_000, T + 60_000]])).toBe(false);
        expect(coveredBy(T, T + 60_000, [[T + 5000, T + 60_000]])).toBe(false);
    });
    it('principal caiu no meio: a secundária preenche só o buraco, sem sobreposição', () => {
        const p = buildPieces([
            seg('m1', 0, 60, 'main'), seg('m2', 60, 83, 'main'),      // principal caiu às 83 s
            seg('s1', 0, 60, 'sub'), seg('s2', 60, 120, 'sub'),        // secundária gravando sempre
            seg('m3', 140, 180, 'main'), seg('s3', 120, 180, 'sub'),   // principal voltou aos 140 s
        ], T, T + 180_000);
        expect(p.map(span)).toEqual([[0, 60, 'main'], [60, 83, 'main'], [83, 120, 'sub'], [120, 140, 'sub'], [140, 180, 'main']]);
        expect(runsOf(p).map(r => r[0].quality)).toEqual(['main', 'sub', 'main']);
    });
    it('corta no intervalo pedido e escreve o concat com inpoint/outpoint relativos ao arquivo', () => {
        const p = buildPieces([seg('1/d/12-00-00.mp4', 0, 60, 'main'), seg('1/d/12-01-00.mp4', 60, 120, 'main')], T + 10_000, T + 70_000);
        expect(concatList(p, '/r', (a, b) => `${a}/${b}`)).toBe("file '/r/1/d/12-00-00.mp4'\ninpoint 10.000\noutpoint 60.000\nfile '/r/1/d/12-01-00.mp4'\noutpoint 10.000\n");
    });
    it('índice antigo com arquivo "longo demais" não repete trecho', () => {
        const p = buildPieces([seg('a', 0, 9000, 'main'), seg('b', 60, 120, 'main')], T, T + 120_000);
        expect(p.map(span)).toEqual([[0, 120, 'main']]);
    });
});
