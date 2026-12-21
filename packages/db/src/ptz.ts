/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ: o que web e recorder fazem igual (conexão ONVIF da câmera, posição guardada no banco, mover/parar
 *   registrando a estimativa). A web (joystick) e o recorder (seguir movimento, volta automática) mexem na mesma câmera:
 *   quem está no joystick marca `manualUntil` e o recorder espera.
 */
import {
    parsePtzConfig, ptzClampToLimits, ptzIntegrate, ptzPathByTime, ptzVelocity, type ConnectionValues, type PtzCaps, type PtzConfig, type PtzPosition, type PtzStateInfo, type PtzVelocity,
} from '@nvr/shared';
import { prisma } from './client';
import type { Camera, PtzState } from './generated/prisma/client';
import { OnvifPtz, type OnvifTarget } from './onvif';

/** quanto tempo o joystick "segura" a câmera depois do último comando */
export const PTZ_MANUAL_HOLD_MS = 15_000;

/** onde falar ONVIF com a câmera: host e usuário/senha do cadastro (ou da URL), porta do PTZ */
export function ptzTarget(c: Pick<Camera, 'connection' | 'sourceMain'>, port: number): OnvifTarget | null {
    let conn: ConnectionValues | null = null;
    try { conn = c.connection ? JSON.parse(c.connection) as ConnectionValues : null; } catch { conn = null; }
    let host = conn?.host?.trim() || '';
    let user = conn?.user ?? '';
    let password = conn?.password ?? '';
    if (conn?.preset === 'yoosee') user = 'admin';
    if (!host || (!user && !password)) {
        try {
            const u = new URL(c.sourceMain.replace(/^[a-z0-9+]+:/i, 'http:'));
            host ||= u.hostname.replace(/^\[|\]$/g, '');
            user ||= decodeURIComponent(u.username);
            password ||= decodeURIComponent(u.password);
        } catch { /* fonte sem URL (ffmpeg:, usb...) */ }
    }
    if (!host) return null;
    return { host, port, user, password };
}

// ─── Conexões (uma por câmera, reaproveitada) ───────────────────────────────

const sessions = new Map<string, { key: string, at: number, ptz: Promise<OnvifPtz> }>();
const SESSION_TTL = 10 * 60_000;

/**
 * Conexão ONVIF da câmera (descobre perfil e endereços uma vez a cada 10 min, ou quando o cadastro muda).
 * `requirePtz` false: também serve câmera sem PTZ (luz/sirene por relé).
 */
export function ptzSession(cameraId: number, t: OnvifTarget, requirePtz = true): Promise<OnvifPtz> {
    const id = `${cameraId}:${requirePtz ? 'ptz' : 'any'}`;
    const key = `${t.host}:${t.port}:${t.user}:${t.password}`;
    const s = sessions.get(id);
    if (s && s.key === key && Date.now() - s.at < SESSION_TTL) return s.ptz;
    const ptz = OnvifPtz.connect(t, requirePtz);
    sessions.set(id, { key, at: Date.now(), ptz });
    ptz.catch(() => { if (sessions.get(id)?.ptz === ptz) sessions.delete(id); });
    return ptz;
}
export const dropPtzSession = (cameraId: number) => { sessions.delete(`${cameraId}:ptz`); sessions.delete(`${cameraId}:any`); };

// ─── Estado (banco) ─────────────────────────────────────────────────────────

/** situação do PTZ da câmera (cria na primeira vez). O recorder lê 2x por segundo: leitura simples */
export async function getPtzState(cameraId: number): Promise<PtzState> {
    return (await prisma.ptzState.findUnique({ where: { cameraId } }))
        ?? prisma.ptzState.upsert({ where: { cameraId }, create: { cameraId }, update: {} });
}

/** posição de agora: a guardada + o que andou desde `velSince` */
export function ptzPositionNow(s: PtzState, cfg: PtzConfig, now = Date.now()): PtzPosition {
    const p = { pan: s.pan, tilt: s.tilt, zoom: s.zoom };
    if (!s.velSince) return p;
    return ptzIntegrate(p, { pan: s.velPan, tilt: s.velTilt, zoom: s.velZoom }, now - s.velSince.getTime(), cfg.travelSeconds);
}

export function ptzCaps(s: PtzState | null): PtzCaps | null {
    if (!s?.caps) return null;
    try { return JSON.parse(s.caps) as PtzCaps; } catch { return null; }
}

export function ptzStateInfo(s: PtzState, cfg: PtzConfig, now = Date.now()): PtzStateInfo {
    return {
        position: ptzPositionNow(s, cfg, now),
        source: s.source === 'device' ? 'device' : 'estimate',
        moving: !!s.velSince,
        manualUntil: s.manualUntil && s.manualUntil.getTime() > now ? s.manualUntil.toISOString() : null,
        caps: ptzCaps(s),
    };
}

/** alguém está no joystick (o seguir e a volta automática esperam) */
export const ptzManualActive = (s: PtzState, now = Date.now()) => !!s.manualUntil && s.manualUntil.getTime() > now;

export type PtzMover = 'manual' | 'auto';

/**
 * Começa (ou muda) um movimento: manda para a câmera e guarda a posição de agora + a velocidade nova.
 * Devolve a velocidade aplicada (já com travas e limites) e quando chega num limite (ms), para quem chamou parar lá.
 */
export async function ptzStartMove(cameraId: number, cfg: PtzConfig, ptz: OnvifPtz, want: PtzVelocity, by: PtzMover, timeoutMs = 2000) {
    const now = Date.now();
    const s = await getPtzState(cameraId);
    const pos = ptzPositionNow(s, cfg, now);
    const { screen, device, msToLimit } = ptzVelocity(cfg, pos, want);
    const still = !screen.pan && !screen.tilt && !screen.zoom;
    if (still) await ptz.stop();
    else await ptz.continuousMove(device.pan, device.tilt, device.zoom, msToLimit !== null ? Math.min(timeoutMs, msToLimit + 100) : timeoutMs);
    await prisma.ptzState.update({
        where: { cameraId },
        data: {
            pan: pos.pan, tilt: pos.tilt, zoom: pos.zoom,
            velPan: screen.pan, velTilt: screen.tilt, velZoom: screen.zoom, velSince: still ? null : new Date(now),
            lastMoveAt: new Date(now),
            ...(by === 'manual' ? { manualUntil: new Date(now + PTZ_MANUAL_HOLD_MS) } : {}),
        },
    });
    return { screen, msToLimit, still };
}

/** para: manda parar e guarda onde ficou (pela câmera, se ela informa; senão pela estimativa) */
export async function ptzStopMove(cameraId: number, cfg: PtzConfig, ptz: OnvifPtz, by: PtzMover, useDevice: boolean) {
    const now = Date.now();
    await ptz.stop().catch(() => { /* a câmera pode já ter parado sozinha (timeout) */ });
    const s = await getPtzState(cameraId);
    let pos = ptzPositionNow(s, cfg, now);
    let source = 'estimate';
    if (useDevice) {
        const dev = await ptz.position().catch(() => null);
        if (dev) {
            pos = { pan: cfg.invertPan ? -dev.pan : dev.pan, tilt: cfg.invertTilt ? -dev.tilt : dev.tilt, zoom: dev.zoom };
            source = 'device';
        }
    }
    await prisma.ptzState.update({
        where: { cameraId },
        data: {
            pan: pos.pan, tilt: pos.tilt, zoom: pos.zoom, source, velPan: 0, velTilt: 0, velZoom: 0, velSince: null, lastMoveAt: new Date(now),
            ...(by === 'manual' ? { manualUntil: new Date(now + PTZ_MANUAL_HOLD_MS) } : {}),
        },
    });
    return pos;
}

/** a posição de agora passa a ser `pos` (recalibrar: a câmera está na posição padrão) */
export async function ptzSetPosition(cameraId: number, pos: PtzPosition) {
    await getPtzState(cameraId);
    await prisma.ptzState.update({ where: { cameraId }, data: { pan: pos.pan, tilt: pos.tilt, zoom: pos.zoom, velPan: 0, velTilt: 0, velZoom: 0, velSince: null } });
}

export async function ptzSaveCaps(cameraId: number, caps: PtzCaps) {
    await getPtzState(cameraId);
    await prisma.ptzState.update({ where: { cameraId }, data: { caps: JSON.stringify(caps) } });
}

/** configuração de PTZ da câmera (null = sem PTZ ou desligado) */
export function cameraPtz(c: Pick<Camera, 'ptz'>): PtzConfig | null {
    const cfg = parsePtzConfig(c.ptz);
    return cfg?.enabled ? cfg : null;
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Vai para a posição padrão. Pela câmera quando dá (posição absoluta, se ela informa a posição; ou a Home dela, se
 * não temos posição padrão guardada); senão pela estimativa, eixo por eixo, andando o tempo calculado.
 * `shouldAbort` é consultado a cada 250 ms (alguém pegou o joystick): para onde estiver.
 * Devolve false se não há para onde ir.
 */
export async function ptzGoHome(cameraId: number, cfg: PtzConfig, ptz: OnvifPtz, caps: PtzCaps | null, by: PtzMover, shouldAbort: () => boolean | Promise<boolean> = () => false): Promise<boolean> {
    const home = cfg.home ? ptzClampToLimits(cfg.home, cfg.limits) : null;
    if (!home) {
        if (!caps?.home) return false;
        await ptz.gotoHome();
        await prisma.ptzState.update({ where: { cameraId }, data: { lastMoveAt: new Date() } });
        return true;
    }
    if (caps?.position && caps.absolute) {
        await ptz.absoluteMove(cfg.invertPan ? -home.pan : home.pan, cfg.invertTilt ? -home.tilt : home.tilt, home.zoom);
        await wait(1500);
        await ptzStopMove(cameraId, cfg, ptz, by, true);
        return true;
    }
    const s = await getPtzState(cameraId);
    const steps = ptzPathByTime(ptzPositionNow(s, cfg), home, cfg);
    for (const st of steps) {
        if (await shouldAbort()) break;
        await ptzStartMove(cameraId, cfg, ptz, st.want, by, Math.min(st.ms + 500, 60_000));
        const end = Date.now() + st.ms;
        let aborted = false;
        while (Date.now() < end) {
            await wait(Math.min(250, end - Date.now()));
            if (await shouldAbort()) { aborted = true; break; }
        }
        await ptzStopMove(cameraId, cfg, ptz, by, false);
        if (aborted) return true;
    }
    return true;
}
