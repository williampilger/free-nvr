/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Avisos por push (inscrição do aparelho), modo do alarme, luz/sirene e "Descobrir" recursos da câmera
 */
import 'server-only';
import {
    bumpConfigRev, cameraAction, discoverCameraFeatures, dropPtzSession, getAlarmMode, OnvifError, prisma, ptzTarget, pushToSubscriptions, setAlarmMode, vapidKeys,
} from '@nvr/db';
import { parseExtras, type AlarmMode, type CameraFeatures, type PushDeviceInfo, type PushPayload } from '@nvr/shared';
import type { AuthInfo } from '@/lib/authenticate';
import { ForbiddenError, InconsistencyError, InputError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { getVisibleCamera } from './cameras';

// ─── Push ───────────────────────────────────────────────────────────────────

const toDevice = (s: { id: number, deviceName: string, alerts: boolean, alarms: boolean, cameraIds: string | null, createdAt: Date, endpoint: string }, endpoint: string | null): PushDeviceInfo => {
    let cameraIds: number[] | null = null;
    try { cameraIds = s.cameraIds ? JSON.parse(s.cameraIds) as number[] : null; } catch { cameraIds = null; }
    return { id: s.id, deviceName: s.deviceName, alerts: s.alerts, alarms: s.alarms, cameraIds, createdAt: s.createdAt.toISOString(), current: s.endpoint === endpoint };
};

/** chave pública (para o aparelho se inscrever) e os aparelhos deste usuário */
export async function pushInfo(auth: AuthInfo, endpoint: string | null) {
    const { publicKey } = await vapidKeys();
    const subs = await prisma.pushSubscription.findMany({ where: { userId: auth.user.id }, orderBy: { createdAt: 'asc' } });
    return { publicKey, devices: subs.map(s => toDevice(s, endpoint)) };
}

/** inscreve (ou atualiza as preferências d)este aparelho */
export async function pushSubscribe(auth: AuthInfo, d: { subscription: { endpoint: string, keys: { p256dh: string, auth: string } }, alerts: boolean, alarms: boolean, cameraIds: number[] | null }) {
    const { endpoint, keys } = d.subscription;
    const data = {
        userId: auth.user.id, sessionId: auth.sessionId, deviceName: auth.deviceName, p256dh: keys.p256dh, auth: keys.auth,
        alerts: d.alerts, alarms: d.alarms, cameraIds: d.cameraIds ? JSON.stringify(d.cameraIds) : null, failures: 0,
    };
    await prisma.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
    return pushInfo(auth, endpoint);
}

/** para de receber neste aparelho (ou num aparelho do usuário, pelo id) */
export async function pushUnsubscribe(auth: AuthInfo, by: { endpoint?: string, id?: number }) {
    await prisma.pushSubscription.deleteMany({ where: { userId: auth.user.id, ...(by.id ? { id: by.id } : { endpoint: by.endpoint ?? '-' }) } });
    return pushInfo(auth, by.endpoint ?? null);
}

/** manda um aviso de teste para este aparelho (ou todos do usuário) */
export async function pushTest(auth: AuthInfo, endpoint: string | null, kind: 'alert' | 'alarm') {
    const subs = await prisma.pushSubscription.findMany({ where: { userId: auth.user.id, ...(endpoint ? { endpoint } : {}) } });
    if (!subs.length) throw new InconsistencyError('Este aparelho não está recebendo avisos (ative primeiro)', 261221210101);
    const payload: PushPayload = {
        kind: kind === 'alarm' ? 'alarm' : 'test',
        title: kind === 'alarm' ? '🚨 Teste de ALARME' : 'Teste de aviso',
        body: kind === 'alarm' ? 'Assim chega um alarme (fica na tela até você tocar)' : 'Assim chega um aviso de movimento',
        tag: `test-${kind}`, url: '/', at: new Date().toISOString(),
    };
    const r = await pushToSubscriptions(subs, payload, kind === 'alarm', 300);
    if (!r.sent) throw new InconsistencyError(`O serviço de push recusou: ${r.errors[0] ?? 'sem resposta'}`, 261221210102);
    return { msg: `261221210103 - Enviado para ${r.sent} aparelho(s)` };
}

// ─── Alarme (modo geral) ────────────────────────────────────────────────────

export const alarmModeInfo = async () => ({ mode: await getAlarmMode() });

/** 🔐 admin */
export async function changeAlarmMode(auth: AuthInfo, mode: AlarmMode) {
    await setAlarmMode(mode);
    await bumpConfigRev();
    LogSystem.info(261221210104, `alarme: ${mode}`, { userId: auth.user.id });
    return { mode };
}

// ─── Luz / sirene ───────────────────────────────────────────────────────────

/** luz: quem vê a câmera; sirene: administrador */
export async function cameraOutput(auth: AuthInfo, cameraId: number, which: 'light' | 'siren', on: boolean) {
    const cam = await getVisibleCamera(auth, cameraId);
    if (which === 'siren' && auth.user.role !== 'admin') throw new ForbiddenError('Só um administrador pode tocar a sirene', 261221210105);
    const extras = parseExtras(cam.extras);
    if (!extras) throw new InconsistencyError('Esta câmera não tem luz/sirene configuradas', 261221210106);
    try {
        // sirene pela tela: no máximo 60 s (se a câmera tiver como desligar)
        await cameraAction(cam, extras, which, on, which === 'siren' ? 60 : 0);
    } catch (e) {
        dropPtzSession(cameraId);
        if (e instanceof OnvifError) throw new InconsistencyError(e.message, 261221210107);
        throw e;
    }
    LogSystem.info(261221210108, `${which === 'light' ? 'luz' : 'sirene'} ${on ? 'ligada' : 'desligada'} (${cam.name})`, { userId: auth.user.id, cameraId });
    return { on };
}

/** 🔐 admin: "Descobrir" o que a câmera oferece pelo ONVIF (formulário pode não estar salvo) */
export async function discoverFeatures(d: { host: string, port: number, user: string, password: string, cameraId: number | null }): Promise<CameraFeatures> {
    let { password } = d;
    if (!password && d.cameraId) {
        const cam = await prisma.camera.findFirst({ where: { id: d.cameraId, deletedAt: null } });
        password = cam ? ptzTarget(cam, d.port)?.password ?? '' : '';
    }
    if (!d.host) throw new InputError('Informe o IP da câmera', 261221210109);
    return discoverCameraFeatures({ host: d.host, port: d.port, user: d.user, password });
}
