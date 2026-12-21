/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Quedas: quando a câmera ficou sem imagem ou o gravador esteve parado (tabela outages)
 *
 * CÂMERA (OutageTracker, um por câmera, a cada tick de 5 s): "tem imagem" = algum gravador saudável ou o olheiro
 *   recebendo quadros (ele fica sempre ligado, então vale até com a gravação desligada). Sem imagem nenhuma por
 *   OUTAGE_AFTER_MS, abre uma queda que começa na última vez em que havia imagem; a imagem voltou, fecha. A carência
 *   evita registrar reconexões curtas (troca de configuração, ffmpeg reiniciando).
 * GRAVADOR (recoverAfterRestart, ao iniciar): o pulso (_recorder.lastSeenAt, a cada 10 s e na saída) diz até quando
 *   ele esteve de pé. Parado mais que SYSTEM_GAP_MS: queda "system" do último pulso até agora. Quedas de câmera que
 *   ficaram abertas (o recorder caiu sem fechar) terminam no último pulso.
 * 2026.12.21 - DETECÇÃO PARADA: o mesmo OutageTracker, com kind "detection" e carência maior (DETECTION_STALL_MS), mede
 *   o tempo em que a gravação seguia mas a detecção não recebia quadros (a Yoosee ficou horas assim e nada avisava).
 */
import { getInternal, prisma } from '@nvr/db';
import type { OutageKind } from '@nvr/shared';

/** sem imagem nenhuma por este tempo vira queda */
export const OUTAGE_AFTER_MS = 20_000;
/** gravador parado por mais que isso vira queda "system" (reinício rápido não conta) */
export const SYSTEM_GAP_MS = 60_000;
/** detecção sem quadros (com a gravação rodando) por este tempo vira erro na câmera e queda "detection" */
export const DETECTION_STALL_MS = 60_000;

export type OutageStore = {
    open(startAt: Date, reason: string | null): Promise<number>;
    close(id: number, endAt: Date): Promise<void>;
};

export const dbOutageStore = (cameraId: number, kind: Exclude<OutageKind, 'system'> = 'camera'): OutageStore => ({
    open: async (startAt, reason) => (await prisma.outage.create({ data: { cameraId, kind, startAt, reason: reason?.slice(0, 500) ?? null } })).id,
    close: async (id, endAt) => { await prisma.outage.update({ where: { id }, data: { endAt } }); },
});

export class OutageTracker {
    private lastImageAt: number;
    private openId: number | null = null;
    private busy = false;

    /** startedAt: a câmera começou a ser lida agora (a carência conta daqui); afterMs: a carência */
    constructor(private store: OutageStore, startedAt = Date.now(), private afterMs = OUTAGE_AFTER_MS) {
        this.lastImageAt = startedAt;
    }

    get isOpen() { return this.openId !== null; }

    async update(now: number, hasImage: boolean, reason: string | null) {
        if (this.busy) return;
        this.busy = true;
        try {
            if (hasImage) {
                this.lastImageAt = now;
                if (this.openId !== null) {
                    await this.store.close(this.openId, new Date(now));
                    this.openId = null;
                }
            } else if (this.openId === null && now - this.lastImageAt >= this.afterMs) {
                this.openId = await this.store.open(new Date(this.lastImageAt), reason);
            }
        } finally {
            this.busy = false;
        }
    }

    /** a câmera deixou de ser lida (desativada, removida, gravador saindo): a queda aberta termina agora */
    async close(now = Date.now()) {
        if (this.openId === null) return;
        await this.store.close(this.openId, new Date(now));
        this.openId = null;
    }
}

/**
 * Ao iniciar, ANTES das câmeras: fecha as quedas que ficaram abertas e registra o tempo em que o gravador esteve
 * parado. Devolve a duração da parada (ms), ou null se não houve (primeira vez, ou reinício rápido).
 */
export async function recoverAfterRestart(now = new Date()): Promise<number | null> {
    const prev = await getInternal<{ lastSeenAt?: string }>('_recorder');
    const t = prev?.lastSeenAt ? new Date(prev.lastSeenAt).getTime() : NaN;
    const last = Number.isFinite(t) && t < now.getTime() ? new Date(t) : null;

    const open = await prisma.outage.findMany({ where: { endAt: null }, select: { id: true, startAt: true } });
    for (const o of open) {
        const end = last && last > o.startAt ? last : o.startAt;
        await prisma.outage.update({ where: { id: o.id }, data: { endAt: end } });
    }
    if (!last || now.getTime() - last.getTime() < SYSTEM_GAP_MS) return null;
    await prisma.outage.create({ data: { cameraId: null, kind: 'system', startAt: last, endAt: now, reason: 'O gravador esteve parado (servidor desligado, reiniciando ou sem energia)' } });
    return now.getTime() - last.getTime();
}
