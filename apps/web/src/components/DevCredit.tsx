/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.10.20 - Marca do desenvolvedor: "by: [w.p] william.pilger" (mesma identidade do pa1-cha-do-guto)
 * 2026.12.11 - Copiado do afiliados (fundo escuro só)
 * 2026.12.14 - Copiado do webcast
 */

const DEV_URL = 'https://pilger.dev.br';

/** Logo quadrada "w.p" (texto, sem imagem) */
function Logo() {
    return (
        <span aria-hidden className="flex items-center justify-center w-[26px] h-[26px] rounded-[7px] bg-dev-brand text-dev-brand-ink shrink-0 font-extrabold text-[12px] tracking-[-0.04em] leading-none">
            w<span className="text-dev-brand-dot">.</span>p
        </span>
    );
}

/** Assinatura discreta (fica opaca no hover). */
export default function DevCredit({ className = '' }: { className?: string }) {
    return (
        <a href={DEV_URL} target="_blank" rel="noopener noreferrer" title="Desenvolvido por william.pilger"
            className={`inline-flex items-center gap-1.5 text-[11px] opacity-60 hover:opacity-100 focus-visible:opacity-100 transition-opacity text-ink-muted ${className}`}>
            <span>by:</span>
            <Logo />
            <span className="font-bold tracking-tight text-ink">william<span className="text-dev-brand-dot">.</span>pilger</span>
        </a>
    );
}
