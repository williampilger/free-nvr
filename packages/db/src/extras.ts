/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Luz e sirene da câmera (ONVIF) e o modo geral do alarme
 *
 * Usado pela web (botões no ao vivo) e pelo recorder (alarme: liga a sirene/luz por um tempo). Ligar por um tempo
 * agenda o desligar neste processo; câmera cujo comando não tem "desligar" (comando auxiliar só de ligar) fica como
 * ela mesma decidir.
 */
import type { AlarmMode, CameraAction, CameraExtras } from '@nvr/shared';
import type { Camera } from './generated/prisma/client';
import { OnvifError } from './onvif';
import { ptzSession, ptzTarget } from './ptz';
import { getInternal, setInternal } from './settings';

const offTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** liga/desliga a luz ou a sirene. `seconds`: desliga sozinho depois (só ao ligar) */
export async function cameraAction(cam: Pick<Camera, 'id' | 'connection' | 'sourceMain'>, extras: CameraExtras, which: 'light' | 'siren', on: boolean, seconds = 0) {
    const action: CameraAction | null = extras[which];
    if (!action) throw new OnvifError(which === 'light' ? 'A luz desta câmera não está configurada' : 'A sirene desta câmera não está configurada', 'unsupported');
    const target = ptzTarget(cam, extras.port);
    if (!target) throw new OnvifError('Não deu para saber o endereço da câmera (cadastre pelo IP)', 'network');
    const key = `${cam.id}:${which}`;
    clearTimeout(offTimers.get(key));
    offTimers.delete(key);
    const c = await ptzSession(cam.id, target, action.kind === 'aux');
    if (action.kind === 'relay') await c.setRelay(action.token, on);
    else if (on) await c.sendAux(action.on);
    else if (action.off) await c.sendAux(action.off);
    else throw new OnvifError('Esta câmera não informou um comando para desligar (ela desliga sozinha)', 'unsupported');
    if (on && seconds > 0 && (action.kind === 'relay' || action.off)) {
        offTimers.set(key, setTimeout(() => {
            offTimers.delete(key);
            void cameraAction(cam, extras, which, false).catch(() => { });
        }, seconds * 1000));
    }
}

/** modo geral do alarme (pelos horários / armado / desarmado) */
export async function getAlarmMode(): Promise<AlarmMode> {
    const m = await getInternal<AlarmMode>('_alarmMode');
    return m === 'armed' || m === 'disarmed' ? m : 'auto';
}
export async function setAlarmMode(m: AlarmMode) { await setInternal('_alarmMode', m); }
