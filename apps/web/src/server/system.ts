/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Tela Sistema: versão, recorder, go2rtc, disco e gravações
 */
import 'server-only';
import { backupsDir, dataDir, getInternal, prisma, recordingsDir } from '@nvr/db';
import { NVR_VERSION, type SystemInfo } from '@nvr/shared';
import { statusInfo } from './cameras';
import { go2rtcVersion } from './go2rtc';

export async function systemInfo(): Promise<SystemInfo> {
    const [rec, disk, g2r, cams, agg, oldest] = await Promise.all([
        getInternal<{ lastSeenAt: string, startedAt: string }>('_recorder'),
        getInternal<{ totalBytes?: number, freeBytes?: number, recordingsBytes: number }>('_disk'),
        go2rtcVersion(),
        prisma.camera.findMany({ where: { deletedAt: null }, include: { Status: true } }),
        prisma.segment.aggregate({ _count: true, _sum: { sizeBytes: true } }),
        prisma.segment.findFirst({ orderBy: { startAt: 'asc' }, select: { startAt: true } }),
    ]);
    const st = cams.map(c => statusInfo(c, c.Status));
    return {
        version: NVR_VERSION,
        recorder: { alive: !!rec && Date.now() - new Date(rec.lastSeenAt).getTime() < 40_000, lastSeenAt: rec?.lastSeenAt ?? null, startedAt: rec?.startedAt ?? null },
        go2rtc: { alive: !!g2r, version: g2r },
        disk: disk?.totalBytes ? { path: recordingsDir(), totalBytes: disk.totalBytes, freeBytes: disk.freeBytes ?? 0, usedBytes: disk.totalBytes - (disk.freeBytes ?? 0), recordingsBytes: disk.recordingsBytes } : null,
        cameras: { total: cams.length, online: st.filter(s => s.state === 'online').length, recording: st.filter(s => s.recording).length },
        recordings: { count: agg._count, bytes: agg._sum.sizeBytes ?? 0, oldest: oldest?.startAt.toISOString() ?? null },
        paths: { data: dataDir(), recordings: recordingsDir(), backups: backupsDir() },
    };
}
