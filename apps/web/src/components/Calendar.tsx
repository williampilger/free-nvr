'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Calendário do mês (tela Gravações): dias com gravação das câmeras escolhidas ficam destacados,
 * como no gravador Intelbras. Dias no futuro não são clicáveis.
 */
import { useEffect, useMemo, useState } from 'react';
import { MdChevronLeft, MdChevronRight } from 'react-icons/md';
import { toDateKey } from '@nvr/shared';
import API from '@/api';

const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const keyToDate = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

export default function Calendar({ value, onChange, cameraIds }: { value: string, onChange: (dayKey: string) => void, cameraIds: number[] }) {
    const sel = keyToDate(value);
    const [month, setMonth] = useState(() => new Date(sel.getFullYear(), sel.getMonth(), 1));
    const [marks, setMarks] = useState<boolean[]>([]);
    useEffect(() => { setMonth(new Date(sel.getFullYear(), sel.getMonth(), 1)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

    // 6 semanas a partir do domingo antes do dia 1
    const cells = useMemo(() => {
        const first = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());
        return Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
    }, [month]);
    const idsKey = cameraIds.join(',');
    useEffect(() => {
        if (!cameraIds.length) { setMarks([]); return; }
        const ac = new AbortController();
        void API.recordings.days(cameraIds, cells[0], 42, ac.signal).then(r => { if (r.success) setMarks(r.data.days); });
        return () => ac.abort();
    }, [cells, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const today = toDateKey(Date.now());
    const shift = (n: number) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1));
    const nextDisabled = new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime() > Date.now();

    return (
        <div className="select-none">
            <div className="mb-1 flex items-center justify-between">
                <button className="btn btn-ghost btn-xs" onClick={() => shift(-1)} aria-label="Mês anterior"><MdChevronLeft className="text-lg" /></button>
                <span className="text-[14px] font-semibold">{MONTHS[month.getMonth()]} {month.getFullYear()}</span>
                <button className="btn btn-ghost btn-xs" onClick={() => shift(1)} disabled={nextDisabled} aria-label="Próximo mês"><MdChevronRight className="text-lg" /></button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-[12px]">
                {WEEK.map((w, i) => <div key={i} className="py-1 text-ink-faint">{w}</div>)}
                {cells.map((d, i) => {
                    const k = toDateKey(d);
                    const out = d.getMonth() !== month.getMonth();
                    const future = k > today;
                    const on = k === value;
                    const has = marks[i];
                    return (
                        <button key={k} type="button" disabled={future} onClick={() => onChange(k)}
                            className={`relative rounded-md py-1.5 tabular-nums ${on ? 'bg-accent text-ink-inverse' : has ? 'bg-accent-soft text-ink hover:bg-surface-hover' : 'text-ink-muted hover:bg-surface-hover'} ${out && !on ? 'opacity-40' : ''} ${future ? 'cursor-default opacity-25' : ''} ${k === today && !on ? 'ring-1 ring-accent' : ''}`}>
                            {d.getDate()}
                            {has && !on && <span className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent" />}
                        </button>
                    );
                })}
            </div>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-ink-faint"><span className="inline-block size-2 rounded-sm bg-accent-soft ring-1 ring-accent" /> dia com gravação</div>
        </div>
    );
}
