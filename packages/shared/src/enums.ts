/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Enums (espelho do packages/db/prisma/schema.prisma: valores em minúsculas, iguais nos dois)
 */

export const ROLES = ['admin', 'viewer'] as const;
export type Role = typeof ROLES[number];
export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrador', viewer: 'Só assistir' };

/**
 * Como a câmera grava:
 *  - continuous: o tempo todo (os movimentos ficam marcados na linha do tempo)
 *  - events: só os trechos com movimento (com alguns segundos antes e depois)
 *  - off: não grava (só ao vivo)
 */
export const RECORD_MODES = ['continuous', 'events', 'off'] as const;
export type RecordMode = typeof RECORD_MODES[number];
export const RECORD_MODE_LABEL: Record<RecordMode, string> = {
    continuous: 'Gravar o tempo todo',
    events: 'Gravar só quando houver movimento',
    off: 'Não gravar (só ao vivo)',
};

/**
 * Vídeo das gravações:
 *  - copy: grava o vídeo da câmera como ele vem (quase sem uso de CPU). Recomendado.
 *  - h264: converte para H.264 (toca em qualquer navegador, mas usa bastante CPU). Útil para câmeras H.265 + Firefox.
 */
export const TRANSCODES = ['copy', 'h264'] as const;
export type Transcode = typeof TRANSCODES[number];
export const TRANSCODE_LABEL: Record<Transcode, string> = {
    copy: 'Original da câmera (recomendado, quase sem CPU)',
    h264: 'Converter para H.264 (compatível com tudo, usa bastante CPU)',
};

export const EVENT_TYPES = ['motion'] as const;
export type EventType = typeof EVENT_TYPES[number];
