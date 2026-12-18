/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Leitor de MP4/H.265 do player por software: cor do SPS e conversão para Annex B
 */
import { describe, expect, it } from 'vitest';
import { annexB, spsColor, type Mp4Video } from './mp4';

const hex = (h: string) => new Uint8Array(h.match(/../g)!.map(x => parseInt(x, 16)));

describe('spsColor (SPS reais gerados pelo x265)', () => {
    it('faixa completa + BT.601', () => {
        expect(spsColor(hex('420101016000000300900000030000030078a003c0801107cb965654a4c2f016e04040c080000003008000000784'))).toEqual({ matrix: 6, fullRange: true });
    });
    it('faixa limitada + BT.709', () => {
        expect(spsColor(hex('420101016000000300900000030000030078a003c0801107cb965654a4c2f016a020202080000003008000000784'))).toEqual({ matrix: 1, fullRange: false });
    });
    it('matriz não especificada (2): o player usa a suposição dos navegadores', () => {
        expect(spsColor(hex('420101016000000300900000030000030078a003c0801107cb96e92930bc05a020000003002000000301e1'))).toEqual({ matrix: 2, fullRange: false });
    });
    it('lixo não derruba', () => {
        expect(spsColor(hex('4201ffff'))).toBeNull();
    });
});

describe('annexB', () => {
    const video = { lengthSize: 4, paramSets: hex('0000000140010c'), samples: [] } as unknown as Mp4Video;
    it('troca o tamanho por 00 00 00 01 e põe os parâmetros no quadro-chave', () => {
        const buf = hex('000000032601aa00000002020b').buffer;
        const toHex = (a: Uint8Array) => [...a].map(b => b.toString(16).padStart(2, '0')).join('');
        expect(toHex(annexB(buf, video, { offset: 0, size: 13, pts: 0, sync: true }))).toBe('0000000140010c' + '000000012601aa' + '00000001020b');
        expect(annexB(buf, video, { offset: 0, size: 13, pts: 0, sync: false }).length).toBe(13);
    });
});
