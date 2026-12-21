/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Câmeras: listagem (com a situação vinda do recorder), cadastro e remoção
 * Toda mudança chama bumpConfigRev(): o recorder aplica em ~2 s (go2rtc + gravação).
 * 2026.12.21 - PTZ: a configuração vai na câmera (JSON); a lista diz o que cada usuário pode fazer com ela
 * 2026.12.21 - Zonas, avisos, alarme e recursos (luz/sirene/falar); a lista diz se o alarme está armado agora
 */
import 'server-only';
import { bumpConfigRev, getAlarmMode, prisma, type Camera, type CameraStatus } from '@nvr/db';
import { alarmArmed, parseAlarm, parseAlerts, parseDetectLabels, parseExtras, parsePtzConfig, parseZones, type AlarmMode, type CameraDetail, type CameraInfo, type CameraSaveData, type CameraStatusInfo, type ConnectionValues, type PtzCaps, type PtzInfo } from '@nvr/shared';
import { canSee, type AuthInfo } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';

/** situação "velha" (recorder parado): mais de 30 s sem atualizar */
const STALE_MS = 30_000;

export function statusInfo(c: Pick<Camera, 'enabled'>, s: CameraStatus | null): CameraStatusInfo {
    if (!c.enabled) return { state: 'disabled', recording: false, motion: false, error: null, lastSegmentAt: s?.lastSegmentAt?.toISOString() ?? null, updatedAt: s?.updatedAt.toISOString() ?? null };
    if (!s) return { state: 'connecting', recording: false, motion: false, error: null, lastSegmentAt: null, updatedAt: null };
    const stale = Date.now() - s.updatedAt.getTime() > STALE_MS;
    return {
        state: stale ? 'error' : (s.state as CameraStatusInfo['state']),
        recording: !stale && s.recording,
        motion: !stale && s.motion,
        error: stale ? 'O gravador não está respondendo' : s.error,
        lastSegmentAt: s.lastSegmentAt?.toISOString() ?? null,
        updatedAt: s.updatedAt.toISOString(),
    };
}

/** gravação manual aberta (no máximo uma por câmera) */
const MANUAL_OPEN = { where: { type: 'manual' as const, endAt: null }, select: { startAt: true }, take: 1 };

/** resumo do PTZ para quem vê (null = sem PTZ ou desligado) */
function ptzInfo(c: Pick<Camera, 'ptz'> & { PtzState?: { caps: string | null } | null }, admin: boolean): PtzInfo | null {
    const p = parsePtzConfig(c.ptz);
    if (!p?.enabled) return null;
    const lim = p.limits;
    let zoom = false;
    try { zoom = !!c.PtzState?.caps && (JSON.parse(c.PtzState.caps) as PtzCaps).zoom; } catch { zoom = false; }
    return {
        canMove: admin || p.viewersCanMove,
        zoom,
        tracking: p.track.enabled,
        hasHome: !!p.home,
        hasLimits: !!lim && [lim.panMin, lim.panMax, lim.tiltMin, lim.tiltMax].some(v => v !== null),
    };
}

/** botões de recursos no ao vivo (sirene: só administrador) */
function extrasInfo(c: Pick<Camera, 'extras'>, admin: boolean) {
    const x = parseExtras(c.extras);
    return { light: !!x?.light, siren: admin && !!x?.siren, talk: !!x?.talk };
}

const toInfo = (c: Camera & { Status: CameraStatus | null, Events?: { startAt: Date }[], PtzState?: { caps: string | null } | null }, admin: boolean, mode: AlarmMode): CameraInfo => ({
    id: c.id,
    name: c.name,
    enabled: c.enabled,
    sortOrder: c.sortOrder,
    recordMode: c.recordMode,
    motionEnabled: c.motionEnabled || c.recordMode === 'events',
    hasSub: !!c.sourceSub,
    status: statusInfo(c, c.Status),
    manualSince: c.Events?.[0]?.startAt.toISOString() ?? null,
    ptz: ptzInfo(c, admin),
    extras: extrasInfo(c, admin),
    alarmArmed: alarmArmed(parseAlarm(c.alarm), mode, new Date()),
});

export async function listCameras(auth: AuthInfo): Promise<CameraInfo[]> {
    const rows = await prisma.camera.findMany({ where: { deletedAt: null }, include: { Status: true, Events: MANUAL_OPEN, PtzState: { select: { caps: true } } }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
    const mode = await getAlarmMode();
    return rows.filter(c => canSee(auth, c.id)).map(c => toInfo(c, auth.user.role === 'admin', mode));
}

/** câmera que o usuário pode ver (senão 404, sem revelar que existe) */
export async function getVisibleCamera(auth: AuthInfo, id: number) {
    const c = await prisma.camera.findFirst({ where: { id, deletedAt: null } });
    if (!c || !canSee(auth, c.id)) throw new NotFoundError('Câmera não encontrada', 261214180101);
    return c;
}

export async function getCameraDetail(id: number): Promise<CameraDetail> {
    const c = await prisma.camera.findFirst({ where: { id, deletedAt: null }, include: { Status: true, Events: MANUAL_OPEN, PtzState: { select: { caps: true } } } });
    if (!c) throw new NotFoundError('Câmera não encontrada', 261214180102);
    let connection: ConnectionValues | null = null;
    try { connection = c.connection ? (JSON.parse(c.connection) as ConnectionValues) : null; } catch { connection = null; }
    return {
        ...toInfo(c, true, await getAlarmMode()),
        sourceMain: c.sourceMain,
        sourceSub: c.sourceSub,
        connection,
        recordAudio: c.recordAudio,
        transcode: c.transcode,
        streamMode: c.streamMode,
        retentionDays: c.retentionDays,
        motionSensitivity: c.motionSensitivity,
        detectLabels: parseDetectLabels(c.detectLabels),
        detectMode: c.detectMode,
        motionDebug: c.motionDebug,
        preSeconds: c.preSeconds,
        postSeconds: c.postSeconds,
        ptzConfig: parsePtzConfig(c.ptz),
        zones: parseZones(c.zones),
        motionInZonesOnly: c.motionInZonesOnly,
        alerts: parseAlerts(c.alerts),
        alarm: parseAlarm(c.alarm),
        extrasConfig: parseExtras(c.extras),
    };
}

const toData = (d: CameraSaveData) => ({
    name: d.name,
    enabled: d.enabled,
    sourceMain: d.sourceMain,
    sourceSub: d.sourceSub || null,
    connection: d.connection ? JSON.stringify(d.connection) : null,
    recordMode: d.recordMode,
    recordAudio: d.recordAudio,
    transcode: d.transcode,
    streamMode: d.streamMode,
    retentionDays: d.retentionDays ?? null,
    // gravar só com movimento exige detectar movimento
    motionEnabled: d.motionEnabled || d.recordMode === 'events',
    motionSensitivity: d.motionSensitivity,
    detectLabels: parseDetectLabels(d.detectLabels.join(',')).join(','),
    detectMode: d.detectMode,
    motionDebug: d.motionDebug,
    preSeconds: d.preSeconds,
    postSeconds: d.postSeconds,
    ptz: d.ptz ? JSON.stringify(d.ptz) : null,
    zones: d.zones.length ? JSON.stringify(d.zones) : null,
    motionInZonesOnly: d.motionInZonesOnly,
    alerts: d.alerts ? JSON.stringify(d.alerts) : null,
    alarm: d.alarm ? JSON.stringify(d.alarm) : null,
    extras: d.extras ? JSON.stringify(d.extras) : null,
});

export async function createCamera(d: CameraSaveData) {
    const last = await prisma.camera.aggregate({ _max: { sortOrder: true }, where: { deletedAt: null } });
    const c = await prisma.camera.create({ data: { ...toData(d), sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    await bumpConfigRev();
    return getCameraDetail(c.id);
}

export async function updateCamera(id: number, d: CameraSaveData) {
    await getCameraDetail(id);
    await prisma.camera.update({ where: { id }, data: toData(d) });
    await bumpConfigRev();
    return getCameraDetail(id);
}

export async function removeCamera(id: number, purgeRecordings: boolean) {
    await getCameraDetail(id);
    await prisma.$transaction([
        prisma.camera.update({ where: { id }, data: { deletedAt: new Date(), enabled: false, purgeRequested: purgeRecordings } }),
        prisma.userCamera.deleteMany({ where: { cameraId: id } }),
    ]);
    await bumpConfigRev();
}

export async function reorderCameras(ids: number[]) {
    await prisma.$transaction(ids.map((id, i) => prisma.camera.updateMany({ where: { id, deletedAt: null }, data: { sortOrder: i + 1 } })));
}
