/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Qual arquivo gravado cobre o horário t
 * 2026.12.21 - outageAt: o horário t caiu numa queda (câmera sem imagem / gravador parado / detecção parada)?
 *
 * Em caso de sobreposição:
 *  - a imagem principal ganha da secundária (a secundária só sobra onde a principal faltou, mas na troca os dois
 *    arquivos se sobrepõem por alguns segundos);
 *  - entre os da mesma imagem, vale o que começou por ÚLTIMO (índice antigo com arquivo "durando" horas).
 * `segs` em ordem de início.
 */
import { formatTime, OUTAGE_KIND_LABEL, type OutageInfo } from '@nvr/shared';

type Seg = { startAt: string, endAt: string, quality?: 'main' | 'sub' };

export function segmentIndexAt(segs: Seg[], t: number): number {
    let sub = -1;
    for (let i = segs.length - 1; i >= 0; i--) {
        const s = new Date(segs[i].startAt).getTime();
        if (s > t) continue;
        if (t >= new Date(segs[i].endAt).getTime()) continue;
        if (segs[i].quality !== 'sub') return i;
        if (sub < 0) sub = i;
    }
    return sub;
}

export function segmentAt<T extends Seg>(segs: T[], t: number): T | undefined {
    const i = segmentIndexAt(segs, t);
    return i >= 0 ? segs[i] : undefined;
}

/** queda que cobre o horário t (endAt null = ainda sem imagem) */
export function outageAt(outages: OutageInfo[] | undefined, t: number): OutageInfo | undefined {
    return outages?.find(o => new Date(o.startAt).getTime() <= t && t < (o.endAt ? new Date(o.endAt).getTime() : Date.now()));
}

/** aviso para quem assiste: "Câmera sem imagem neste horário" + de quando até quando */
export function outageNotice(o: OutageInfo): { title: string, detail: string } {
    const span = `Das ${formatTime(o.startAt, false)} ${o.endAt ? `às ${formatTime(o.endAt, false)}` : 'até agora'}`;
    return {
        title: `${OUTAGE_KIND_LABEL[o.kind]} neste horário`,
        detail: o.kind === 'camera' ? `${span}: a câmera não mandou imagem (desligada, sem rede ou travada).`
            : o.kind === 'detection' ? `${span}: a câmera gravava, mas a detecção de movimento não recebia imagem (nada disparou; no modo só com movimento, os trechos não ficaram).`
                : `${span}: o gravador não estava funcionando.`,
    };
}
