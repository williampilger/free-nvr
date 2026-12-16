/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testes do pacote compartilhado: senhas fora dos logs, nomes de stream, ajustes travados pelo .env
 */
import { describe, expect, it } from 'vitest';
import { CAMERA_PRESETS, parseStreamName, redactUrl, settingEnvName, settingFromEnv, streamName } from '../src';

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
    it('Yoosee: RTSP por UDP via ffmpeg (o go2rtc nativo só fala TCP)', () => {
        const yoosee = CAMERA_PRESETS.find(p => p.key === 'yoosee')!;
        const s = yoosee.build({ preset: 'yoosee', host: ' 192.168.0.40 ', port: 554, password: 'a#b@c' });
        expect(s.main).toBe('ffmpeg:rtsp://admin:a%23b%40c@192.168.0.40/onvif1#input=rtsp/udp');
        expect(s.sub).toBe('ffmpeg:rtsp://admin:a%23b%40c@192.168.0.40/onvif2#input=rtsp/udp');
        expect(redactUrl(s.main)).toBe('ffmpeg:rtsp://***@192.168.0.40/onvif1#input=rtsp/udp');
    });
});
