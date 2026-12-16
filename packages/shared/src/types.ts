/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Tipos das respostas da API (datas sempre como string ISO)
 */
import type { RecordMode, Role, Transcode } from './enums';
import type { ConnectionValues } from './presets';
import type { Settings, SettingKey } from './settings';

export type SessionInfo = {
    user: { id: number, name: string, login: string, role: Role };
    deviceName: string;
};

export type AppState = {
    /** sistema sem administrador: só a tela de primeiro acesso funciona */
    needsSetup: boolean;
    systemName: string;
    session: SessionInfo | null;
    version: string;
};

export type CameraStatusInfo = {
    /** online: recebendo vídeo | connecting | error | idle: sem gravar nem detectar (só ao vivo) | disabled */
    state: 'online' | 'connecting' | 'error' | 'idle' | 'disabled';
    recording: boolean;
    motion: boolean;
    error: string | null;
    lastSegmentAt: string | null;
    updatedAt: string | null;
};

export type CameraInfo = {
    id: number;
    name: string;
    enabled: boolean;
    sortOrder: number;
    recordMode: RecordMode;
    motionEnabled: boolean;
    hasSub: boolean;
    status: CameraStatusInfo;
};

/** só para o admin (tela de edição): inclui as fontes com senha */
export type CameraDetail = CameraInfo & {
    sourceMain: string;
    sourceSub: string | null;
    connection: ConnectionValues | null;
    recordAudio: boolean;
    transcode: Transcode;
    retentionDays: number | null;
    motionSensitivity: number;
    preSeconds: number;
    postSeconds: number;
};

export type SegmentInfo = { id: number, startAt: string, endAt: string, sizeBytes: number, hasMotion: boolean };

export type EventInfo = { id: number, cameraId: number, cameraName: string, type: 'motion', startAt: string, endAt: string | null, score: number, hasSnapshot: boolean };

export type UserInfo = {
    id: number;
    name: string;
    login: string;
    role: Role;
    active: boolean;
    allCameras: boolean;
    cameraIds: number[];
    lastLoginAt: string | null;
    createdAt: string;
};

export type DeviceSessionInfo = { id: number, deviceName: string, userAgent: string | null, lastSeenAt: string, createdAt: string, current: boolean };

export type DiscoveredDevice = {
    host: string;
    /** de onde veio: onvif (WS-Discovery), dvrip (XMeye), rtsp (porta 554 aberta) */
    kinds: ('onvif' | 'dvrip' | 'rtsp')[];
    name: string | null;
    /** fonte sugerida (sem senha) */
    url: string | null;
    port: number | null;
    /** já cadastrada (mesmo IP numa câmera existente) */
    knownCameraId: number | null;
};

export type StreamTestResult = {
    ok: boolean;
    /** JPEG em data: URL */
    snapshot: string | null;
    codecs: string[];
    error: string | null;
};

export type CameraTestResult = {
    main: StreamTestResult;
    sub: StreamTestResult | null;
    /** a fonte RTSP falhou por TCP e funcionou por UDP: os resultados acima são do teste por UDP */
    udpFallback: boolean;
};

export type SettingsInfo = { values: Settings, lockedByEnv: SettingKey[] };

export type DiskInfo = { path: string, totalBytes: number, freeBytes: number, usedBytes: number, recordingsBytes: number };

export type SystemInfo = {
    version: string;
    recorder: { alive: boolean, lastSeenAt: string | null, startedAt: string | null };
    go2rtc: { alive: boolean, version: string | null };
    disk: DiskInfo | null;
    cameras: { total: number, online: number, recording: number };
    recordings: { count: number, bytes: number, oldest: string | null };
    paths: { data: string, recordings: string, backups: string };
};

export type BackupFileInfo = { name: string, sizeBytes: number, createdAt: string, auto: boolean };
