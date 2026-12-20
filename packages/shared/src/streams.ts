/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Nomes das câmeras no go2rtc (o mesmo nome no recorder, na web e no gateway do ao vivo)
 *   cam<id>      : imagem principal
 *   cam<id>_sub  : secundária (se a câmera não tiver, aponta para a principal)
 */
export const streamName = (cameraId: number, sub = false) => `cam${cameraId}${sub ? '_sub' : ''}`;

/**
 * 2026.12.16 - Foto mais recente da câmera (relativa à pasta das gravações), escrita pelo recorder 1 vez por segundo.
 * A web mostra essa foto na hora; se ela estiver velha (recorder parado, câmera fora), pede ao go2rtc.
 */
export const liveSnapshotRel = (cameraId: number) => `${cameraId}/live.jpg`;
/** idade máxima da foto em disco para ainda contar como "ao vivo" */
export const LIVE_SNAPSHOT_MAX_AGE_MS = 15_000;

/**
 * 2026.12.20 - Registro do movimento (diagnóstico, ligado por câmera): o que o detector viu em cada quadro analisado,
 * para mostrar por cima da gravação. Um arquivo JSON Lines por hora (UTC), relativo à pasta das gravações:
 * <id>/motionlog/<AAAA-MM-DD>/<HH>.jsonl. Só entram os quadros com alguma coisa (bloco que mexeu, objeto, IA, evento).
 */
export const motionLogDirRel = (cameraId: number) => `${cameraId}/motionlog`;
export const motionLogRel = (cameraId: number, t: number) => {
    const iso = new Date(t).toISOString();
    return `${cameraId}/motionlog/${iso.slice(0, 10)}/${iso.slice(11, 13)}.jsonl`;
};
/** grade de blocos do detector (cada bloco = 1/32 da largura e 1/18 da altura do quadro de análise, 16:9) */
export const MOTION_GRID_W = 32;
export const MOTION_GRID_H = 18;
/** proporção do quadro de análise: a imagem da câmera fica centralizada nele, com faixas se a proporção for outra */
export const ANALYSIS_ASPECT = 640 / 360;
/** [x, y, largura, altura], normalizados no quadro de análise (0..1) */
export type NormBox = [number, number, number, number];
/**
 * Uma linha do registro.
 *  t: hora do quadro (ms); c: blocos que mexeram (bits da grade, linha a linha, em hex); o: objetos (manchas do tamanho
 *  mínimo); on: movimento aberto; k: s = disparou neste quadro, e = terminou, g = quadro estragado ignorado,
 *  r = a imagem inteira trocou (luz/infravermelho), d = descartado pela IA / curto demais;
 *  ai: o que a IA viu neste quadro ([rótulo, confiança, caixa]).
 */
export type MotionLogEntry = {
    t: number;
    c?: string;
    o?: NormBox[];
    on?: 1;
    k?: 's' | 'e' | 'g' | 'r' | 'd';
    ai?: [string, number, NormBox][];
};
/** hex da grade -> blocos ligados (índices) */
export function motionCells(hex: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < hex.length; i++) {
        const v = parseInt(hex[i], 16);
        for (let b = 0; b < 4; b++) if (v & (8 >> b)) out.push(i * 4 + b);
    }
    return out;
}

/** "cam12_sub" -> { cameraId: 12, sub: true } | null */
export function parseStreamName(name: string): { cameraId: number, sub: boolean } | null {
    const m = /^cam(\d{1,9})(_sub)?$/.exec(name);
    return m ? { cameraId: Number(m[1]), sub: !!m[2] } : null;
}
