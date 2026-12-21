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

/**
 * 2026.12.17 - Como a câmera usa as duas imagens. Em todos os modos a gravação é UMA só: a fonte troca entre a
 * principal e a secundária na emenda entre arquivos, e a gravação nunca espera uma imagem que não chegou.
 *  - standard: detecção pela secundária; a gravação começa na secundária e passa para a principal quando ela precisa
 *    (movimento no modo "só com movimento"; sempre no modo "gravar sempre") e chega. Sem movimento, a principal fecha.
 *  - main_priority: detecção e gravação pela principal; a secundária só entra (nas duas coisas) se a principal falhar.
 *    Para câmeras cuja principal já é leve (ou cuja secundária é inútil).
 *  - dual: as duas sempre abertas; detecção pela secundária, gravação pela principal; se a principal falhar, a
 *    secundária grava. A principal está sempre pronta: nenhum segundo em baixa definição no começo do movimento.
 * Câmera sem secundária própria: só existe a principal (o modo não muda nada).
 */
export const STREAM_MODES = ['standard', 'main_priority', 'dual'] as const;
export type StreamMode = typeof STREAM_MODES[number];
export const STREAM_MODE_LABEL: Record<StreamMode, string> = {
    standard: 'Padrão: detecta pela secundária e chama a principal quando precisa gravar',
    main_priority: 'Priorizar a principal: detecta e grava pela principal (secundária só de reserva)',
    dual: 'Duas abertas: detecta pela secundária e grava sempre a principal (secundária de reserva)',
};
export const STREAM_MODE_HINT: Record<StreamMode, string> = {
    standard: 'Menos rede e CPU. No começo de um movimento, os primeiros segundos podem ficar na imagem secundária até a principal conectar.',
    main_priority: 'Para câmeras cuja principal já é leve, ou com secundária ruim. A secundária só é usada se a principal parar.',
    dual: 'A principal fica sempre conectada: o movimento já começa em alta definição. Usa mais rede e CPU.',
};

/** qualidade de um trecho gravado: main = imagem principal | sub = secundária (principal indisponível no momento) */
export const QUALITIES = ['main', 'sub'] as const;
export type Quality = typeof QUALITIES[number];

/**
 * 2026.12.21 - Por que não houve imagem num período (linha do tempo listrada):
 *  - camera: a câmera não mandou imagem nenhuma (desligada, sem rede, travada);
 *  - system: o gravador esteve parado (máquina desligada, atualização, queda): vale para todas as câmeras.
 * 2026.12.21 - detection: a gravação seguiu, mas a detecção de movimento não recebia imagem (nada disparava, e no modo
 *   "só com movimento" os trechos foram apagados).
 */
export const OUTAGE_KINDS = ['camera', 'system', 'detection'] as const;
export type OutageKind = typeof OUTAGE_KINDS[number];
export const OUTAGE_KIND_LABEL: Record<OutageKind, string> = { camera: 'Câmera sem imagem', system: 'Gravador parado', detection: 'Detecção parada' };

export const EVENT_TYPES = ['motion'] as const;
export type EventType = typeof EVENT_TYPES[number];

/**
 * O que a IA identifica no movimento. `other` = movimento em que ela não achou pessoa, veículo nem animal (luz, sombra,
 * folhas, chuva...). Cada câmera escolhe quais destes viram evento; o resto é descartado.
 */
export const OBJECT_LABELS = ['person', 'vehicle', 'animal', 'other'] as const;
export type ObjectLabel = typeof OBJECT_LABELS[number];
export const OBJECT_LABEL_NAME: Record<ObjectLabel, string> = { person: 'Pessoa', vehicle: 'Veículo', animal: 'Animal', other: 'Outro' };
/**
 * 2026.12.20 - Como o movimento vira gravação/evento, por câmera:
 *  - ai: a IA olha o que se moveu e só fica o que a câmera aceita (pessoa, veículo, animal, outro);
 *  - simple: sem IA, todo movimento que o detector vê vira evento (o gatilho clássico de NVR).
 */
export const DETECT_MODES = ['ai', 'simple'] as const;
export type DetectMode = typeof DETECT_MODES[number];
export const DETECT_MODE_LABEL: Record<DetectMode, string> = {
    ai: 'Inteligente: a IA identifica o que se moveu',
    simple: 'Simples: todo movimento grava (sem IA)',
};
export const DETECT_MODE_HINT: Record<DetectMode, string> = {
    ai: 'Cada evento ganha o rótulo (pessoa, veículo, animal, outro) e o que a câmera não aceita é descartado. Usa CPU do servidor durante o movimento.',
    simple: 'Qualquer movimento do tamanho mínimo vira evento, sem rótulo. Sem custo de IA; ajuste pela sensibilidade.',
};
/** texto do banco ("person,other") -> lista válida, na ordem padrão; vazia/inválida = todos */
export function parseDetectLabels(v: string | null | undefined): ObjectLabel[] {
    const set = new Set((v ?? '').split(',').map(x => x.trim()));
    const out = OBJECT_LABELS.filter(l => set.has(l));
    return out.length ? out : [...OBJECT_LABELS];
}
