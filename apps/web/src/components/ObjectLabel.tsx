/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - O que a IA identificou num movimento: ícone, selo e a caixa por cima da foto
 */
import type { IconType } from 'react-icons';
import { MdDirectionsCar, MdDirectionsWalk, MdPets, MdWaves } from 'react-icons/md';
import { OBJECT_LABEL_NAME, type EventInfo, type ObjectLabel } from '@nvr/shared';

export const OBJECT_ICON: Record<ObjectLabel, IconType> = { person: MdDirectionsWalk, vehicle: MdDirectionsCar, animal: MdPets, other: MdWaves };

/** cores fixas (iguais no claro e no escuro): o selo vai por cima da foto */
const COLOR: Record<ObjectLabel, string> = { person: 'bg-[#e0533d]', vehicle: 'bg-[#2f7de1]', animal: 'bg-[#2e9e5b]', other: 'bg-[#6b7280]' };
export const OBJECT_BORDER: Record<ObjectLabel, string> = { person: 'border-[#e0533d]', vehicle: 'border-[#2f7de1]', animal: 'border-[#2e9e5b]', other: 'border-[#6b7280]' };

export function LabelChip({ label, className = '' }: { label: ObjectLabel, className?: string }) {
    const Icon = OBJECT_ICON[label];
    return (
        <span className={`chip gap-1 text-[11px] font-semibold text-white ${COLOR[label]} ${className}`} title={label === 'other' ? 'Movimento em que a IA não identificou pessoa, veículo nem animal' : undefined}>
            <Icon className="text-[13px]" /> {OBJECT_LABEL_NAME[label]}
        </span>
    );
}

/** foto do evento com a caixa do que foi identificado (coordenadas normalizadas da própria foto) */
export function EventSnapshot({ ev, src }: { ev: EventInfo, src: string }) {
    const b = ev.box;
    return (
        <div className="relative aspect-video w-full overflow-hidden bg-stage">
            <img src={src} alt="" loading="lazy" className="h-full w-full object-fill" />
            {b && ev.label && (
                <div className={`pointer-events-none absolute rounded-sm border-2 ${OBJECT_BORDER[ev.label]}`}
                    style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} />
            )}
        </div>
    );
}
