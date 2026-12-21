/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Zonas, avisos (push), alarme por horário e recursos extras da câmera (luz, sirene, falar)
 *
 * Zonas: polígonos na imagem (coordenadas 0..1). Servem para três coisas, por câmera:
 *  - detectar só dentro delas (opcional: o que mexe fora é ignorado já no detector, ex.: a árvore, o plástico);
 *  - avisos: só o que aparece dentro das zonas escolhidas (vazio = imagem inteira);
 *  - alarme: idem, nos horários armados.
 * "Dentro" = o ponto de apoio do objeto (meio da base da caixa: os pés de uma pessoa, as rodas de um carro).
 * Alarme: horários por dia da semana (podem virar a noite: 22:00-06:00), no fuso do servidor (TZ).
 */
import { z } from 'zod';
import { OBJECT_LABELS, type ObjectLabel } from './enums';

// ─── Zonas ──────────────────────────────────────────────────────────────────

const unit = z.number().min(0).max(1);
export const zodSchema_zone = z.object({
    /** identificador estável (as regras guardam o id) */
    id: z.string().min(1).max(40),
    name: z.string().trim().min(1, 'Dê um nome para a zona').max(40),
    points: z.array(z.tuple([unit, unit])).min(3, 'A zona precisa de pelo menos 3 pontos').max(32),
});
export type Zone = z.infer<typeof zodSchema_zone>;
export const zodSchema_zones = z.array(zodSchema_zone).max(8).default([]);

/** ponto dentro do polígono (raio cruzando as bordas) */
export function pointInPolygon(x: number, y: number, pts: [number, number][]): boolean {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

/** ponto de apoio de uma caixa [x, y, w, h]: o meio da base */
export const boxFoot = (b: [number, number, number, number]): [number, number] => [b[0] + b[2] / 2, Math.min(1, b[1] + b[3] * 0.95)];

/**
 * A caixa está nas zonas `ids` (vazio = imagem inteira)? O ponto de apoio dentro, ou (caixa grande, sem pé claro: o
 * detector de movimento) o centro dentro.
 */
export function boxInZones(box: [number, number, number, number] | null, zones: Zone[], ids: string[]): boolean {
    if (!ids.length) return true;
    if (!box) return false;
    const chosen = zones.filter(z => ids.includes(z.id));
    if (!chosen.length) return true; // zona apagada: não bloqueia o aviso
    const [fx, fy] = boxFoot(box);
    const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2;
    return chosen.some(z => pointInPolygon(fx, fy, z.points) || pointInPolygon(cx, cy, z.points));
}

/** máscara da grade do detector (gw x gh blocos): 1 = o centro do bloco está em alguma zona */
export function zonesMask(zones: Zone[], gw: number, gh: number): Uint8Array {
    const m = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
            const px = (x + 0.5) / gw, py = (y + 0.5) / gh;
            if (zones.some(z => pointInPolygon(px, py, z.points))) m[y * gw + x] = 1;
        }
    }
    return m;
}

// ─── Avisos ─────────────────────────────────────────────────────────────────

/** o que gera aviso: rótulos da IA, ou "other" (movimento sem nada identificado / câmera sem IA) */
export const ALERT_TARGETS = OBJECT_LABELS;
export const zodSchema_alerts = z.object({
    enabled: z.boolean().default(false),
    targets: z.array(z.enum(ALERT_TARGETS)).min(1, 'Escolha o que avisa').default(['person', 'vehicle']),
    /** ids das zonas (vazio = imagem inteira) */
    zones: z.array(z.string()).default([]),
    /** no máximo um aviso desta câmera a cada tantos segundos */
    cooldownSeconds: z.number().int().min(0).max(3600).default(60),
});
export type AlertRules = z.infer<typeof zodSchema_alerts>;
export const ALERTS_DEFAULTS: AlertRules = zodSchema_alerts.parse({});

// ─── Alarme ─────────────────────────────────────────────────────────────────

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário HH:MM');
export const zodSchema_alarmSchedule = z.object({
    /** 0 = domingo ... 6 = sábado (o dia em que o horário COMEÇA) */
    days: z.array(z.number().int().min(0).max(6)).min(1, 'Escolha os dias').max(7),
    start: hhmm,
    /** igual ou antes do início = termina no dia seguinte */
    end: hhmm,
});
export type AlarmSchedule = z.infer<typeof zodSchema_alarmSchedule>;

export const zodSchema_alarm = z.object({
    enabled: z.boolean().default(false),
    schedules: z.array(zodSchema_alarmSchedule).max(14).default([{ days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '06:00' }]),
    targets: z.array(z.enum(ALERT_TARGETS)).min(1, 'Escolha o que dispara').default(['person', 'vehicle']),
    zones: z.array(z.string()).default([]),
    /** também toca a sirene da própria câmera (se ela tiver e estiver configurada em "Recursos") */
    cameraSiren: z.boolean().default(false),
    /** e acende a luz branca */
    cameraLight: z.boolean().default(false),
    /** por quantos segundos a sirene/luz da câmera ficam ligadas */
    cameraSeconds: z.number().int().min(5).max(300).default(30),
});
export type AlarmRules = z.infer<typeof zodSchema_alarm>;
export const ALARM_DEFAULTS: AlarmRules = zodSchema_alarm.parse({});

/** modo geral do alarme: pelos horários de cada câmera, ou forçado (armado / desarmado) até mudar */
export const ALARM_MODES = ['auto', 'armed', 'disarmed'] as const;
export type AlarmMode = (typeof ALARM_MODES)[number];
export const ALARM_MODE_LABEL: Record<AlarmMode, string> = { auto: 'Pelos horários', armed: 'Armado agora', disarmed: 'Desarmado' };

const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** algum horário cobre este instante (hora local de `d`)? Horário que vira a noite vale até `end` do dia seguinte */
export function scheduleActive(schedules: AlarmSchedule[], d: Date): boolean {
    const day = d.getDay(), m = d.getHours() * 60 + d.getMinutes();
    const yesterday = (day + 6) % 7;
    return schedules.some(s => {
        const a = minutes(s.start), b = minutes(s.end);
        if (a < b) return s.days.includes(day) && m >= a && m < b;
        // vira a noite (ou o dia inteiro, se início = fim)
        return (s.days.includes(day) && m >= a) || (s.days.includes(yesterday) && m < b);
    });
}

/** a câmera está armada agora? */
export function alarmArmed(rules: AlarmRules | null, mode: AlarmMode, d: Date): boolean {
    if (!rules?.enabled || mode === 'disarmed') return false;
    if (mode === 'armed') return true;
    return scheduleActive(rules.schedules, d);
}

// ─── Recursos extras da câmera (luz, sirene, falar) ─────────────────────────

/** como acionar algo na câmera pelo ONVIF: comando auxiliar do PTZ, ou relé (saída) */
export const zodSchema_cameraAction = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('aux'), on: z.string().min(1).max(100), off: z.string().max(100).nullable().default(null) }),
    z.object({ kind: z.literal('relay'), token: z.string().min(1).max(100) }),
]);
export type CameraAction = z.infer<typeof zodSchema_cameraAction>;

export const zodSchema_extras = z.object({
    /** porta do ONVIF (a mesma do PTZ, se houver) */
    port: z.number().int().min(1).max(65535).default(80),
    light: zodSchema_cameraAction.nullable().default(null),
    siren: zodSchema_cameraAction.nullable().default(null),
    /** falar pela câmera (áudio de volta pelo go2rtc) */
    talk: z.boolean().default(false),
});
export type CameraExtras = z.infer<typeof zodSchema_extras>;
export const EXTRAS_DEFAULTS: CameraExtras = zodSchema_extras.parse({});

/** o que a câmera oferece pelo ONVIF (botão "Descobrir") */
export type CameraFeatures = {
    ok: boolean;
    error: string | null;
    /** comandos auxiliares do PTZ (ex.: tt:Wiper|On, tt:Light|On) */
    auxCommands: string[];
    /** relés (saídas): token e descrição */
    relays: { token: string, mode: string }[];
    /** a câmera declara saída de áudio (alto-falante) */
    audioOutput: boolean;
    testedAt: string;
};

/** chute: qual comando auxiliar é luz / sirene, pelo nome */
export function guessAux(cmds: string[], what: 'light' | 'siren'): { on: string, off: string | null } | null {
    const re = what === 'light' ? /light|lamp|white|led|flood|spot/i : /siren|alarm|buzzer|horn|audio.?alarm/i;
    const cand = cmds.filter(c => re.test(c) && !/ir.?lamp|infrared/i.test(c));
    const on = cand.find(c => /\|?on$/i.test(c)) ?? cand[0];
    if (!on) return null;
    const off = cand.find(c => c !== on && /\|?off$/i.test(c)) ?? null;
    return { on, off };
}

/** parse dos JSON guardados na câmera (inválido = padrão / desligado) */
function parseJson<T>(json: string | null | undefined, schema: z.ZodType<T>): T | null {
    if (!json) return null;
    try {
        const r = schema.safeParse(JSON.parse(json));
        return r.success ? r.data : null;
    } catch { return null; }
}
export const parseZones = (j: string | null | undefined): Zone[] => parseJson(j, zodSchema_zones) ?? [];
export const parseAlerts = (j: string | null | undefined): AlertRules | null => parseJson(j, zodSchema_alerts);
export const parseAlarm = (j: string | null | undefined): AlarmRules | null => parseJson(j, zodSchema_alarm);
export const parseExtras = (j: string | null | undefined): CameraExtras | null => parseJson(j, zodSchema_extras);

// ─── Push ───────────────────────────────────────────────────────────────────

export const zodSchema_pushSubscribe = z.object({
    subscription: z.object({
        endpoint: z.string().url().max(2000),
        keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
    }),
    alerts: z.boolean().default(true),
    alarms: z.boolean().default(true),
    /** null = todas as que o usuário vê */
    cameraIds: z.array(z.number().int().positive()).nullable().default(null),
});
export type PushSubscribeData = z.input<typeof zodSchema_pushSubscribe>;
export const zodSchema_pushUnsubscribe = z.object({ endpoint: z.string().max(2000).optional(), id: z.number().int().positive().optional() })
    .refine(d => d.endpoint || d.id, { message: 'Informe o aparelho' });
export const zodSchema_pushTest = z.object({ endpoint: z.string().max(2000).nullable().default(null), kind: z.enum(['alert', 'alarm']).default('alert') });
export const zodSchema_alarmMode = z.object({ mode: z.enum(ALARM_MODES) });
export const zodSchema_cameraOutput = z.object({ which: z.enum(['light', 'siren']), on: z.boolean() });

/** o que o service worker recebe */
export type PushPayload = {
    kind: 'alert' | 'alarm' | 'test';
    title: string;
    body: string;
    /** mesma tag substitui a notificação anterior (uma por câmera) */
    tag: string;
    /** caminho dentro do sistema para abrir ao tocar (ex.: /camera/3?t=...) */
    url: string;
    cameraId?: number;
    eventId?: number;
    at: string;
};

export type PushDeviceInfo = { id: number, deviceName: string, alerts: boolean, alarms: boolean, cameraIds: number[] | null, createdAt: string, current: boolean };

export const OBJECT_ALERT_TEXT: Record<ObjectLabel, string> = { person: 'Pessoa', vehicle: 'Veículo', animal: 'Animal', other: 'Movimento' };
