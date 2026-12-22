/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Tipos das respostas da API (datas sempre como string ISO)
 * 2026.12.21 - PTZ: CameraInfo.ptz (resumo para quem vê) e CameraDetail.ptzConfig (admin)
 * 2026.12.21 - Zonas, avisos, alarme, luz/sirene/falar
 * 2026.12.21 - RecordingsDeleteResult (excluir gravações); EventInfo.protectedBy
 * 2026.12.22 - Tags: TagInfo, EventInfo.tags, EventsBulkResult
 */
import type { DetectMode, ObjectLabel, OutageKind, Quality, RecordMode, Role, StreamMode, Transcode } from './enums';
import type { ConnectionValues } from './presets';
import type { AlarmRules, AlertRules, CameraExtras, Zone } from './alerts';
import type { PtzConfig, PtzInfo } from './ptz';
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
    /**
     * online: recebendo vídeo | degraded: funcionando com a imagem de reserva (error diz qual e desde quando) |
     * connecting | error | idle: sem gravar nem detectar (só ao vivo) | disabled
     */
    state: 'online' | 'degraded' | 'connecting' | 'error' | 'idle' | 'disabled';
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
    /** gravação manual em andamento desde (ISO), ou null */
    manualSince: string | null;
    /** câmera que gira (PTZ ligado), com o que este usuário pode fazer; null = sem PTZ */
    ptz: PtzInfo | null;
    /** botões do ao vivo: luz, sirene (administrador) e falar */
    extras: { light: boolean, siren: boolean, talk: boolean };
    /** alarme armado agora nesta câmera */
    alarmArmed: boolean;
};

/** só para o admin (tela de edição): inclui as fontes com senha */
export type CameraDetail = CameraInfo & {
    sourceMain: string;
    sourceSub: string | null;
    connection: ConnectionValues | null;
    recordAudio: boolean;
    transcode: Transcode;
    streamMode: StreamMode;
    retentionDays: number | null;
    motionSensitivity: number;
    detectLabels: ObjectLabel[];
    detectMode: DetectMode;
    /** registro do movimento (diagnóstico) ligado */
    motionDebug: boolean;
    preSeconds: number;
    postSeconds: number;
    ptzConfig: PtzConfig | null;
    zones: Zone[];
    motionInZonesOnly: boolean;
    alerts: AlertRules | null;
    alarm: AlarmRules | null;
    extrasConfig: CameraExtras | null;
};

/** keep: protegido da limpeza (dentro de uma gravação manual) */
export type SegmentInfo = { id: number, startAt: string, endAt: string, sizeBytes: number, hasMotion: boolean, keep: boolean, quality: Quality };

/** 2026.12.21 - período sem imagem (endAt null = ainda sem imagem). reason: o erro que o gravador via */
export type OutageInfo = { kind: OutageKind, startAt: string, endAt: string | null, reason: string | null };

/** motion: movimento detectado | manual: gravação manual (endAt null = ainda gravando) */
export type EventInfo = {
    id: number, cameraId: number, cameraName: string, type: 'motion' | 'manual', startAt: string, endAt: string | null, score: number, hasSnapshot: boolean,
    /** o que a IA identificou (null = sem IA ou gravação manual) */
    label: ObjectLabel | null,
    /** caixa do rótulo na foto, normalizada [x, y, largura, altura] */
    box: [number, number, number, number] | null,
    /** 2026.12.21 - gravação manual (id) que protege este movimento da limpeza (a própria, se é manual); null = não */
    protectedBy: number | null,
    /** 2026.12.22 - tags do evento (por nome) */
    tags: TagInfo[],
};

/** 2026.12.22 - tag (etiqueta). `events`: em quantos eventos está (só na lista das tags) */
export type TagInfo = { id: number, name: string, color: string, events?: number };

/** o que a ação em massa fez (`skipped`: eventos em que não se aplicava, ex.: já protegido; `msg`: o resumo) */
export type EventsBulkResult = { done: number, skipped: number, msg: string };

/** gravação manual: em andamento desde (ISO) e, ao parar, a exportação criada para baixar */
export type ManualResult = { manualSince: string | null, exportId: number | null };

export type ExportStatus = 'pending' | 'waiting' | 'running' | 'done' | 'error';

export type ExportInfo = {
    id: number;
    cameraIds: number[];
    cameraNames: string[];
    startAt: string;
    endAt: string;
    status: ExportStatus;
    message: string | null;
    fileName: string | null;
    sizeBytes: number | null;
    fromManual: boolean;
    createdAt: string;
    expiresAt: string | null;
};

/** dias com gravação: um item por dia pedido (true = tem gravação de alguma das câmeras) */
export type RecordingDays = { days: boolean[] };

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

/** o que a exclusão de gravações apagou (ou apagaria, na prévia) */
export interface RecordingsDeleteResult {
    /** arquivos de vídeo (trechos) */
    segments: number
    bytes: number
    /** eventos de movimento (com a foto) */
    events: number
    /** gravações manuais apagadas (só com includeProtected) */
    manual: number
    /** trechos protegidos (gravação manual) que ficaram por não ter marcado "incluir" */
    protectedKept: number
    /** o que sai de fato: os trechos são arquivos inteiros (alguns minutos), então pode passar um pouco das pontas */
    from: string | null
    to: string | null
}
