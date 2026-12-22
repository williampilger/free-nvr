/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Tags (etiquetas) dos eventos e gravações manuais: paleta, validação e ações em massa
 */
import { z } from 'zod';

/**
 * cores do selo (fixas, iguais no claro e no escuro: o selo vai por cima da foto e da linha do tempo; texto branco).
 * As primeiras são as que não se confundem com os selos da IA (pessoa vermelha, veículo azul, animal verde).
 */
export const TAG_COLORS = ['#8b5cf6', '#d97706', '#0891b2', '#db2777', '#65a30d', '#92400e', '#2f7de1', '#2e9e5b', '#e0533d', '#6b7280'] as const;

/** cor da próxima tag criada: a menos usada da paleta */
export function nextTagColor(used: string[]): string {
    const n = (c: string) => used.filter(u => u.toLowerCase() === c).length;
    return [...TAG_COLORS].sort((a, b) => n(a) - n(b))[0];
}

export const TAG_NAME_MAX = 30;

export const zodSchema_tagSave = z.object({
    name: z.string().trim().min(1, 'Informe o nome da tag').max(TAG_NAME_MAX, `No máximo ${TAG_NAME_MAX} letras`).refine(s => !/[\r\n,]/.test(s), 'A tag não pode ter vírgula'),
    /** vazio ao criar = a menos usada da paleta */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida').optional(),
});
export type TagSaveData = z.infer<typeof zodSchema_tagSave>;

/** o que dá para fazer com vários eventos de uma vez */
export const EVENTS_BULK_ACTIONS = ['tag', 'untag', 'protect', 'unprotect', 'delete'] as const;
export type EventsBulkAction = typeof EVENTS_BULK_ACTIONS[number];

export const EVENTS_BULK_MAX = 500;

export const zodSchema_eventsBulk = z.object({
    ids: z.array(z.number().int().positive()).min(1, 'Escolha pelo menos um evento').max(EVENTS_BULK_MAX, `No máximo ${EVENTS_BULK_MAX} eventos por vez`),
    action: z.enum(EVENTS_BULK_ACTIONS),
    /** tag / untag */
    tagIds: z.array(z.number().int().positive()).max(50).default([]),
}).refine(d => !['tag', 'untag'].includes(d.action) || d.tagIds.length > 0, { message: 'Escolha a tag', path: ['tagIds'] });
export type EventsBulkData = z.input<typeof zodSchema_eventsBulk>;
export type EventsBulkParsed = z.output<typeof zodSchema_eventsBulk>;
