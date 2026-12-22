/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - O que um movimento foi (pessoa, veículo, animal, outro) e se ele vira evento
 *
 * Um Judge por movimento. Junta o que a IA viu ao longo dele e, no fim, decide:
 *  - viu algo que a câmera aceita: evento, com o rótulo mais importante (pessoa > veículo > animal);
 *  - não viu nada e a câmera aceita "outro": evento "outro";
 *  - viu só o que a câmera não aceita, ou nada e "outro" não é aceito: descartado;
 *  - a IA não chegou a analisar (indisponível, desligada): evento sem rótulo. Na dúvida, grava.
 * Só conta o que está NA área que mexeu (o carro estacionado ao lado da folha que balançou não é "veículo"), e não
 * conta objeto parado há muito tempo no mesmo lugar (Stationary).
 * 2026.12.20 - "Outro" exige que o objeto tenha durado (OTHER_MIN_MS e OTHER_MIN_FRAMES): piscada de imagem, gota,
 *   inseto passando na lente, quadro estragado — coisas de menos de 1 s que a IA não reconhece — não viram evento.
 *   O que a IA identificou fica sempre, por mais curto que seja (carro rápido).
 * 2026.12.21 - Stationary: o cone da Yoosee (caixa de ~22x50 px) virava "pessoa" de novo de tempos em tempos. Em caixa
 *   pequena, 2-3 px de diferença já derrubam o IoU abaixo de 0,75: nascia um item novo, que passava a "ganhar" as vistas
 *   seguintes e recomeçava a contagem. Agora casa com o item MAIS parecido (IoU > 0,5), e a caixa guardada anda devagar
 *   (média) em vez de virar a última vista.
 * 2026.12.21 - O palete da Yoosee virava "veículo" à noite:
 *  - a área que mexeu agora é a lista de manchas (cada objeto), não a caixa que junta todas: com manchas soltas pela
 *    imagem, essa caixa cobria quase tudo e qualquer coisa parada "estava no movimento";
 *  - Stationary aprende com TUDO o que a IA vê (antes, só com o que caía na área do movimento: o palete fora dela nunca
 *    era lembrado) e é guardado no banco (`toJSON`/`fromJSON`): sobrevive a reinício e deploy.
 */
import { OBJECT_LABELS, type ObjectLabel } from '@nvr/shared';
import { coverage, iou, type Box, type DetectLabel, type Detection } from './ai';

/** do mais para o menos importante */
const PRIORITY: DetectLabel[] = ['person', 'vehicle', 'animal'];

/** box: a do melhor rótulo (maior confiança). O evento guarda a caixa da foto, não esta */
export type Verdict = { keep: boolean, label: ObjectLabel | null, labels: Partial<Record<DetectLabel, number>>, box: Box | null, short?: boolean };

/** quanto o objeto precisa durar para um movimento sem nada identificado virar "outro" */
export const OTHER_MIN_MS = 1000;
export const OTHER_MIN_FRAMES = 3;
export type Persistence = { objectFrames: number, objectMs: number };

/** área que mexeu, com folga (a caixa do movimento é por blocos e pode cortar a ponta do objeto) */
function grow(b: Box, m = 0.04): Box {
    const x = Math.max(0, b[0] - m), y = Math.max(0, b[1] - m);
    return [x, y, Math.min(1, b[0] + b[2] + m) - x, Math.min(1, b[1] + b[3] + m) - y];
}

/**
 * O objeto está numa área que mexeu (ou a área está dentro dele: objeto grande, movimento só numa parte).
 * `motion`: as manchas (lista) ou uma caixa só; nada = não dá para conferir, conta.
 */
export function inMotion(det: Box, motion: Box | Box[] | null): boolean {
    if (!motion) return true;
    const list = (motion.length === 0 || Array.isArray(motion[0]) ? motion : [motion]) as Box[];
    if (!list.length) return true;
    return list.some(b => {
        const m = grow(b);
        return coverage(det, m) >= 0.3 || coverage(m, det) >= 0.5;
    });
}

export type StationaryItem = { label: DetectLabel, box: Box, first: number, last: number, hits: number };

/**
 * Objetos parados: a mesma coisa no mesmo lugar (IoU > 0,5 com o item mais parecido) vista em 3+ análises ao longo de
 * 5+ min deixa de contar (o carro na garagem, o cone). Esquece o que não é visto há 6 h. Por câmera.
 */
export class Stationary {
    private items: StationaryItem[] = [];
    /** mudou desde o último `toJSON` (hora de guardar) */
    dirty = false;
    static MATCH = 0.5;
    /** quanto a caixa guardada anda em direção à vista nova */
    static FOLLOW = 0.2;
    static MIN_HITS = 3;
    static MIN_AGE = 5 * 60_000;
    static FORGET = 6 * 3_600_000;

    /** o item guardado mais parecido com a detecção (IoU > MATCH) */
    private match(d: Detection) {
        let it: typeof this.items[number] | null = null, best = Stationary.MATCH;
        for (const i of this.items) {
            if (i.label !== d.label) continue;
            const v = iou(i.box, d.box);
            if (v > best) { best = v; it = i; }
        }
        return it;
    }

    /** só consulta (não registra): a detecção é de um objeto parado? */
    isStill(d: Detection, now: number): boolean {
        const it = this.match(d);
        return !!it && now - it.last < Stationary.FORGET && it.hits >= Stationary.MIN_HITS && now - it.first >= Stationary.MIN_AGE;
    }

    /** registra a detecção e diz se ela é de um objeto parado */
    check(d: Detection, now: number): boolean {
        this.items = this.items.filter(i => now - i.last < Stationary.FORGET);
        this.dirty = true;
        const it = this.match(d);
        if (!it) {
            this.items.push({ label: d.label, box: d.box, first: now, last: now, hits: 1 });
            if (this.items.length > 64) this.items.shift();
            return false;
        }
        it.hits++;
        it.last = now;
        const f = Stationary.FOLLOW;
        it.box = it.box.map((v, k) => v + f * (d.box[k] - v)) as Box;
        return it.hits >= Stationary.MIN_HITS && now - it.first >= Stationary.MIN_AGE;
    }

    toJSON(): StationaryItem[] {
        this.dirty = false;
        return this.items;
    }

    static fromJSON(v: unknown, now = Date.now()): Stationary {
        const st = new Stationary();
        if (!Array.isArray(v)) return st;
        st.items = v.filter((i): i is StationaryItem => !!i && typeof i === 'object'
            && typeof i.label === 'string' && Array.isArray(i.box) && i.box.length === 4 && i.box.every((n: unknown) => typeof n === 'number')
            && typeof i.first === 'number' && typeof i.last === 'number' && typeof i.hits === 'number'
            && now - i.last < Stationary.FORGET).slice(-64).map(i => ({ ...i, box: [...i.box] as Box }));
        return st;
    }
}

export class Judge {
    /** maior confiança e caixa de cada rótulo visto (já filtrado) */
    private found = new Map<DetectLabel, { score: number, box: Box }>();
    /** análises que a IA completou neste movimento */
    analyses = 0;
    private shown: DetectLabel | null = null;

    constructor(private allowed: ObjectLabel[], readonly aiOn: boolean) { }

    /** cria o evento já no começo? (sem IA, ou aceitando "outro": ele existe de qualquer jeito, só falta o rótulo) */
    get earlyEvent() { return !this.aiOn || this.allowed.includes('other'); }

    /** achou algo que a câmera aceita */
    get confirmed() { return this.best() !== null; }

    /**
     * Junta uma análise. Retorna o rótulo principal se ele mudou para melhor (primeira confirmação, ou algo mais
     * importante apareceu): é a hora de criar/atualizar o evento e a foto. A caixa devolvida é a DESTA análise (a foto
     * do evento é este quadro: a caixa tem que casar com ela).
     */
    add(dets: Detection[], motion: Box | Box[] | null, still: Stationary, now: number): { label: DetectLabel, score: number, box: Box } | null {
        this.analyses++;
        const here = new Map<DetectLabel, Detection>();
        for (const d of dets) {
            // registra antes de filtrar: o objeto parado fora do movimento também tem que ser lembrado
            if (still.check(d, now)) continue;
            if (!inMotion(d.box, motion)) continue;
            const prev = this.found.get(d.label);
            if (!prev || d.score > prev.score) this.found.set(d.label, { score: d.score, box: d.box });
            if (!here.has(d.label) || d.score > here.get(d.label)!.score) here.set(d.label, d);
        }
        const b = this.best();
        const cur = b && here.get(b.label);
        if (b && cur && b.label !== this.shown) {
            this.shown = b.label;
            return { label: cur.label, score: cur.score, box: cur.box };
        }
        return null;
    }

    /** o rótulo aceito mais importante visto até agora */
    best(): { label: DetectLabel, score: number, box: Box } | null {
        for (const l of PRIORITY) {
            const f = this.found.get(l);
            if (f && this.allowed.includes(l)) return { label: l, ...f };
        }
        return null;
    }

    /** `p`: por quanto tempo houve objeto (sem ela, conta como durou) */
    verdict(p?: Persistence): Verdict {
        const labels = Object.fromEntries([...this.found].map(([k, v]) => [k, Math.round(v.score * 100) / 100])) as Verdict['labels'];
        if (!this.aiOn || this.analyses === 0) return { keep: true, label: null, labels, box: null };
        const b = this.best();
        if (b) return { keep: true, label: b.label, labels, box: b.box };
        if (this.found.size === 0 && this.allowed.includes('other')) {
            if (p && (p.objectMs < OTHER_MIN_MS || p.objectFrames < OTHER_MIN_FRAMES)) return { keep: false, label: null, labels, box: null, short: true };
            return { keep: true, label: 'other', labels, box: null };
        }
        return { keep: false, label: null, labels, box: null };
    }
}

export const isObjectLabel = (v: string): v is ObjectLabel => (OBJECT_LABELS as readonly string[]).includes(v);
