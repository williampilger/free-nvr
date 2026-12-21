'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Joystick do PTZ sobre o ao vivo
 *
 * Arrastar dentro do círculo: quanto mais longe do meio, mais rápido (até a velocidade máxima da câmera). Soltar
 * para. Setas do teclado também (computador). Enquanto o dedo está no joystick, o comando é repetido a cada
 * REPEAT_MS: se a rede cair, o servidor para a câmera sozinho (não fica girando).
 * Administrador: posição padrão aqui, recalibrar, limite aqui (cada lado), limpar limites, seguir movimento.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { MdAdd, MdCenterFocusStrong, MdHome, MdMyLocation, MdRemove, MdTune } from 'react-icons/md';
import { toast } from 'react-toastify';
import { cleanMsg, PTZ_LIMIT_LABEL, PTZ_LIMIT_SIDES, type PtzInfo, type PtzLimitSide, type PtzStateInfo } from '@nvr/shared';
import API from '@/api';

const REPEAT_MS = 300;
/** perto do meio não mexe (o dedo nunca fica exatamente no centro) */
const DEAD = 0.18;

type Vec = { pan: number, tilt: number, zoom: number };
const ZERO: Vec = { pan: 0, tilt: 0, zoom: 0 };
const same = (a: Vec, b: Vec) => Math.abs(a.pan - b.pan) < 0.08 && Math.abs(a.tilt - b.tilt) < 0.08 && a.zoom === b.zoom;

const LIMIT_ARROW: Record<PtzLimitSide, string> = { panMin: '←', panMax: '→', tiltMax: '↑', tiltMin: '↓' };

export default function PtzPad({ cameraId, ptz, admin, onChanged }: { cameraId: number, ptz: PtzInfo, admin: boolean, onChanged?: () => void }) {
    const [state, setState] = useState<PtzStateInfo | null>(null);
    const [knob, setKnob] = useState<{ x: number, y: number } | null>(null);
    const [menu, setMenu] = useState(false);
    const pad = useRef<HTMLDivElement>(null);
    const want = useRef<Vec>(ZERO);
    const sent = useRef<Vec>(ZERO);
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);
    const lastErr = useRef(0);
    /** último comando deste aparelho (para não dizer "alguém está movendo" sobre si mesmo) */
    const lastOwn = useRef(0);

    const fail = useCallback((msg: string) => {
        if (Date.now() - lastErr.current < 5000) return;
        lastErr.current = Date.now();
        toast.error(cleanMsg(msg) || 'A câmera não respondeu ao comando');
    }, []);

    /** um comando por vez (fora de ordem, um "mover" antigo chegaria depois do "parar"); o mais novo espera a vez */
    const inflight = useRef(false);
    const queued = useRef<Vec | null>(null);
    const send = useCallback(async (v: Vec) => {
        if (inflight.current) { queued.current = v; return; }
        inflight.current = true;
        let next: Vec | null = v;
        while (next) {
            const cur: Vec = next;
            queued.current = null;
            sent.current = cur;
            lastOwn.current = Date.now();
            const still = !cur.pan && !cur.tilt && !cur.zoom;
            const r = await API.ptz.command(cameraId, still ? { action: 'stop' } : { action: 'move', ...cur });
            if (r.success) setState(r.data.state);
            else if (r.conex) fail(r.msg);
            next = queued.current;
        }
        inflight.current = false;
    }, [cameraId, fail]);

    /** começa/atualiza o movimento e mantém repetindo enquanto não for zero */
    const drive = useCallback((v: Vec) => {
        const prev = want.current;
        want.current = v;
        const still = !v.pan && !v.tilt && !v.zoom;
        if (still) {
            if (timer.current) { clearInterval(timer.current); timer.current = null; }
            if (prev.pan || prev.tilt || prev.zoom) void send(ZERO);
            return;
        }
        if (!same(v, sent.current)) void send(v);
        if (!timer.current) timer.current = setInterval(() => void send(want.current), REPEAT_MS);
    }, [send]);

    // situação (posição, seguindo, alguém no joystick)
    useEffect(() => {
        const ac = new AbortController();
        const load = async () => { const r = await API.ptz.state(cameraId, ac.signal); if (r.success) setState(r.data.state); };
        void load();
        const iv = setInterval(() => void load(), 5000);
        return () => { ac.abort(); clearInterval(iv); };
    }, [cameraId]);

    // saiu da tela com a câmera girando: para
    useEffect(() => () => {
        if (timer.current) clearInterval(timer.current);
        if (want.current.pan || want.current.tilt || want.current.zoom) void API.ptz.command(cameraId, { action: 'stop' });
    }, [cameraId]);

    // setas do teclado (computador)
    useEffect(() => {
        const keys = new Set<string>();
        const vec = (): Vec => ({
            pan: (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0),
            tilt: (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0),
            zoom: 0,
        });
        const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
        const down = (e: KeyboardEvent) => {
            if (!e.key.startsWith('Arrow') || typing(e) || e.repeat) return;
            e.preventDefault();
            keys.add(e.key);
            drive(vec());
        };
        const up = (e: KeyboardEvent) => {
            if (!keys.delete(e.key)) return;
            drive(vec());
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
    }, [drive]);

    const fromPointer = (e: RPointerEvent) => {
        const r = pad.current!.getBoundingClientRect();
        const rad = r.width / 2;
        let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad;
        const d = Math.hypot(x, y);
        if (d > 1) { x /= d; y /= d; }
        setKnob({ x, y });
        const m = Math.min(1, Math.hypot(x, y));
        if (m < DEAD) return drive(ZERO);
        // escala da zona morta até a borda: 0..1
        const k = (m - DEAD) / (1 - DEAD) / m;
        drive({ pan: x * k, tilt: -y * k, zoom: 0 });
    };
    const release = () => { setKnob(null); drive(ZERO); };

    const home = async () => {
        lastOwn.current = Date.now();
        const r = await API.ptz.command(cameraId, { action: 'home' });
        if (r.success) setState(r.data.state);
        else fail(r.msg);
    };

    const setup = async (d: Parameters<typeof API.ptz.setup>[1]) => {
        const r = await API.ptz.setup(cameraId, d);
        if (r.success) { setState(r.data.state); onChanged?.(); }
    };

    const zoomBtn = (dir: 1 | -1, Icon: typeof MdAdd, label: string) => (
        <button className="ctl" aria-label={label} title={label}
            onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drive({ pan: 0, tilt: 0, zoom: dir }); }}
            onPointerUp={() => drive(ZERO)} onPointerCancel={() => drive(ZERO)}><Icon /></button>
    );

    const pos = state?.position;
    // relógio só para o aviso (a situação recarrega a cada 5 s)
    const busyByOther = !!state?.manualUntil && Date.now() - lastOwn.current > 16_000;
    return (
        // preso embaixo: o que aparece em cima (aviso, menu) cresce para cima e não tira o joystick do lugar; acima da
        // faixa de avisos do vídeo ("Aguardando alta definição")
        <div className="pointer-events-none absolute bottom-8 right-2 flex flex-col items-end gap-1.5">
            {(ptz.tracking || busyByOther) && (
                <span className="chip pointer-events-none bg-overlay-strong text-[11px] text-ink-muted">
                    {busyByOther ? 'Alguém está movendo a câmera' : 'Seguindo movimento'}
                </span>
            )}
            {menu && admin && (
                <div className="pointer-events-auto w-60 rounded-xl bg-overlay-strong p-2 text-[13px] text-ink shadow-lg">
                    <div className="mb-1 font-semibold">Ajustes do movimento</div>
                    <button className="btn btn-xs w-full justify-start" onClick={() => void setup({ action: 'setHome' })}><MdHome /> Posição padrão aqui</button>
                    <button className="btn btn-xs mt-1 w-full justify-start" onClick={() => void setup({ action: 'recalibrate' })}
                        title="Use quando a câmera estiver de fato na posição padrão e a estimativa tiver errado"><MdCenterFocusStrong /> Recalibrar (está na padrão)</button>
                    <div className="mt-2 text-ink-muted">Limite aqui:</div>
                    <div className="mt-1 grid grid-cols-4 gap-1">
                        {PTZ_LIMIT_SIDES.map(s => (
                            <button key={s} className="btn btn-xs" title={`Não passar daqui para a ${PTZ_LIMIT_LABEL[s]}`} onClick={() => void setup({ action: 'markLimit', side: s })}>{LIMIT_ARROW[s]}</button>
                        ))}
                    </div>
                    {ptz.hasLimits && <button className="btn btn-ghost btn-xs mt-1 w-full justify-start" onClick={() => void setup({ action: 'clearLimits' })}>Limpar limites</button>}
                    <label className="mt-2 flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-accent" checked={ptz.tracking} onChange={e => void setup({ action: 'track', enabled: e.target.checked })} />
                        Seguir movimento
                    </label>
                    {pos && <div className="mt-2 text-[11px] text-ink-faint tabular-nums">posição {pos.pan.toFixed(2)} / {pos.tilt.toFixed(2)} ({state?.source === 'device' ? 'da câmera' : 'estimada'})</div>}
                </div>
            )}
            <div className="pointer-events-auto flex items-end gap-1.5">
                <div className="flex flex-col gap-1.5">
                    {ptz.zoom && zoomBtn(1, MdAdd, 'Aproximar')}
                    {ptz.zoom && zoomBtn(-1, MdRemove, 'Afastar')}
                    {(ptz.hasHome || admin) && <button className="ctl" onClick={() => void home()} title="Ir para a posição padrão" aria-label="Posição padrão"><MdHome /></button>}
                    {admin && <button className={`ctl ${menu ? 'ctl-on' : ''}`} onClick={() => setMenu(m => !m)} title="Posição padrão, limites, seguir movimento" aria-label="Ajustes do movimento"><MdTune /></button>}
                </div>
                <div ref={pad} role="application" aria-label="Joystick: arraste para girar a câmera"
                    className="relative size-24 touch-none select-none rounded-full border border-line-strong bg-overlay sm:size-32"
                    onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); fromPointer(e); }}
                    onPointerMove={e => { if (knob) fromPointer(e); }}
                    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
                    <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[10px] text-ink-faint">▲</span>
                    <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] text-ink-faint">▼</span>
                    <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-ink-faint">◀</span>
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-ink-faint">▶</span>
                    <span className="absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/80 shadow transition-[left,top] duration-75"
                        style={{ left: `${50 + (knob?.x ?? 0) * 36}%`, top: `${50 + (knob?.y ?? 0) * 36}%` }}>
                        <MdMyLocation className="absolute inset-0 m-auto text-ink-inverse" />
                    </span>
                </div>
            </div>
        </div>
    );
}
