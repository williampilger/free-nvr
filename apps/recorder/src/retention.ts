/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Limpeza das gravações (a cada minuto)
 *
 *  1. Câmera removida com "apagar as gravações": apaga tudo dela já. Removida sem isso: as gravações vencem
 *     normalmente; quando acabam, o registro da câmera some de vez.
 *  2. Modo "events": trechos sem movimento (nem na margem antes/depois) são apagados alguns minutos depois.
 *  3. Idade: trechos e eventos mais velhos que a retenção da câmera (ou a padrão).
 *  4. Disco: acima de maxDiskPercent, apaga os trechos mais antigos (de qualquer câmera) até baixar.
 *  5. Pastas de dias que ficaram vazias.
 * 2026.12.16 - Trechos protegidos (keep: dentro de uma gravação manual) nunca são apagados por 2, 3 ou 4, e as
 *   gravações manuais (eventos) também ficam. Só somem com a câmera removida com "apagar as gravações" ou quando a
 *   pessoa tira a proteção.
 * 2026.12.20 - Registro do movimento (<id>/motionlog/<dia>): os dias mais velhos que a retenção da câmera somem junto.
 * 2026.12.21 - Quedas (outages): as da câmera somem com a retenção dela; as do gravador, com a maior retenção.
 */
import fs from 'node:fs';
import path from 'node:path';
import { prisma, recordingsDir } from '@nvr/db';
import { motionLogDirRel, type Settings } from '@nvr/shared';
import ENV from './env';
import LogSystem from './log';

const BATCH = 500;

const rm = (rel: string | null) => {
    if (!rel) return;
    try { fs.rmSync(path.join(recordingsDir(), rel), { force: true }); } catch (e) {
        LogSystem.warn(261214130101, `não consegui apagar ${rel}: ${(e as Error).message}`);
    }
};

async function deleteSegments(rows: { id: number, path: string }[]) {
    for (const r of rows) rm(r.path);
    for (let i = 0; i < rows.length; i += BATCH) await prisma.segment.deleteMany({ where: { id: { in: rows.slice(i, i + BATCH).map(r => r.id) } } });
    return rows.length;
}

async function deleteEvents(rows: { id: number, snapshot: string | null }[]) {
    for (const r of rows) rm(r.snapshot);
    for (let i = 0; i < rows.length; i += BATCH) await prisma.event.deleteMany({ where: { id: { in: rows.slice(i, i + BATCH).map(r => r.id) } } });
    return rows.length;
}

export function diskUsage(): { totalBytes: number, freeBytes: number } | null {
    try {
        const s = fs.statfsSync(recordingsDir());
        return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
    } catch {
        return null;
    }
}

export async function runRetention(settings: Settings) {
    const now = Date.now();
    const cams = await prisma.camera.findMany({ select: { id: true, deletedAt: true, purgeRequested: true, recordMode: true, retentionDays: true, preSeconds: true, postSeconds: true } });
    let removed = 0;

    for (const c of cams) {
        // 1. câmera removida
        if (c.deletedAt && c.purgeRequested) {
            for (;;) {
                const segs = await prisma.segment.findMany({ where: { cameraId: c.id }, select: { id: true, path: true }, take: BATCH });
                if (!segs.length) break;
                removed += await deleteSegments(segs);
            }
            fs.rmSync(path.join(recordingsDir(), String(c.id)), { recursive: true, force: true });
            await prisma.camera.delete({ where: { id: c.id } });
            LogSystem.info(261214130102, 'câmera removida e gravações apagadas', { cameraId: c.id });
            continue;
        }
        if (c.deletedAt && !(await prisma.segment.count({ where: { cameraId: c.id } }))) {
            fs.rmSync(path.join(recordingsDir(), String(c.id)), { recursive: true, force: true });
            await prisma.camera.delete({ where: { id: c.id } });
            continue;
        }

        // 2. modo events: trecho sem movimento perto
        if (c.recordMode === 'events' && !c.deletedAt) {
            const limit = new Date(now - (c.postSeconds + ENV.SEGMENT_SECONDS + 120) * 1000);
            const cands = await prisma.segment.findMany({ where: { cameraId: c.id, hasMotion: false, keep: false, endAt: { lt: limit } }, select: { id: true, path: true, startAt: true, endAt: true }, take: BATCH, orderBy: { startAt: 'asc' } });
            const drop: { id: number, path: string }[] = [];
            const keep: number[] = [];
            for (const s of cands) {
                const hit = await prisma.event.findFirst({
                    where: { cameraId: c.id, type: 'motion', startAt: { lte: new Date(s.endAt.getTime() + c.preSeconds * 1000) }, OR: [{ endAt: null }, { endAt: { gte: new Date(s.startAt.getTime() - c.postSeconds * 1000) } }] },
                    select: { id: true },
                });
                if (hit) keep.push(s.id); else drop.push(s);
            }
            if (keep.length) await prisma.segment.updateMany({ where: { id: { in: keep } }, data: { hasMotion: true } });
            removed += await deleteSegments(drop);
        }

        // 3. idade
        const days = c.retentionDays ?? settings.retentionDays;
        const cutoff = new Date(now - days * 86_400_000);
        for (;;) {
            const old = await prisma.segment.findMany({ where: { cameraId: c.id, keep: false, endAt: { lt: cutoff } }, select: { id: true, path: true }, take: BATCH });
            if (!old.length) break;
            removed += await deleteSegments(old);
        }
        await deleteEvents(await prisma.event.findMany({ where: { cameraId: c.id, type: 'motion', startAt: { lt: cutoff } }, select: { id: true, snapshot: true } }));
        deleteOldMotionLogs(c.id, cutoff);
        await prisma.outage.deleteMany({ where: { cameraId: c.id, endAt: { lt: cutoff } } });
    }
    // quedas do gravador valem para todas as câmeras: ficam enquanto alguma ainda guarda aquele dia
    const maxDays = Math.max(settings.retentionDays, ...cams.map(c => c.retentionDays ?? 0));
    await prisma.outage.deleteMany({ where: { kind: 'system', endAt: { lt: new Date(now - maxDays * 86_400_000) } } });

    // 4. disco cheio
    let guard = 0;
    for (let du = diskUsage(); du && du.totalBytes > 0 && guard < 200; du = diskUsage(), guard++) {
        const usedPct = ((du.totalBytes - du.freeBytes) / du.totalBytes) * 100;
        if (usedPct <= settings.maxDiskPercent) break;
        const oldest = await prisma.segment.findMany({ where: { keep: false }, orderBy: { startAt: 'asc' }, take: 50, select: { id: true, path: true, startAt: true } });
        if (!oldest.length) {
            if (guard === 0) LogSystem.ERROR(261214130103, `disco das gravações com ${usedPct.toFixed(0)}% de uso e nada mais para apagar (só gravações manuais protegidas ou arquivos de fora)`);
            break;
        }
        removed += await deleteSegments(oldest);
        const last = oldest.at(-1)!.startAt;
        await deleteEvents(await prisma.event.findMany({ where: { type: 'motion', startAt: { lt: last } }, select: { id: true, snapshot: true } }));
        if (guard === 0) LogSystem.warn(261214130104, `disco com ${usedPct.toFixed(0)}% de uso (limite ${settings.maxDiskPercent}%): apagando as gravações mais antigas`);
    }

    // 5. pastas de dias vazias
    cleanEmptyDirs();
    if (removed) LogSystem.debug(261214130105, `limpeza: ${removed} arquivos apagados`);
}

/** registro do movimento: apaga os dias (UTC) inteiros antes do corte */
export function deleteOldMotionLogs(cameraId: number, cutoff: Date) {
    const dir = path.join(recordingsDir(), motionLogDirRel(cameraId));
    const keepFrom = cutoff.toISOString().slice(0, 10);
    let days: string[] = [];
    try { days = fs.readdirSync(dir); } catch { return; }
    for (const d of days) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < keepFrom) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
    }
}

function cleanEmptyDirs() {
    const root = recordingsDir();
    const today = new Date().toISOString().slice(0, 10);
    let cams: string[] = [];
    try { cams = fs.readdirSync(root); } catch { return; }
    for (const c of cams) {
        if (!/^\d+$/.test(c)) continue;
        let days: string[] = [];
        try { days = fs.readdirSync(path.join(root, c)); } catch { continue; }
        for (const d of days) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= today) continue;
            try { fs.rmdirSync(path.join(root, c, d)); } catch { /* não está vazia */ }
        }
    }
}
