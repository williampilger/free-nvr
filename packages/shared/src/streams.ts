/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Nomes das câmeras no go2rtc (o mesmo nome no recorder, na web e no gateway do ao vivo)
 *   cam<id>      : imagem principal
 *   cam<id>_sub  : secundária (se a câmera não tiver, aponta para a principal)
 */
export const streamName = (cameraId: number, sub = false) => `cam${cameraId}${sub ? '_sub' : ''}`;

/** "cam12_sub" -> { cameraId: 12, sub: true } | null */
export function parseStreamName(name: string): { cameraId: number, sub: boolean } | null {
    const m = /^cam(\d{1,9})(_sub)?$/.exec(name);
    return m ? { cameraId: Number(m[1]), sub: !!m[2] } : null;
}
