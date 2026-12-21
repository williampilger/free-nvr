/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ no recorder: seguir movimento e voltar para a posição padrão
 *
 * Um por câmera com PTZ ligado (CameraWorker). Lê a situação do PTZ no banco a cada POLL_MS: quem estiver no joystick
 * (a web marca `manualUntil`) manda; enquanto isso o seguir e a volta automática esperam.
 * Seguir: a cada alvo que a IA (ou o detector, em "qualquer movimento") mostra fora do meio da imagem, dá um PASSO
 * (gira por um tempo proporcional ao quanto falta e para) e espera a imagem assentar antes de olhar de novo. Com a
 * câmera girando a imagem inteira muda: a detecção fica pausada (`busy`) e, quando volta, recomeça o fundo.
 * Volta: `returnAfterSeconds` depois do último movimento (qualquer um), se não houver movimento em andamento.
 */
import {
    getPtzState, ptzCaps, ptzGoHome, ptzManualActive, ptzPositionNow, ptzSession, ptzStartMove, ptzStopMove, type OnvifTarget, type PtzState,
} from '@nvr/db';
import { ptzTrackStep, type PtzCaps, type PtzConfig, type PtzTrackTarget } from '@nvr/shared';
import type { Box } from './ai';
import LogSystem from './log';

const POLL_MS = 500;
/** depois de parar, a imagem leva um tempo para assentar (foco, exposição, quadros em trânsito) */
export const PTZ_SETTLE_MS = 1500;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export class PtzController {
    private timer: ReturnType<typeof setInterval> | null = null;
    private state: PtzState | null = null;
    private caps: PtzCaps | null = null;
    /** a detecção ignora os quadros até aqui (câmera girando + assentar) */
    private busyUntil = 0;
    /** um passo do seguir ou uma volta em andamento */
    private acting = false;
    /** quadros/caixas de antes disso são de outra posição */
    private viewSince = 0;
    /** última vez que foi para a posição padrão (não repete enquanto não houver outro movimento) */
    private homedAt = 0;
    private homing: { aborted: boolean } | null = null;
    private errorAt = 0;

    constructor(private cameraId: number, private cfg: PtzConfig, private target: OnvifTarget, private motionActive: () => boolean) { }

    update(cfg: PtzConfig, target: OnvifTarget) {
        this.cfg = cfg;
        this.target = target;
    }

    start() {
        this.timer ??= setInterval(() => void this.poll(), POLL_MS);
    }

    async stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (this.homing) this.homing.aborted = true;
    }

    /** seguir movimento ligado */
    get tracking() { return this.cfg.track.enabled; }

    /** a detecção deve ignorar os quadros (a câmera está girando ou acabou de girar) */
    busy(now = Date.now()) { return now < this.busyUntil; }

    private async poll() {
        try {
            const s = await getPtzState(this.cameraId);
            this.state = s;
            this.caps = ptzCaps(s);
            const now = Date.now();
            // movimento de qualquer um (joystick inclusive): pausa a detecção até assentar
            if (s.velSince) this.busyUntil = Math.max(this.busyUntil, now + PTZ_SETTLE_MS);
            else if (s.lastMoveAt) this.busyUntil = Math.max(this.busyUntil, s.lastMoveAt.getTime() + PTZ_SETTLE_MS);
            if (s.lastMoveAt) this.viewSince = Math.max(this.viewSince, s.lastMoveAt.getTime() + PTZ_SETTLE_MS);
            if (ptzManualActive(s, now) && this.homing) this.homing.aborted = true;
            await this.maybeReturn(s, now);
        } catch (e) {
            this.fail('situação do PTZ', e);
        }
    }

    /** volta para a posição padrão depois de `returnAfterSeconds` sem mexer */
    private async maybeReturn(s: PtzState, now: number) {
        const after = this.cfg.returnAfterSeconds * 1000;
        if (!after || this.acting || s.velSince || ptzManualActive(s, now) || this.motionActive()) return;
        if (!this.cfg.home && !this.caps?.home) return;
        const last = s.lastMoveAt?.getTime() ?? 0;
        if (!last || now - last < after || this.homedAt >= last) return;
        if (this.cfg.home) {
            const p = ptzPositionNow(s, this.cfg, now), h = this.cfg.home;
            if (Math.abs(p.pan - h.pan) < 0.01 && Math.abs(p.tilt - h.tilt) < 0.01) { this.homedAt = now; return; }
        }
        this.acting = true;
        const token = { aborted: false };
        this.homing = token;
        try {
            const ptz = await ptzSession(this.cameraId, this.target);
            this.busyUntil = Number.MAX_SAFE_INTEGER;
            LogSystem.info(261221180101, 'PTZ: voltando para a posição padrão', { cameraId: this.cameraId });
            await ptzGoHome(this.cameraId, this.cfg, ptz, this.caps, 'auto', async () => token.aborted || this.motionActive() || ptzManualActive(await getPtzState(this.cameraId)));
        } catch (e) {
            this.fail('voltar para a posição padrão', e);
        } finally {
            this.homedAt = Date.now();
            this.busyUntil = Date.now() + PTZ_SETTLE_MS;
            this.viewSince = this.busyUntil;
            this.acting = false;
            if (this.homing === token) this.homing = null;
        }
    }

    /**
     * Um alvo visto no quadro de `frameAt`: se o seguir está ligado, é do tipo marcado e está fora do meio, dá um passo.
     * Ignora alvo de quadro de antes do último movimento (outra posição) e enquanto alguém está no joystick.
     */
    async track(kind: PtzTrackTarget, box: Box, frameAt: number) {
        const cfg = this.cfg;
        if (!cfg.track.enabled || !cfg.track.targets.includes(kind) || this.acting) return;
        const now = Date.now();
        if (frameAt < this.viewSince || this.busy(now)) return;
        const s = this.state;
        if (!s || s.velSince || ptzManualActive(s, now)) return;
        const step = ptzTrackStep(box, cfg);
        if (!step) return;
        this.acting = true;
        try {
            const ptz = await ptzSession(this.cameraId, this.target);
            this.busyUntil = now + step.ms + PTZ_SETTLE_MS;
            const r = await ptzStartMove(this.cameraId, cfg, ptz, step.want, 'auto', step.ms + 300);
            if (!r.still) {
                await sleep(Math.min(step.ms, r.msToLimit ?? Infinity));
                await ptzStopMove(this.cameraId, cfg, ptz, 'auto', !!this.caps?.position);
            }
            const end = Date.now();
            this.busyUntil = end + PTZ_SETTLE_MS;
            this.viewSince = this.busyUntil;
        } catch (e) {
            this.fail('seguir movimento', e);
        } finally {
            this.acting = false;
        }
    }

    private fail(what: string, e: unknown) {
        // câmera fora do ar: um aviso por minuto, não um por passo
        if (Date.now() - this.errorAt < 60_000) return;
        this.errorAt = Date.now();
        LogSystem.warn(261221180102, `PTZ (${what}): ${(e as Error).message}`, { cameraId: this.cameraId });
    }
}
