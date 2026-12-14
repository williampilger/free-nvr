'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.10.23 - Guia animado (em loop) de como instalar o app no iPhone (base: nf-scan). O Safari não tem prompt de
 *   instalação: a animação mostra a sequência real ••• > Compartilhar > Adicionar à Tela de Início > Adicionar.
 *
 * A partir do iOS 26 a barra do Safari virou uma "pílula" flutuante (Liquid Glass) no layout Compacto (padrão): só tem
 * voltar, o endereço e o "•••" - Compartilhar fica atrás dele, por isso um passo a mais que nas versões antigas.
 * Cada passo remonta o "dedo" e os destaques (`key`), o que reinicia as animações CSS junto com a duração do passo.
 * As cores vêm do tema (tokens --color-*), inclusive nas animações (color-mix).
 * 2026.11.26 - Copiado do financeiro
 * 2026.12.11 - Copiado do passwords. Tema escuro: a moldura do iPhone é preta (stage), o aviso final usa superfície
 * 2026.12.14 - Copiado do webcast (nome do app: Câmeras)
 */
import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui';
import { withBase } from '@/lib/basePath';

/** Tamanho fixo da "telinha" simulada (é uma ilustração: as coordenadas abaixo foram calculadas sobre estes valores) */
const TELA_W = 184;
const TELA_H = 380;

const PASSOS = [
    { duracaoMs: 2400, legenda: <>Toque no botão de mais opções (<b>•••</b>)</> },
    { duracaoMs: 2600, legenda: <>Toque em <b>“Compartilhar”</b></> },
    { duracaoMs: 3000, legenda: <>Toque em <b>“Adicionar à Tela de Início”</b></> },
    { duracaoMs: 2600, legenda: <>Toque em <b>Adicionar</b> para confirmar</> },
    { duracaoMs: 1800, legenda: 'Pronto! O app fica na tela inicial' },
] as const;

const ICONE = withBase('/icons/icon-192.png');

export function IosInstallGuideModal({ onClose }: { onClose: () => void }) {
    const [passo, setPasso] = useState(0);
    const [host, setHost] = useState('free-nvr');

    useEffect(() => { setHost(window.location.host); }, []);
    useEffect(() => {
        const timer = setTimeout(() => setPasso(atual => (atual + 1) % PASSOS.length), PASSOS[passo].duracaoMs);
        return () => clearTimeout(timer);
    }, [passo]);

    return (
        <Modal open onClose={onClose} title="Como instalar no iPhone">
            <style>{ESTILOS}</style>
            <div className="text-[13px] md:text-[12px] text-ink-muted">Acompanhe a animação, passo a passo.</div>
            <div className="relative mx-auto mt-4 select-none" style={{ width: TELA_W + 12, height: TELA_H + 12 }}>
                <FrameDoIphone passo={passo} host={host} />
            </div>
            <div className="mt-4 text-center">
                <p key={`legenda-${passo}`} className="ios-guide-legenda text-[14px] font-medium">{PASSOS[passo].legenda}</p>
                <div className="mt-3 flex items-center justify-center gap-1.5">
                    {PASSOS.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === passo ? 'w-5 bg-accent' : 'w-1.5 bg-line'}`} />)}
                </div>
            </div>
        </Modal>
    );
}

function FrameDoIphone({ passo, host }: { passo: number, host: string }) {
    return (
        <div className="absolute inset-0 rounded-[2.1rem] border-[6px] border-stage bg-stage shadow-lg ring-1 ring-line-strong" aria-hidden>
            {/* notch */}
            <div className="absolute left-1/2 top-0 z-40 h-4 w-20 -translate-x-1/2 rounded-b-xl bg-stage" />

            <div className="relative overflow-hidden rounded-[1.6rem] bg-surface-alt" style={{ width: TELA_W, height: TELA_H }}>
                {/* conteúdo fake da página (a barra do Safari flutua por cima) */}
                <div className="flex flex-col gap-2 p-3 pt-7" style={{ height: TELA_H }}>
                    <div className="h-3 w-2/3 rounded bg-line" />
                    <div className="mt-1 h-16 rounded-lg bg-gradient-to-br from-accent to-accent-strong" />
                    <div className="h-3 w-full rounded bg-line" />
                    <div className="h-3 w-5/6 rounded bg-line" />
                    <div className="h-3 w-full rounded bg-line" />
                </div>

                {/* barra "Liquid Glass" flutuante do Safari (layout Compacto, padrão desde o iOS 26) */}
                <div className="ios-guide-vidro absolute z-10 flex items-center justify-between rounded-full px-1.5" style={{ left: 12, top: 324, width: 160, height: 40 }}>
                    <span className="flex size-7 items-center justify-center text-ink-faint"><IconChevronEsquerda /></span>
                    <span className="flex-1 truncate text-center text-[10px] font-medium text-ink-muted">{host}</span>
                    <span className={`flex size-7 items-center justify-center rounded-full transition-colors ${passo === 0 ? 'bg-accent/10 text-accent-strong' : 'text-ink-muted'}`}><IconMais /></span>
                </div>

                {/* dedo tocando o botão "•••" */}
                {passo === 0 && <Dedo x={156} y={344} duracaoMs={PASSOS[0].duracaoMs} escala={0.85} />}

                <MenuDeMaisOpcoes passo={passo} />
                <FolhaDeCompartilhamento passo={passo} />
                {passo === 3 && <DialogoAdicionar duracaoMs={PASSOS[3].duracaoMs} />}
                {passo === 4 && <EstadoDeSucesso />}
            </div>
        </div>
    );
}

/** menu do "•••" (Compartilhar, Favoritos, Localizar...) */
function MenuDeMaisOpcoes({ passo }: { passo: number }) {
    const aberto = passo === 1;
    return (
        <div
            className="ios-guide-vidro absolute z-20 origin-bottom-right rounded-[20px] transition-all duration-400 ease-out"
            style={{ right: 12, top: 196, width: 140, height: 118, opacity: aberto ? 1 : 0, transform: aberto ? 'scale(1) translateY(0)' : 'scale(0.85) translateY(10px)' }}
        >
            <div className="flex flex-col py-1.5">
                <LinhaDaAcao icone={<IconCompartilhar />} texto="Compartilhar" destacada={aberto} compacta />
                <LinhaDaAcao icone={<IconEstrela />} texto="Adicionar aos Favoritos" compacta />
                <LinhaDaAcao icone={<IconLupa />} texto="Localizar na Página" compacta />
            </div>
            {aberto && <Dedo x={50} y={221} duracaoMs={PASSOS[1].duracaoMs} escala={0.75} />}
        </div>
    );
}

function FolhaDeCompartilhamento({ passo }: { passo: number }) {
    const aberta = passo === 2;
    return (
        <div
            className="ios-guide-folha absolute inset-x-0 bottom-0 z-30 rounded-t-[22px] border-t border-surface/60 bg-surface/90 backdrop-blur-xl transition-transform duration-500 ease-out"
            style={{ height: 230, transform: `translateY(${aberta ? 0 : 100}%)` }}
        >
            <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong" />
            <div className="flex items-center justify-around px-3 pt-3">
                <MiniAppIcon cor="bg-ok" letra="M" />
                <MiniAppIcon cor="bg-live" letra="C" />
                <MiniAppIcon cor="bg-ink-faint" letra="+" />
            </div>
            <div className="mt-3 divide-y divide-line/60 border-t border-line/60">
                <LinhaDaAcao icone={<IconEstrela />} texto="Adicionar aos Favoritos" />
                <LinhaDaAcao icone={<IconMaisQuadrado />} texto="Adicionar à Tela de Início" destacada={aberta} />
                <LinhaDaAcao icone={<IconImpressora />} texto="Imprimir" />
            </div>
            {aberta && <Dedo x={34} y={128} duracaoMs={PASSOS[2].duracaoMs} escala={0.85} />}
        </div>
    );
}

function LinhaDaAcao({ icone, texto, destacada = false, compacta = false }: { icone: React.ReactNode, texto: string, destacada?: boolean, compacta?: boolean }) {
    return (
        <div className={`flex items-center gap-2.5 ${compacta ? 'px-3 py-1.5' : 'px-4 py-2.5'} ${destacada ? 'ios-guide-linha--destaque' : ''}`}>
            <span className="flex size-5 shrink-0 items-center justify-center text-ink-muted">{icone}</span>
            <span className="truncate text-[11px] font-medium text-ink">{texto}</span>
        </div>
    );
}

function DialogoAdicionar({ duracaoMs }: { duracaoMs: number }) {
    return (
        <div className="ios-guide-fade-in absolute inset-0 z-40 flex items-center justify-center bg-overlay">
            <div className="ios-guide-vidro rounded-[22px]" style={{ width: 160, height: 130 }}>
                <div className="flex items-center justify-between border-b border-surface/50 px-3 py-2">
                    <span className="text-[10px] text-ink-faint">Cancelar</span>
                    <span className="text-[10px] font-semibold text-ink">Adicionar à Início</span>
                    <span className="ios-guide-linha--destaque rounded px-1 text-[10px] font-semibold text-accent-strong">Adicionar</span>
                </div>
                <div className="flex flex-col items-center gap-1.5 px-3 pt-3">
                    <img src={ICONE} alt="" className="size-9 rounded-[11px] shadow-sm" />
                    <span className="text-[10px] font-medium text-ink">Câmeras</span>
                </div>
            </div>
            <Dedo x={150} y={139} duracaoMs={duracaoMs} escala={0.85} />
        </div>
    );
}

function EstadoDeSucesso() {
    return (
        <div className="ios-guide-fade-in absolute inset-0 z-40 flex flex-col items-center justify-end gap-3 bg-surface/70 pb-6 backdrop-blur-[1px]">
            <img src={ICONE} alt="" className="ios-guide-icone-pop size-11 rounded-[13px] shadow-lg" />
            <div className="ios-guide-toast flex items-center gap-1 rounded-full bg-surface-hover px-3 py-1.5 text-[10px] font-medium text-ink shadow-md">
                <IconCheck />
                Adicionado à Tela de Início
            </div>
        </div>
    );
}

function MiniAppIcon({ cor, letra }: { cor: string, letra: string }) {
    return <div className={`flex size-8 items-center justify-center rounded-[9px] text-[11px] font-bold text-ink-inverse ${cor}`}>{letra}</div>;
}

/** O "dedo": aparece perto do alvo, pulsa, dá o toque (ripple) e some - dentro da duração do passo */
function Dedo({ x, y, duracaoMs, escala = 1 }: { x: number, y: number, duracaoMs: number, escala?: number }) {
    return (
        <div className="pointer-events-none absolute z-50" style={{ left: x, top: y, transform: `translate(-50%, -50%) scale(${escala})` }}>
            <span className="ios-guide-ripple absolute -inset-3 rounded-full border-2 border-accent/70" style={{ animationDuration: `${duracaoMs}ms` }} />
            <span className="ios-guide-dedo block size-6 rounded-full border-2 border-surface bg-accent/90 shadow-md" style={{ animationDuration: `${duracaoMs}ms` }} />
        </div>
    );
}

function IconChevronEsquerda() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-4"><path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function IconMais() {
    return <svg viewBox="0 0 24 24" fill="currentColor" className="size-4"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;
}

function IconCompartilhar() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-[18px]"><path d="M12 3v12M8 6.5L12 3l4 3.5M5 11v7a2 2 0 002 2h10a2 2 0 002-2v-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function IconLupa() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-4"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.6" /><path d="M20 20l-4.5-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
}

function IconEstrela() {
    return <svg viewBox="0 0 24 24" fill="currentColor" className="size-4"><path d="M12 2.5l2.9 6.3 6.9.7-5.2 4.7 1.5 6.8L12 17.6l-6.1 3.4 1.5-6.8-5.2-4.7 6.9-.7z" /></svg>;
}

function IconMaisQuadrado() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-4"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" stroke="currentColor" strokeWidth="1.6" /><path d="M12 8v8M8 12h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
}

function IconImpressora() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-4"><path d="M6 9V4h12v5M6 18H4.5A1.5 1.5 0 013 16.5v-5A1.5 1.5 0 014.5 10h15a1.5 1.5 0 011.5 1.5v5a1.5 1.5 0 01-1.5 1.5H18M6 14h12v6H6z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>;
}

function IconCheck() {
    return <svg viewBox="0 0 24 24" fill="none" className="size-3"><path d="M4 12.5l5 5L20 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/**
 * Animações só desta ilustração (por isso aqui e não no globals.css). Cada uma dura exatamente `duracaoMs` do passo
 * atual (via `animationDuration` inline), sincronizadas mesmo com passos de duração diferente.
 */
const ESTILOS = `
.ios-guide-vidro {
  background: linear-gradient(180deg, color-mix(in srgb, var(--color-surface) 85%, transparent), color-mix(in srgb, var(--color-surface) 60%, transparent));
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid color-mix(in srgb, var(--color-surface) 70%, transparent);
  box-shadow: 0 8px 20px color-mix(in srgb, var(--color-ink) 14%, transparent), inset 0 1px 0 color-mix(in srgb, var(--color-surface) 60%, transparent);
}
.ios-guide-folha { box-shadow: 0 -8px 24px color-mix(in srgb, var(--color-ink) 14%, transparent); }
@keyframes ios-guide-dedo {
  0%   { opacity: 0; transform: scale(0.4); }
  14%  { opacity: 1; transform: scale(1); }
  64%  { opacity: 1; transform: scale(1); }
  72%  { opacity: 1; transform: scale(0.72); }
  82%  { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(1); }
}
@keyframes ios-guide-ripple {
  0%, 62%  { opacity: 0; transform: scale(0.5); }
  68%      { opacity: 0.9; transform: scale(0.5); }
  88%      { opacity: 0; transform: scale(1.9); }
  100%     { opacity: 0; transform: scale(1.9); }
}
@keyframes ios-guide-destaque {
  0%, 60%  { background-color: transparent; }
  70%, 82% { background-color: color-mix(in srgb, var(--color-accent) 12%, transparent); }
  100%     { background-color: transparent; }
}
@keyframes ios-guide-fade-in {
  from { opacity: 0; transform: scale(0.96); }
  to   { opacity: 1; transform: scale(1); }
}
@keyframes ios-guide-icone-pop {
  0%   { opacity: 0; transform: translateY(10px) scale(0.6); }
  60%  { opacity: 1; transform: translateY(-4px) scale(1.08); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes ios-guide-toast {
  0%   { opacity: 0; transform: translateY(6px); }
  25%  { opacity: 1; transform: translateY(0); }
  85%  { opacity: 1; transform: translateY(0); }
  100% { opacity: 0; transform: translateY(0); }
}
@keyframes ios-guide-legenda {
  from { opacity: 0; transform: translateY(3px); }
  to   { opacity: 1; transform: translateY(0); }
}
.ios-guide-dedo { animation-name: ios-guide-dedo; animation-timing-function: ease-in-out; animation-fill-mode: both; }
.ios-guide-ripple { animation-name: ios-guide-ripple; animation-timing-function: ease-out; animation-fill-mode: both; }
.ios-guide-linha--destaque { animation: ios-guide-destaque 2.6s ease-in-out; border-radius: 6px; }
.ios-guide-fade-in { animation: ios-guide-fade-in 0.35s ease-out both; }
.ios-guide-icone-pop { animation: ios-guide-icone-pop 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
.ios-guide-toast { animation: ios-guide-toast 1.7s ease-in-out both; }
.ios-guide-legenda { animation: ios-guide-legenda 0.3s ease-out both; }
`;
