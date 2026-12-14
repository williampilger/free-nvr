/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Caminho do sistema no domínio (NVR_BASE_PATH, ex. "/cameras"; "" = raiz). Vem do build (next.config.ts).
 *   <Link>, router e redirect() do Next já colocam o caminho sozinhos. Use withBase() só em URL "crua":
 *   fetch, <img>/<video> src, <a href> de download, WebSocket, service worker.
 */
export const BASE_PATH: string = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** "/api/x" -> "/cameras/api/x" */
export const withBase = (path: string) => `${BASE_PATH}${path}`;
