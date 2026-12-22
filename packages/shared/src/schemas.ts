/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Validação (zod) das entradas da API. O front usa os mesmos esquemas nos formulários.
 * 2026.12.21 - Câmera com PTZ (ptz); os esquemas do PTZ ficam em ptz.ts
 * 2026.12.21 - Zonas, avisos, alarme e recursos (alerts.ts)
 * 2026.12.21 - Excluir gravações (recordingsDelete); proteger um trecho já gravado (recordingsProtect)
 * 2026.12.22 - recordingsDelete.ranges: vários intervalos soltos (o vídeo de vários eventos)
 */
import { z } from 'zod';
import { DETECT_MODES, OBJECT_LABELS, RECORD_MODES, ROLES, STREAM_MODES, TRANSCODES } from './enums';
import { RTSP_TRANSPORTS } from './presets';
import { zodSchema_alarm, zodSchema_alerts, zodSchema_extras, zodSchema_zones } from './alerts';
import { zodSchema_ptzConfig } from './ptz';
import { EVENTS_BULK_MAX } from './tags';
import { SETTINGS_SCHEMA } from './settings';

const name = z.string().trim().min(1, 'Informe o nome').max(60, 'Nome muito longo');
const login = z.string().trim().toLowerCase().min(2, 'Usuário muito curto').max(40, 'Usuário muito longo')
    .regex(/^[a-z0-9._@-]+$/, 'Use só letras, números, ponto, hífen, _ ou @');
export const password = z.string().min(8, 'A senha precisa de pelo menos 8 caracteres').max(200);

export const zodSchema_login = z.object({
    login: z.string().trim().toLowerCase().min(1).max(100),
    password: z.string().min(1).max(200),
    deviceName: z.string().trim().max(80).optional(),
});

/** primeiro acesso: cria o administrador */
export const zodSchema_setup = z.object({
    name,
    login,
    password,
    systemName: z.string().trim().min(1).max(60).optional(),
    deviceName: z.string().trim().max(80).optional(),
});

export const zodSchema_password = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password });

export const zodSchema_userSave = z.object({
    name,
    login,
    /** obrigatória ao criar; na edição, vazio mantém a atual */
    password: password.optional().or(z.literal('')),
    role: z.enum(ROLES),
    active: z.boolean().default(true),
    allCameras: z.boolean().default(true),
    cameraIds: z.array(z.number().int().positive()).max(500).default([]),
});
export type UserSaveData = z.infer<typeof zodSchema_userSave>;

const source = z.string().trim().min(1, 'Informe o endereço da câmera').max(2000)
    .refine(s => !/[\r\n]/.test(s), 'Endereço inválido');

export const zodSchema_connection = z.object({
    preset: z.string().max(40),
    host: z.string().trim().max(255).optional(),
    port: z.number().int().min(1).max(65535).nullable().optional(),
    user: z.string().max(200).optional(),
    password: z.string().max(200).optional(),
    channel: z.number().int().min(1).max(256).nullable().optional(),
    url: z.string().trim().max(2000).optional(),
    subUrl: z.string().trim().max(2000).optional(),
    device: z.string().trim().max(200).optional(),
    transport: z.enum(RTSP_TRANSPORTS).optional(),
});

export const zodSchema_cameraSave = z.object({
    name,
    enabled: z.boolean().default(true),
    sourceMain: source,
    sourceSub: source.nullable().optional().or(z.literal('').transform(() => null)),
    connection: zodSchema_connection.nullable().optional(),
    recordMode: z.enum(RECORD_MODES),
    recordAudio: z.boolean().default(true),
    transcode: z.enum(TRANSCODES).default('copy'),
    streamMode: z.enum(STREAM_MODES).default('standard'),
    /** null = padrão do sistema */
    retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
    motionEnabled: z.boolean().default(true),
    motionSensitivity: z.number().int().min(1).max(100).default(50),
    /** o que vira evento (pelo menos um) */
    detectLabels: z.array(z.enum(OBJECT_LABELS)).min(1, 'Escolha pelo menos um tipo de movimento').default([...OBJECT_LABELS]),
    detectMode: z.enum(DETECT_MODES).default('ai'),
    motionDebug: z.boolean().default(false),
    preSeconds: z.number().int().min(0).max(60).default(5),
    postSeconds: z.number().int().min(2).max(300).default(10),
    /** null = sem PTZ */
    ptz: zodSchema_ptzConfig.nullable().default(null),
    zones: zodSchema_zones,
    /** detectar movimento só dentro das zonas */
    motionInZonesOnly: z.boolean().default(false),
    /** null = sem avisos */
    alerts: zodSchema_alerts.nullable().default(null),
    /** null = sem alarme */
    alarm: zodSchema_alarm.nullable().default(null),
    /** luz, sirene e falar; null = nenhum */
    extras: zodSchema_extras.nullable().default(null),
}).refine(d => !d.motionInZonesOnly || d.zones.length > 0, { message: 'Para detectar só dentro das zonas, desenhe pelo menos uma zona', path: ['motionInZonesOnly'] });
export type CameraSaveData = z.infer<typeof zodSchema_cameraSave>;

/** "Testar conexão": fontes ainda não salvas */
export const zodSchema_cameraTest = z.object({ sourceMain: source, sourceSub: source.nullable().optional() });

export const zodSchema_cameraOrder = z.object({ ids: z.array(z.number().int().positive()).max(500) });

export const zodSchema_cameraRemove = z.object({ purgeRecordings: z.boolean().default(false) });

/** 2026.12.16 - gravação manual: começar / parar */
export const zodSchema_manual = z.object({ action: z.enum(['start', 'stop']) });

/** exportação mais longa aceita (horas): 4 câmeras x 24 h já é muita coisa para um download */
export const EXPORT_MAX_HOURS = 24;
/** quanto tempo a exportação pronta fica disponível para baixar (horas) */
export const EXPORT_TTL_HOURS = 24;
/** câmeras na mesma exportação (vão num ZIP) */
export const EXPORT_MAX_CAMERAS = 16;

export const zodSchema_exportCreate = z.object({
    cameraIds: z.array(z.number().int().positive()).min(1, 'Escolha pelo menos uma câmera').max(EXPORT_MAX_CAMERAS),
    startAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
}).refine(d => new Date(d.endAt) > new Date(d.startAt), { message: 'O fim precisa ser depois do início', path: ['endAt'] })
    .refine(d => new Date(d.endAt).getTime() - new Date(d.startAt).getTime() <= EXPORT_MAX_HOURS * 3600_000, { message: `No máximo ${EXPORT_MAX_HOURS} horas por exportação`, path: ['endAt'] });

const deleteRange = z.object({
    cameraId: z.number().int().positive(),
    startAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
}).refine(d => new Date(d.endAt) > new Date(d.startAt), { message: 'O fim precisa ser depois do início', path: ['endAt'] });

/**
 * 🔐 admin - apaga as gravações de câmeras num intervalo. dryRun: só conta o que sumiria (a prévia do "Excluir")
 * 2026.12.22 - ou de vários intervalos soltos (`ranges`: o vídeo de vários eventos de uma vez)
 */
export const zodSchema_recordingsDelete = z.object({
    cameraIds: z.array(z.number().int().positive()).max(64).default([]),
    startAt: z.iso.datetime().optional(),
    endAt: z.iso.datetime().optional(),
    ranges: z.array(deleteRange).max(EVENTS_BULK_MAX).default([]),
    /** também as gravações manuais (protegidas da limpeza) */
    includeProtected: z.boolean().default(false),
    dryRun: z.boolean().default(false),
}).refine(d => d.ranges.length > 0 || (d.cameraIds.length > 0 && !!d.startAt && !!d.endAt), { message: 'Escolha pelo menos uma câmera', path: ['cameraIds'] })
    .refine(d => !d.startAt || !d.endAt || new Date(d.endAt) > new Date(d.startAt), { message: 'O fim precisa ser depois do início', path: ['endAt'] });
export type RecordingsDeleteData = z.input<typeof zodSchema_recordingsDelete>;
export type RecordingsDeleteParsed = z.output<typeof zodSchema_recordingsDelete>;

/** proteger um trecho já gravado (vira uma gravação manual com esse horário: a limpeza não apaga) */
export const zodSchema_recordingsProtect = z.object({
    cameraId: z.number().int().positive(),
    startAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
}).refine(d => new Date(d.endAt) > new Date(d.startAt), { message: 'O fim precisa ser depois do início', path: ['endAt'] });
export type RecordingsProtectData = z.infer<typeof zodSchema_recordingsProtect>;

export const zodSchema_onvifProfiles = z.object({ host: z.string().trim().min(1).max(255), port: z.number().int().min(1).max(65535).default(80), user: z.string().max(200).default(''), password: z.string().max(200).default('') });

export const zodSchema_settings = SETTINGS_SCHEMA.partial();

export const zodSchema_meUpdate = z.object({ name: name.optional(), deviceName: z.string().trim().max(80).optional() });
