/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Lê as câmeras ativas do banco no formato do recorder
 */
import { prisma } from '@nvr/db';
import { parseDetectLabels } from '@nvr/shared';
import type { CamConfig } from './camera';
import type { StreamSpec } from './go2rtc';

export async function loadCameras(): Promise<{ all: CamConfig[], enabled: CamConfig[], disabledIds: number[] }> {
    const rows = await prisma.camera.findMany({
        where: { deletedAt: null },
        orderBy: { id: 'asc' },
        // gravação manual em andamento (a web liga/desliga e avisa pelo _configRev)
        include: { Events: { where: { type: 'manual', endAt: null }, select: { id: true }, take: 1 } },
    });
    const all = rows.map(r => ({
        id: r.id, name: r.name, sourceMain: r.sourceMain, sourceSub: r.sourceSub, recordMode: r.recordMode, recordAudio: r.recordAudio,
        transcode: r.transcode, streamMode: r.streamMode, motionEnabled: r.motionEnabled, motionSensitivity: r.motionSensitivity, detectLabels: parseDetectLabels(r.detectLabels), detectMode: r.detectMode, motionDebug: r.motionDebug, preSeconds: r.preSeconds, postSeconds: r.postSeconds,
        manual: r.Events.length > 0,
    }));
    const enabledIds = new Set(rows.filter(r => r.enabled).map(r => r.id));
    return { all, enabled: all.filter(c => enabledIds.has(c.id)), disabledIds: rows.filter(r => !r.enabled).map(r => r.id) };
}

/** câmeras desligadas saem do go2rtc também (nem o ao vivo conecta nelas) */
export const toSpecs = (cams: CamConfig[]): StreamSpec[] => cams.map(c => ({ cameraId: c.id, main: c.sourceMain, sub: c.sourceSub }));
