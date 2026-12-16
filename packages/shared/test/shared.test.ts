/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testes do pacote compartilhado: senhas fora dos logs, nomes de stream, ajustes travados pelo .env
 */
import { describe, expect, it } from 'vitest';
import { CAMERA_PRESETS, buildSources, parseStreamName, presetUsesRtsp, redactUrl, withRtspTransport, settingEnvName, settingFromEnv, streamName } from '../src';

describe('redactUrl', () => {
    it('esconde usuário e senha da URL', () => {
        expect(redactUrl('rtsp://admin:s3nh@@192.168.1.10:554/stream')).not.toContain('s3nh');
        expect(redactUrl('rtsp://admin:segredo@192.168.1.10:554/x')).toBe('rtsp://***@192.168.1.10:554/x');
    });
    it('funciona com prefixos do go2rtc', () => {
        expect(redactUrl('ffmpeg:rtsp://u:p@cam/1#video=h264')).toBe('ffmpeg:rtsp://***@cam/1#video=h264');
        expect(redactUrl('dvrip://u:p@10.0.0.2:34567?channel=0')).toBe('dvrip://***@10.0.0.2:34567?channel=0');
    });
    it('esconde senha em parâmetros', () => {
        expect(redactUrl('http://cam/snap.cgi?user=admin&pwd=123&x=1')).toBe('http://cam/snap.cgi?user=***&pwd=***&x=1');
    });
    it('não mexe no que não tem credencial', () => {
        expect(redactUrl('rtsp://192.168.1.10/live')).toBe('rtsp://192.168.1.10/live');
    });
});

describe('streams', () => {
    it('ida e volta', () => {
        expect(streamName(7)).toBe('cam7');
        expect(streamName(7, true)).toBe('cam7_sub');
        expect(parseStreamName('cam7_sub')).toEqual({ cameraId: 7, sub: true });
        expect(parseStreamName('cam12')).toEqual({ cameraId: 12, sub: false });
    });
    it('recusa nomes que não são de câmera', () => {
        for (const n of ['__teste_1', 'cam', 'cam1_main', 'xcam1', 'cam1/../x']) expect(parseStreamName(n)).toBeNull();
    });
});

describe('ajustes pelo .env', () => {
    it('nome da variável', () => {
        expect(settingEnvName('systemName')).toBe('NVR_SYSTEM_NAME');
        expect(settingEnvName('maxDiskPercent')).toBe('NVR_MAX_DISK_PERCENT');
    });
    it('converte e valida', () => {
        expect(settingFromEnv('retentionDays', { NVR_RETENTION_DAYS: '15' })).toBe(15);
        expect(settingFromEnv('backupEnabled', { NVR_BACKUP_ENABLED: 'false' })).toBe(false);
        expect(settingFromEnv('backupEnabled', { NVR_BACKUP_ENABLED: 'sim' })).toBe(true);
        expect(settingFromEnv('systemName', { NVR_SYSTEM_NAME: '  Casa  ' })).toBe('Casa');
    });
    it('vazio ou inválido = não travado', () => {
        expect(settingFromEnv('retentionDays', {})).toBeUndefined();
        expect(settingFromEnv('retentionDays', { NVR_RETENTION_DAYS: '' })).toBeUndefined();
        expect(settingFromEnv('retentionDays', { NVR_RETENTION_DAYS: 'abc' })).toBeUndefined();
        expect(settingFromEnv('maxDiskPercent', { NVR_MAX_DISK_PERCENT: '500' })).toBeUndefined();
    });
});

describe('modelos de câmera', () => {
    it('chaves únicas', () => {
        const keys = CAMERA_PRESETS.map(p => p.key);
        expect(new Set(keys).size).toBe(keys.length);
    });
    it('transporte UDP vale para qualquer fonte rtsp:// (o go2rtc nativo só fala TCP)', () => {
        const yoosee = buildSources({ preset: 'yoosee', host: ' 192.168.0.40 ', port: 554, password: 'a#b@c' });
        expect(yoosee.main).toBe('ffmpeg:rtsp://admin:a%23b%40c@192.168.0.40/onvif1#input=rtsp/udp');
        expect(yoosee.sub).toBe('ffmpeg:rtsp://admin:a%23b%40c@192.168.0.40/onvif2#input=rtsp/udp');
        expect(redactUrl(yoosee.main)).toBe('ffmpeg:rtsp://***@192.168.0.40/onvif1#input=rtsp/udp');
        // Yoosee com TCP escolhido à mão: volta ao rtsp:// nativo
        expect(buildSources({ preset: 'yoosee', host: '10.0.0.9', password: 'x', transport: 'tcp' }).main).toBe('rtsp://admin:x@10.0.0.9/onvif1');
        // qualquer marca RTSP aceita UDP; o padrão continua TCP
        expect(buildSources({ preset: 'tapo', host: '10.0.0.5', user: 'u', password: 'p' }).main).toBe('rtsp://u:p@10.0.0.5/stream1');
        expect(buildSources({ preset: 'tapo', host: '10.0.0.5', user: 'u', password: 'p', transport: 'udp' }).main).toBe('ffmpeg:rtsp://u:p@10.0.0.5/stream1#input=rtsp/udp');
        expect(buildSources({ preset: 'rtsp', url: 'rtsp://10.0.0.7/live', transport: 'udp' }).sub).toBeNull();
    });
    it('transporte não mexe no que não é rtsp://', () => {
        expect(withRtspTransport('onvif://a:b@10.0.0.2:80', 'udp')).toBe('onvif://a:b@10.0.0.2:80');
        expect(withRtspTransport('dvrip://a:@10.0.0.2:34567?channel=0', 'udp')).toBe('dvrip://a:@10.0.0.2:34567?channel=0');
        expect(withRtspTransport('ffmpeg:rtsp://10.0.0.2/x#input=rtsp/udp', 'udp')).toBe('ffmpeg:rtsp://10.0.0.2/x#input=rtsp/udp');
        expect(presetUsesRtsp({ preset: 'onvif', host: '10.0.0.2' })).toBe(false);
        expect(presetUsesRtsp({ preset: 'xmeye', host: '10.0.0.2' })).toBe(false);
        expect(presetUsesRtsp({ preset: 'hikvision', host: '10.0.0.2' })).toBe(true);
    });
});
