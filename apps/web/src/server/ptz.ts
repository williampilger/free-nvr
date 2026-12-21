/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ pela tela: joystick, ir para a posição padrão, marcar posição padrão/limites, testar
 *
 * O joystick fala DIRETO com a câmera (ONVIF), sem passar pelo recorder: o laço do banco (2 s) seria lento demais
 * para mover a câmera na mão. O recorder fica sabendo pelo banco (PtzState.manualUntil) e não segue nem volta
 * sozinho enquanto alguém está no joystick.
 * Segurança do movimento: o aparelho repete o comando a cada ~300 ms enquanto o dedo está no joystick; se os
 * comandos pararem de chegar (rede caiu, aba fechada), a câmera para em WATCHDOG_MS. Chegando num limite, para lá.
 */
import 'server-only';
import {
    bumpConfigRev, cameraPtz, dropPtzSession, getPtzState, prisma, ptzCaps, ptzGoHome, ptzPositionNow, ptzSaveCaps, ptzSession,
    ptzSetPosition, ptzStartMove, ptzStateInfo, ptzStopMove, ptzTarget, testOnvifPtz, OnvifError,
} from '@nvr/db';
import { PTZ_LIMIT_LABEL, type PtzCaps, type PtzCommand, type PtzConfig, type PtzSetup, type PtzStateInfo } from '@nvr/shared';
import type { AuthInfo } from '@/lib/authenticate';
import { ForbiddenError, InconsistencyError, InputError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { getVisibleCamera } from './cameras';

/** sem comando novo por este tempo, a câmera para (o aparelho repete a cada ~300 ms) */
const WATCHDOG_MS = 1200;

/** por câmera: timer que para a câmera (watchdog ou limite) e a ida para a posição padrão em andamento */
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const homing = new Map<number, { aborted: boolean }>();

async function ptzCamera(auth: AuthInfo, cameraId: number) {
    const cam = await getVisibleCamera(auth, cameraId);
    const cfg = cameraPtz(cam);
    if (!cfg) throw new InconsistencyError('Esta câmera não tem PTZ ligado', 261221173001);
    if (auth.user.role !== 'admin' && !cfg.viewersCanMove) throw new ForbiddenError('Só um administrador pode mover esta câmera', 261221173002);
    const target = ptzTarget(cam, cfg.port);
    if (!target) throw new InconsistencyError('Não deu para saber o endereço da câmera para o PTZ (cadastre pelo IP)', 261221173003);
    return { cam, cfg, target };
}

/** erro do ONVIF em mensagem para a tela (a sessão cai para reconectar da próxima vez) */
function onvifFail(cameraId: number, e: unknown, code: number): never {
    dropPtzSession(cameraId);
    if (e instanceof OnvifError) throw new InconsistencyError(e.message, code);
    throw e;
}

function clearTimer(cameraId: number) {
    const t = timers.get(cameraId);
    if (t) clearTimeout(t);
    timers.delete(cameraId);
}

export async function ptzState(auth: AuthInfo, cameraId: number): Promise<PtzStateInfo> {
    const cam = await getVisibleCamera(auth, cameraId);
    const cfg = cameraPtz(cam);
    if (!cfg) throw new InconsistencyError('Esta câmera não tem PTZ ligado', 261221173004);
    return ptzStateInfo(await getPtzState(cameraId), cfg);
}

export async function ptzCommand(auth: AuthInfo, cameraId: number, cmd: PtzCommand): Promise<PtzStateInfo> {
    const { cfg, target } = await ptzCamera(auth, cameraId);
    // qualquer comando interrompe a ida para a posição padrão em andamento
    const h = homing.get(cameraId);
    if (h) h.aborted = true;
    clearTimer(cameraId);
    try {
        const ptz = await ptzSession(cameraId, target);
        const caps = ptzCaps(await getPtzState(cameraId));
        if (cmd.action === 'move') {
            const r = await ptzStartMove(cameraId, cfg, ptz, cmd, 'manual', WATCHDOG_MS + 300);
            // comandos que chegam juntos: só o último timer vale
            clearTimer(cameraId);
            if (!r.still) {
                const ms = Math.min(WATCHDOG_MS, r.msToLimit ?? Infinity);
                timers.set(cameraId, setTimeout(() => {
                    timers.delete(cameraId);
                    void ptzStopMove(cameraId, cfg, ptz, 'manual', !!caps?.position).catch(() => { });
                }, Math.max(0, ms)));
            }
        } else if (cmd.action === 'stop') {
            await ptzStopMove(cameraId, cfg, ptz, 'manual', !!caps?.position);
        } else {
            if (!cfg.home && !caps?.home) throw new InputError('Nenhuma posição padrão marcada (use "Posição padrão aqui")', 261221173007);
            const token = { aborted: false };
            homing.set(cameraId, token);
            // pela estimativa pode levar vários segundos: responde já e vai andando
            void ptzGoHome(cameraId, cfg, ptz, caps, 'manual', () => token.aborted)
                .then(ok => { if (!ok) LogSystem.warn(261221173005, 'ir para a posição padrão: nenhuma posição padrão marcada', { cameraId }); })
                .catch(e => LogSystem.warn(261221173006, `ir para a posição padrão: ${(e as Error).message}`, { cameraId }))
                .finally(() => { if (homing.get(cameraId) === token) homing.delete(cameraId); });
        }
    } catch (e) {
        if (e instanceof InputError) throw e;
        onvifFail(cameraId, e, 261221173008);
    }
    return ptzStateInfo(await getPtzState(cameraId), cfg);
}

/** grava a configuração de PTZ da câmera (o recorder pega pelo _configRev) */
async function savePtzConfig(cameraId: number, cfg: PtzConfig) {
    await prisma.camera.update({ where: { id: cameraId }, data: { ptz: JSON.stringify(cfg) } });
    await bumpConfigRev();
}

/** 🔐 admin: posição padrão / limites na posição de agora, recalibrar, seguir movimento */
export async function ptzSetup(auth: AuthInfo, cameraId: number, d: PtzSetup): Promise<{ msg: string, state: PtzStateInfo }> {
    const { cam, cfg, target } = await ptzCamera(auth, cameraId);
    const s = await getPtzState(cameraId);
    if (s.velSince) throw new InconsistencyError('Espere a câmera parar', 261221173009);
    const pos = ptzPositionNow(s, cfg);
    let msg = '';
    const next: PtzConfig = { ...cfg };
    switch (d.action) {
        case 'setHome': {
            next.home = pos;
            msg = 'Posição padrão marcada';
            // a câmera que tem Home própria também guarda (vale mesmo se a estimativa errar)
            if (ptzCaps(s)?.home) {
                try { await (await ptzSession(cameraId, target)).setHome(); } catch { /* a nossa já está guardada */ }
            }
            break;
        }
        case 'recalibrate': {
            await ptzSetPosition(cameraId, cfg.home ?? { pan: 0, tilt: 0, zoom: 0 });
            msg = 'Pronto: a posição de agora é a posição padrão';
            break;
        }
        case 'markLimit': {
            const lim = { panMin: null, panMax: null, tiltMin: null, tiltMax: null, ...cfg.limits };
            const v = d.side.startsWith('pan') ? pos.pan : pos.tilt;
            // limite do lado errado da posição padrão não faz sentido (ela ficaria fora)
            const home = cfg.home;
            if (home) {
                const h = d.side.startsWith('pan') ? home.pan : home.tilt;
                if ((d.side.endsWith('Min') && v > h + 0.002) || (d.side.endsWith('Max') && v < h - 0.002)) {
                    throw new InputError(`O limite da ${PTZ_LIMIT_LABEL[d.side]} precisa ficar do lado ${PTZ_LIMIT_LABEL[d.side]} da posição padrão`, 261221173010);
                }
            }
            lim[d.side] = v;
            next.limits = lim;
            msg = `Limite (${PTZ_LIMIT_LABEL[d.side]}) marcado`;
            break;
        }
        case 'clearLimits':
            next.limits = null;
            msg = 'Limites removidos';
            break;
        case 'track':
            next.track = { ...cfg.track, enabled: d.enabled };
            msg = d.enabled ? 'Seguir movimento ligado' : 'Seguir movimento desligado';
            break;
    }
    if (d.action !== 'recalibrate') await savePtzConfig(cameraId, next);
    LogSystem.info(261221173011, `PTZ: ${msg} (${cam.name})`, { userId: auth.user.id, cameraId });
    return { msg: `261221173012 - ${msg}`, state: ptzStateInfo(await getPtzState(cameraId), next) };
}

/**
 * 🔐 admin: "Testar PTZ" (o formulário pode ainda não estar salvo). Câmera cadastrada com a senha em branco no
 * formulário usa a salva. Dá uma girada curta de ida e volta para ver se a posição é informada.
 */
export async function ptzTest(d: { host: string, port: number, user: string, password: string, cameraId: number | null }): Promise<PtzCaps> {
    let { password } = d;
    if (!password && d.cameraId) {
        const cam = await prisma.camera.findFirst({ where: { id: d.cameraId, deletedAt: null } });
        const saved = cam ? ptzTarget(cam, d.port) : null;
        password = saved?.password ?? '';
    }
    const caps = await testOnvifPtz({ host: d.host, port: d.port, user: d.user, password });
    if (d.cameraId) {
        dropPtzSession(d.cameraId);
        await ptzSaveCaps(d.cameraId, caps).catch(() => { });
    }
    return caps;
}
