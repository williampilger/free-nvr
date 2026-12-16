/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testes do go2rtc.yaml gerado
 */
import { describe, expect, it } from 'vitest';
import { buildYaml, desiredStreams } from '../src/go2rtc';

describe('go2rtc.yaml', () => {
    it('API e RTSP só em 127.0.0.1', () => {
        const y = buildYaml([]);
        expect(y).toMatch(/api:\n {2}listen: "127\.0\.0\.1:\d+"/);
        expect(y).toMatch(/rtsp:\n {2}listen: "127\.0\.0\.1:\d+"/);
    });
    it('RTSP por UDP usa o relógio de chegada (câmeras com marca de tempo parada)', () => {
        expect(buildYaml([])).toContain('ffmpeg:\n  "rtsp/udp": "-fflags nobuffer -flags low_delay -timeout {timeout} -user_agent go2rtc/ffmpeg -use_wallclock_as_timestamps 1 -i {input}"');
    });
    it('sem câmeras, sem a seção streams (o go2rtc precisa poder acrescentar nela pela API)', () => {
        expect(buildYaml([])).not.toContain('streams');
    });
    it('secundária ausente lê a principal do próprio go2rtc', () => {
        const m = desiredStreams([{ cameraId: 3, main: 'rtsp://u:p@cam/1', sub: null }]);
        expect(m.get('cam3')).toBe('rtsp://u:p@cam/1');
        expect(m.get('cam3_sub')).toMatch(/^rtsp:\/\/127\.0\.0\.1:\d+\/cam3$/);
    });
    it('fonte com caracteres especiais vira string YAML segura', () => {
        const y = buildYaml([{ cameraId: 1, main: 'rtsp://u:p"#: x@cam/1?a=1&b=2', sub: 'rtsp://cam/2' }]);
        expect(y).toContain('  cam1: "rtsp://u:p\\"#: x@cam/1?a=1&b=2"');
        expect(y).toContain('  cam1_sub: "rtsp://cam/2"');
    });
});
