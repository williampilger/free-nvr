/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ (câmera que gira): configuração, posição e as contas que a web e o recorder fazem igual
 *
 * Coordenadas: pan (horizontal) e tilt (vertical) no espaço genérico do ONVIF, -1..1 (pan + = direita, tilt + = cima),
 * zoom 0..1. A posição vem da câmera quando ela informa (GetStatus) ou é ESTIMADA pelo tempo de movimento:
 * `travelSeconds` é quanto ela leva, na velocidade máxima, para atravessar a faixa toda (2 unidades). Câmera barata
 * que não informa a posição tem a estimativa errando aos poucos; por isso a posição padrão e os limites são marcados
 * levando a câmera até lá (ficam na mesma "régua" da estimativa) e há o "recalibrar" (a posição atual vira a padrão).
 * Nada de Node aqui: roda no navegador também.
 */
import { z } from 'zod';

/** o que o seguir movimento persegue: rótulos da IA, ou "motion" (a área que mexeu, sem IA) */
export const PTZ_TRACK_TARGETS = ['person', 'vehicle', 'animal', 'motion'] as const;
export type PtzTrackTarget = (typeof PTZ_TRACK_TARGETS)[number];
export const PTZ_TRACK_TARGET_LABEL: Record<PtzTrackTarget, string> = { person: 'Pessoa', vehicle: 'Veículo', animal: 'Animal', motion: 'Qualquer movimento' };

const axis = z.number().min(-1.5).max(1.5);
export const zodSchema_ptzPosition = z.object({ pan: axis, tilt: axis, zoom: z.number().min(0).max(1).default(0) });
export type PtzPosition = z.infer<typeof zodSchema_ptzPosition>;

/** null = sem limite naquele lado */
export const zodSchema_ptzLimits = z.object({
    panMin: axis.nullable().default(null), panMax: axis.nullable().default(null),
    tiltMin: axis.nullable().default(null), tiltMax: axis.nullable().default(null),
});
export type PtzLimits = z.infer<typeof zodSchema_ptzLimits>;
export const PTZ_LIMIT_SIDES = ['panMin', 'panMax', 'tiltMin', 'tiltMax'] as const;
export type PtzLimitSide = (typeof PTZ_LIMIT_SIDES)[number];
export const PTZ_LIMIT_LABEL: Record<PtzLimitSide, string> = { panMin: 'esquerda', panMax: 'direita', tiltMin: 'baixo', tiltMax: 'cima' };

export const zodSchema_ptzTrack = z.object({
    enabled: z.boolean().default(false),
    targets: z.array(z.enum(PTZ_TRACK_TARGETS)).min(1, 'Escolha o que seguir').default(['person', 'vehicle']),
    /** fração da imagem, no meio, em que o alvo já é considerado centralizado */
    deadZone: z.number().min(0.05).max(0.6).default(0.25),
});
export type PtzTrack = z.infer<typeof zodSchema_ptzTrack>;

export const zodSchema_ptzConfig = z.object({
    enabled: z.boolean().default(false),
    /** porta do ONVIF (Yoosee: 5000; a maioria: 80) */
    port: z.number().int().min(1).max(65535).default(80),
    /** 0,1..1: velocidade do joystick no máximo e do seguir movimento */
    speed: z.number().min(0.1).max(1).default(0.5),
    invertPan: z.boolean().default(false),
    invertTilt: z.boolean().default(false),
    /** eixo travado: nunca se move nele (nem pelo joystick, nem seguindo) */
    lockPan: z.boolean().default(false),
    lockTilt: z.boolean().default(false),
    /** quem não é administrador também pode mover */
    viewersCanMove: z.boolean().default(false),
    /** volta para a posição padrão depois de tantos segundos sem mexer (0 = não volta) */
    returnAfterSeconds: z.number().int().min(0).max(3600).default(0),
    home: zodSchema_ptzPosition.nullable().default(null),
    limits: zodSchema_ptzLimits.nullable().default(null),
    /** estimativa da posição (câmera que não informa): segundos para atravessar a faixa toda na velocidade máxima */
    travelSeconds: z.number().min(2).max(300).default(20),
    track: zodSchema_ptzTrack.default({ enabled: false, targets: ['person', 'vehicle'], deadZone: 0.25 }),
});
export type PtzConfig = z.infer<typeof zodSchema_ptzConfig>;
export const PTZ_DEFAULTS: PtzConfig = zodSchema_ptzConfig.parse({});

/** lê o JSON guardado na câmera (inválido/ausente = desligado) */
export function parsePtzConfig(json: string | null | undefined): PtzConfig | null {
    if (!json) return null;
    try {
        const r = zodSchema_ptzConfig.safeParse(JSON.parse(json));
        return r.success ? r.data : null;
    } catch { return null; }
}

/** porta ONVIF provável pelo modelo cadastrado */
export function defaultOnvifPort(preset: string | null | undefined, connectionPort?: number | null): number {
    if (preset === 'yoosee') return 5000;
    if (preset === 'onvif' && connectionPort) return connectionPort;
    return 80;
}

/** o que a câmera sabe fazer pelo ONVIF (descoberto pelo "Testar PTZ") */
export type PtzCaps = {
    ok: boolean;
    error: string | null;
    /** tem PTZ no ONVIF (perfil com configuração de PTZ) */
    ptz: boolean;
    continuous: boolean;
    absolute: boolean;
    zoom: boolean;
    /** informa a posição de verdade (mudou depois de um movimento de teste) */
    position: boolean;
    /** posição inicial (Home) da própria câmera */
    home: boolean;
    presets: number;
    testedAt: string;
};

/** situação do PTZ para a tela */
export type PtzStateInfo = {
    position: PtzPosition | null;
    /** device: a câmera informou | estimate: pelo tempo de movimento */
    source: 'device' | 'estimate';
    moving: boolean;
    /** alguém está no joystick até (ISO): o seguir movimento e a volta automática esperam */
    manualUntil: string | null;
    caps: PtzCaps | null;
};

/** resumo que vai junto da câmera (CameraInfo) */
export type PtzInfo = { canMove: boolean, zoom: boolean, tracking: boolean, hasHome: boolean, hasLimits: boolean };

export const zodSchema_ptzCommand = z.discriminatedUnion('action', [
    /** velocidade -1..1 por eixo (o servidor aplica velocidade máxima, travas, inversão e limites) */
    z.object({ action: z.literal('move'), pan: z.number().min(-1).max(1), tilt: z.number().min(-1).max(1), zoom: z.number().min(-1).max(1).default(0) }),
    z.object({ action: z.literal('stop') }),
    z.object({ action: z.literal('home') }),
]);
export type PtzCommand = z.infer<typeof zodSchema_ptzCommand>;
export type PtzCommandInput = z.input<typeof zodSchema_ptzCommand>;

/** 🔐 admin: marcar posição padrão / limites aqui, recalibrar, ligar/desligar o seguir */
export const zodSchema_ptzSetup = z.discriminatedUnion('action', [
    z.object({ action: z.literal('setHome') }),
    z.object({ action: z.literal('recalibrate') }),
    z.object({ action: z.literal('markLimit'), side: z.enum(PTZ_LIMIT_SIDES) }),
    z.object({ action: z.literal('clearLimits') }),
    z.object({ action: z.literal('track'), enabled: z.boolean() }),
]);
export type PtzSetup = z.infer<typeof zodSchema_ptzSetup>;

/** "Testar PTZ" do formulário (dados ainda não salvos) */
export const zodSchema_ptzTest = z.object({
    host: z.string().trim().min(1, 'Informe o endereço da câmera').max(255),
    port: z.number().int().min(1).max(65535),
    user: z.string().max(200).default('admin'),
    password: z.string().max(200).default(''),
    /** câmera já cadastrada: senha vazia usa a salva */
    cameraId: z.number().int().positive().nullable().default(null),
});

// ─── Contas ─────────────────────────────────────────────────────────────────

export type PtzVelocity = { pan: number, tilt: number, zoom: number };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const EPS = 0.002;

/**
 * Velocidade que vai para a câmera, a partir da pedida (-1..1): velocidade máxima, travas, inversão e limites.
 * `pos` null = posição desconhecida (limites não se aplicam). Também diz em quantos ms o movimento chega num limite
 * (para parar lá mesmo que o comando de parar não chegue).
 * `screen`: na régua da tela (para a estimativa da posição); `device`: o que vai para a câmera (com a inversão).
 */
export function ptzVelocity(cfg: PtzConfig, pos: PtzPosition | null, want: PtzVelocity): { screen: PtzVelocity, device: PtzVelocity, msToLimit: number | null } {
    let pan = cfg.lockPan ? 0 : clamp(want.pan, -1, 1) * cfg.speed;
    let tilt = cfg.lockTilt ? 0 : clamp(want.tilt, -1, 1) * cfg.speed;
    const zoom = clamp(want.zoom, -1, 1) * cfg.speed;
    let msToLimit: number | null = null;
    const lim = cfg.limits;
    if (lim && pos) {
        const rate = 2 / (cfg.travelSeconds * 1000); // unidades por ms na velocidade 1
        const check = (p: number, v: number, min: number | null, max: number | null) => {
            if (v > 0 && max !== null) {
                if (p >= max - EPS) return 0;
                const ms = (max - p) / (v * rate);
                msToLimit = msToLimit === null ? ms : Math.min(msToLimit, ms);
            }
            if (v < 0 && min !== null) {
                if (p <= min + EPS) return 0;
                const ms = (min - p) / (v * rate);
                msToLimit = msToLimit === null ? ms : Math.min(msToLimit, ms);
            }
            return v;
        };
        // os limites estão na régua da tela (antes da inversão): confere antes de inverter
        pan = check(pos.pan, pan, lim.panMin, lim.panMax);
        tilt = check(pos.tilt, tilt, lim.tiltMin, lim.tiltMax);
    }
    return { screen: { pan, tilt, zoom }, device: { pan: cfg.invertPan ? -pan : pan, tilt: cfg.invertTilt ? -tilt : tilt, zoom }, msToLimit };
}

/**
 * Posição estimada depois de `ms` andando a `v` (velocidade na régua da tela, antes da inversão).
 * Sem limites: não sabe onde ficam os batentes da câmera.
 */
export function ptzIntegrate(pos: PtzPosition, v: PtzVelocity, ms: number, travelSeconds: number): PtzPosition {
    const k = (2 / (travelSeconds * 1000)) * Math.max(0, ms);
    return { pan: clamp(pos.pan + v.pan * k, -1.5, 1.5), tilt: clamp(pos.tilt + v.tilt * k, -1.5, 1.5), zoom: clamp(pos.zoom + v.zoom * k, 0, 1) };
}

/** ponto dentro dos limites (para ir à posição padrão sem atravessar um limite) */
export function ptzClampToLimits(p: PtzPosition, lim: PtzLimits | null): PtzPosition {
    if (!lim) return p;
    const c = (v: number, a: number | null, b: number | null) => clamp(v, a ?? -Infinity, b ?? Infinity);
    return { pan: c(p.pan, lim.panMin, lim.panMax), tilt: c(p.tilt, lim.tiltMin, lim.tiltMax), zoom: p.zoom };
}

/**
 * Seguir movimento: para onde virar para centralizar a caixa [x, y, w, h] (0..1, como a da IA), ou null se ela já
 * está no meio (dentro da zona morta). Devolve a velocidade pedida (-1..1, antes de travas/limites) e por quanto
 * tempo andar: um "passo", depois a câmera para e olha de novo (com ela girando, a detecção não enxerga).
 */
export function ptzTrackStep(box: [number, number, number, number], cfg: PtzConfig): { want: PtzVelocity, ms: number } | null {
    const dx = box[0] + box[2] / 2 - 0.5;
    const dy = box[1] + box[3] / 2 - 0.5;
    const half = cfg.track.deadZone / 2;
    const px = cfg.lockPan || Math.abs(dx) <= half ? 0 : dx;
    const py = cfg.lockTilt || Math.abs(dy) <= half ? 0 : dy;
    if (!px && !py) return null;
    const off = Math.max(Math.abs(px), Math.abs(py)); // 0..0,5
    // y da imagem cresce para baixo; tilt + é para cima
    const want = { pan: px ? Math.sign(px) : 0, tilt: py ? -Math.sign(py) : 0, zoom: 0 };
    // passo proporcional ao quanto falta, em ms: uma fração do tempo de atravessar meia imagem
    const ms = clamp(150 + off * 1400, 150, 900);
    return { want, ms };
}

/** passos (velocidade + duração) para ir de `from` a `to` pela estimativa, eixo por eixo, na velocidade dada */
export function ptzPathByTime(from: PtzPosition, to: PtzPosition, cfg: PtzConfig): { want: PtzVelocity, ms: number }[] {
    const out: { want: PtzVelocity, ms: number }[] = [];
    const rate = (2 / (cfg.travelSeconds * 1000)) * cfg.speed;
    const dp = cfg.lockPan ? 0 : to.pan - from.pan;
    const dt = cfg.lockTilt ? 0 : to.tilt - from.tilt;
    if (Math.abs(dp) > EPS) out.push({ want: { pan: Math.sign(dp), tilt: 0, zoom: 0 }, ms: Math.abs(dp) / rate });
    if (Math.abs(dt) > EPS) out.push({ want: { pan: 0, tilt: Math.sign(dt), zoom: 0 }, ms: Math.abs(dt) / rate });
    return out;
}
