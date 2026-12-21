/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Backup da CONFIGURAÇÃO (câmeras, usuários, permissões e ajustes) em um arquivo JSON
 * 2026.12.21 - Câmeras levam a configuração de PTZ (ptz), zonas, avisos, alarme e recursos
 *
 * ⚠️ As gravações NÃO entram (são grandes demais e vencem sozinhas). O índice delas também não.
 * ⚠️ O arquivo tem as senhas das câmeras (nas fontes) e os hashes das senhas dos usuários: guarde com cuidado.
 *    Os arquivos são criados com permissão 600.
 * Usado pela web (baixar / restaurar) e pelo recorder (backup automático diário).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '@nvr/shared';
import { prisma } from './client';
import { backupsDir } from './paths';
import { bumpConfigRev } from './settings';

export const BACKUP_FORMAT = 1;

export type BackupFile = {
    app: 'free-nvr';
    format: number;
    createdAt: string;
    settings: Record<string, unknown>;
    cameras: {
        id: number, name: string, enabled: boolean, sortOrder: number, sourceMain: string, sourceSub: string | null, connection: string | null,
        recordMode: string, recordAudio: boolean, transcode: string, streamMode?: string, retentionDays: number | null, motionEnabled: boolean,
        motionSensitivity: number, detectLabels?: string, detectMode?: string, motionDebug?: boolean, preSeconds: number, postSeconds: number, ptz?: string | null,
        zones?: string | null, motionInZonesOnly?: boolean, alerts?: string | null, alarm?: string | null, extras?: string | null,
    }[];
    users: { id: number, name: string, login: string, passwordHash: string, role: string, allCameras: boolean, active: boolean }[];
    userCameras: { userId: number, cameraId: number }[];
};

export async function exportConfig(): Promise<BackupFile> {
    const [settings, cameras, users, userCameras] = await Promise.all([
        prisma.setting.findMany({ where: { key: { in: Object.keys(DEFAULT_SETTINGS) } } }),
        prisma.camera.findMany({ where: { deletedAt: null }, orderBy: { id: 'asc' } }),
        prisma.user.findMany({ orderBy: { id: 'asc' } }),
        prisma.userCamera.findMany(),
    ]);
    return {
        app: 'free-nvr',
        format: BACKUP_FORMAT,
        createdAt: new Date().toISOString(),
        settings: Object.fromEntries(settings.map(s => { try { return [s.key, JSON.parse(s.value)]; } catch { return [s.key, null]; } })),
        cameras: cameras.map(c => ({
            id: c.id, name: c.name, enabled: c.enabled, sortOrder: c.sortOrder, sourceMain: c.sourceMain, sourceSub: c.sourceSub, connection: c.connection,
            recordMode: c.recordMode, recordAudio: c.recordAudio, transcode: c.transcode, streamMode: c.streamMode, retentionDays: c.retentionDays, motionEnabled: c.motionEnabled,
            motionSensitivity: c.motionSensitivity, detectLabels: c.detectLabels, detectMode: c.detectMode, motionDebug: c.motionDebug, preSeconds: c.preSeconds, postSeconds: c.postSeconds, ptz: c.ptz,
            zones: c.zones, motionInZonesOnly: c.motionInZonesOnly, alerts: c.alerts, alarm: c.alarm, extras: c.extras,
        })),
        users: users.map(u => ({ id: u.id, name: u.name, login: u.login, passwordHash: u.passwordHash, role: u.role, allCameras: u.allCameras, active: u.active })),
        userCameras: userCameras.filter(uc => cameras.some(c => c.id === uc.cameraId)),
    };
}

/** Confere o formato (sem zod aqui para não depender dele no recorder) */
export function parseBackup(raw: unknown): BackupFile {
    const b = raw as Partial<BackupFile> | null;
    if (!b || b.app !== 'free-nvr' || typeof b.format !== 'number') throw new Error('Este arquivo não é um backup do Free NVR');
    if (b.format > BACKUP_FORMAT) throw new Error('Backup de uma versão mais nova do Free NVR: atualize o sistema antes de restaurar');
    if (!Array.isArray(b.cameras) || !Array.isArray(b.users) || !Array.isArray(b.userCameras) || typeof b.settings !== 'object') throw new Error('Backup incompleto ou corrompido');
    if (!b.users.some(u => u.role === 'admin' && u.active)) throw new Error('O backup não tem nenhum administrador ativo');
    return b as BackupFile;
}

/**
 * Restaura: troca TODOS os usuários e ajustes pelos do backup e as câmeras pelas do backup (mesmo id = mesma câmera,
 * as gravações continuam ligadas a ela; câmera que não está no backup é removida, sem apagar as gravações).
 * Todas as sessões são encerradas (todo mundo entra de novo).
 */
export async function restoreConfig(b: BackupFile) {
    const ids = b.cameras.map(c => c.id);
    await prisma.$transaction(async tx => {
        await tx.userSession.deleteMany({});
        await tx.userCamera.deleteMany({});
        await tx.user.deleteMany({});
        await tx.camera.updateMany({ where: { id: { notIn: ids }, deletedAt: null }, data: { deletedAt: new Date() } });
        for (const c of b.cameras) {
            const data = {
                name: c.name, enabled: c.enabled, sortOrder: c.sortOrder, sourceMain: c.sourceMain, sourceSub: c.sourceSub, connection: c.connection,
                recordMode: c.recordMode as 'continuous' | 'events' | 'off', recordAudio: c.recordAudio, transcode: c.transcode as 'copy' | 'h264',
                // backups de antes de 2026.12.17 não têm o modo: padrão
                streamMode: (['standard', 'main_priority', 'dual'].includes(c.streamMode ?? '') ? c.streamMode : 'standard') as 'standard' | 'main_priority' | 'dual',
                retentionDays: c.retentionDays, motionEnabled: c.motionEnabled, motionSensitivity: c.motionSensitivity, preSeconds: c.preSeconds,
                // backups de antes de 2026.12.19 não têm: todos os tipos de movimento
                detectLabels: c.detectLabels || 'person,vehicle,animal,other',
                // backups de antes de 2026.12.20: com IA, sem registro do movimento
                detectMode: (c.detectMode === 'simple' ? 'simple' : 'ai') as 'ai' | 'simple',
                motionDebug: c.motionDebug === true,
                // backups de antes de 2026.12.21: sem PTZ
                ptz: typeof c.ptz === 'string' ? c.ptz : null,
                zones: typeof c.zones === 'string' ? c.zones : null,
                motionInZonesOnly: c.motionInZonesOnly === true,
                alerts: typeof c.alerts === 'string' ? c.alerts : null,
                alarm: typeof c.alarm === 'string' ? c.alarm : null,
                extras: typeof c.extras === 'string' ? c.extras : null,
                postSeconds: c.postSeconds, deletedAt: null, purgeRequested: false,
            };
            await tx.camera.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data });
        }
        for (const u of b.users) {
            await tx.user.create({ data: { id: u.id, name: u.name, login: u.login, passwordHash: u.passwordHash, role: u.role as 'admin' | 'viewer', allCameras: u.allCameras, active: u.active } });
        }
        for (const uc of b.userCameras) {
            if (ids.includes(uc.cameraId) && b.users.some(u => u.id === uc.userId)) await tx.userCamera.create({ data: uc });
        }
        for (const [key, v] of Object.entries(b.settings)) {
            if (!(key in DEFAULT_SETTINGS)) continue;
            const value = JSON.stringify(v);
            await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
        }
    });
    await bumpConfigRev();
}

// ─── Arquivos ───────────────────────────────────────────────────────────────

const NAME_RE = /^nvr-config-(\d{8}-\d{6})(-auto)?\.json$/;
const stamp = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;

export const isBackupName = (name: string) => NAME_RE.test(name);

/** Grava um backup em NVR_BACKUPS_DIR (permissão 600). Retorna o caminho. */
export async function writeBackupFile(auto: boolean): Promise<string> {
    const dir = backupsDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `nvr-config-${stamp()}${auto ? '-auto' : ''}.json`);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(await exportConfig(), null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return file;
}

export function listBackups(): { name: string, sizeBytes: number, createdAt: string, auto: boolean }[] {
    const dir = backupsDir();
    let names: string[] = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.filter(isBackupName).map(name => {
        const st = fs.statSync(path.join(dir, name));
        return { name, sizeBytes: st.size, createdAt: st.mtime.toISOString(), auto: name.endsWith('-auto.json') };
    }).sort((a, b) => b.name.localeCompare(a.name));
}

/** Mantém só os `keep` backups AUTOMÁTICOS mais novos (os feitos à mão ficam) */
export function pruneBackups(keep: number): string[] {
    const removed: string[] = [];
    for (const b of listBackups().filter(x => x.auto).slice(keep)) {
        fs.rmSync(path.join(backupsDir(), b.name), { force: true });
        removed.push(b.name);
    }
    return removed;
}
