/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Avisos e alarme de um movimento (push nos aparelhos; sirene/luz da câmera no alarme)
 *
 * Um Notifier por câmera. A cada coisa identificada num movimento (rótulo + caixa), decide:
 *  - ALARME: a câmera está armada agora (horários da câmera, ou o modo geral "Armado agora"), o rótulo é dos que
 *    disparam e a caixa está nas zonas do alarme. Uma vez por movimento. Notificação insistente (fica na tela,
 *    vibração longa, urgência alta) e, se configurado, sirene/luz da câmera por alguns segundos.
 *  - AVISO: senão, se os avisos estão ligados, o rótulo e a zona batem e já passou o intervalo mínimo desta câmera.
 *    Uma vez por movimento.
 * Falha de envio nunca atrapalha a gravação: vai para o log e pronto.
 */
import { cameraAction, getAlarmMode, pushTargetsFor, pushToSubscriptions, type Camera } from '@nvr/db';
import {
    alarmArmed, boxInZones, OBJECT_ALERT_TEXT, type AlarmMode, type AlarmRules, type AlertRules, type CameraExtras, type ObjectLabel, type PushPayload, type Zone,
} from '@nvr/shared';
import type { Box } from './ai';
import LogSystem from './log';

/** o modo geral do alarme muda pela tela: lido no máximo a cada 5 s (e de novo quando a configuração muda) */
let modeCache: { at: number, mode: AlarmMode } | null = null;
export const forgetAlarmMode = () => { modeCache = null; };
async function alarmMode(): Promise<AlarmMode> {
    if (modeCache && Date.now() - modeCache.at < 5000) return modeCache.mode;
    const mode = await getAlarmMode().catch(() => 'auto' as const);
    modeCache = { at: Date.now(), mode };
    return mode;
}

export type NotifyConfig = {
    name: string;
    zones: Zone[];
    alerts: AlertRules | null;
    alarm: AlarmRules | null;
    extras: CameraExtras | null;
    /** para falar ONVIF com a câmera (sirene/luz) */
    camera: Pick<Camera, 'id' | 'connection' | 'sourceMain'>;
};

/** o que já foi mandado neste movimento */
export type NotifyState = { alerted: boolean, alarmed: boolean };

export class Notifier {
    private lastAlertAt = 0;

    constructor(private cameraId: number, private cfg: NotifyConfig) { }

    update(cfg: NotifyConfig) { this.cfg = cfg; }

    /** há algo para avisar nesta câmera (evita trabalho quando nada está ligado) */
    get active() { return !!this.cfg.alerts?.enabled || !!this.cfg.alarm?.enabled; }

    /** algo foi identificado no movimento que começou em `startAt` */
    async seen(st: NotifyState, label: ObjectLabel, box: Box | null, startAt: Date, eventId: number | null) {
        if (!this.active || (st.alarmed && st.alerted)) return;
        const now = new Date();
        const { alerts, alarm, zones } = this.cfg;
        const what = OBJECT_ALERT_TEXT[label];
        const url = `/camera/${this.cameraId}?t=${startAt.getTime()}`;
        const base = { cameraId: this.cameraId, eventId: eventId ?? undefined, at: now.toISOString(), url };

        if (!st.alarmed && alarm?.enabled && alarm.targets.includes(label) && boxInZones(box, zones, alarm.zones) && alarmArmed(alarm, await alarmMode(), now)) {
            st.alarmed = true;
            st.alerted = true;
            await this.send('alarm', { ...base, kind: 'alarm', title: `🚨 ALARME: ${this.cfg.name}`, body: `${what} detectado agora`, tag: `alarm-${this.cameraId}` });
            await this.cameraOutputs(alarm);
            return;
        }
        if (st.alerted || !alerts?.enabled || !alerts.targets.includes(label) || !boxInZones(box, zones, alerts.zones)) return;
        if (Date.now() - this.lastAlertAt < alerts.cooldownSeconds * 1000) return;
        st.alerted = true;
        this.lastAlertAt = Date.now();
        await this.send('alert', { ...base, kind: 'alert', title: this.cfg.name, body: `${what} na câmera`, tag: `alert-${this.cameraId}` });
    }

    private async send(kind: 'alert' | 'alarm', payload: PushPayload) {
        try {
            const subs = await pushTargetsFor(this.cameraId, kind);
            if (!subs.length) return;
            const r = await pushToSubscriptions(subs, payload, kind === 'alarm', kind === 'alarm' ? 600 : 1800);
            LogSystem.info(261221200101, `${kind === 'alarm' ? 'ALARME' : 'aviso'} enviado para ${r.sent} de ${subs.length} aparelho(s)${r.errors.length ? ` (falhas: ${r.errors.slice(0, 2).join('; ')})` : ''}`, { cameraId: this.cameraId });
        } catch (e) {
            LogSystem.warn(261221200102, `enviar ${kind === 'alarm' ? 'alarme' : 'aviso'}: ${(e as Error).message}`, { cameraId: this.cameraId });
        }
    }

    /** alarme: sirene e/ou luz da própria câmera por alguns segundos */
    private async cameraOutputs(alarm: AlarmRules) {
        const x = this.cfg.extras;
        if (!x) return;
        const jobs: Promise<void>[] = [];
        if (alarm.cameraSiren && x.siren) jobs.push(cameraAction(this.cfg.camera, x, 'siren', true, alarm.cameraSeconds));
        if (alarm.cameraLight && x.light) jobs.push(cameraAction(this.cfg.camera, x, 'light', true, alarm.cameraSeconds));
        const res = await Promise.allSettled(jobs);
        for (const r of res) if (r.status === 'rejected') LogSystem.warn(261221200103, `sirene/luz da câmera no alarme: ${(r.reason as Error).message}`, { cameraId: this.cameraId });
    }
}
