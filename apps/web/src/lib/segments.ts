/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Qual arquivo gravado cobre o horário t
 *
 * Em caso de sobreposição, vale o que começou por ÚLTIMO: um arquivo com marca de tempo quebrada (índice antigo)
 * podia "durar" horas e, pegando o primeiro, o player tocava sempre ele (o mesmo quadro da manhã o dia inteiro).
 * `segs` em ordem de início.
 */
type Seg = { startAt: string, endAt: string };

export function segmentIndexAt(segs: Seg[], t: number): number {
    for (let i = segs.length - 1; i >= 0; i--) {
        const s = new Date(segs[i].startAt).getTime();
        if (s > t) continue;
        if (t < new Date(segs[i].endAt).getTime()) return i;
    }
    return -1;
}

export function segmentAt<T extends Seg>(segs: T[], t: number): T | undefined {
    const i = segmentIndexAt(segs, t);
    return i >= 0 ? segs[i] : undefined;
}
