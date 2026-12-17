/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Qual arquivo gravado cobre o horário t
 *
 * Em caso de sobreposição:
 *  - a imagem principal ganha da secundária (a secundária só sobra onde a principal faltou, mas na troca os dois
 *    arquivos se sobrepõem por alguns segundos);
 *  - entre os da mesma imagem, vale o que começou por ÚLTIMO (índice antigo com arquivo "durando" horas).
 * `segs` em ordem de início.
 */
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
