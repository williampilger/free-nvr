'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - className (no celular ocupa uma linha própria)
 * 2026.12.21 - Modo geral do alarme no ao vivo: pelos horários / armado agora / desarmado (administrador muda;
 *   os outros só veem o selo "Alarme armado/desarmado").
 */
import { useEffect, useState } from 'react';
import { MdShield } from 'react-icons/md';
import { ALARM_MODE_LABEL, ALARM_MODES, type AlarmMode as Mode } from '@nvr/shared';
import API from '@/api';

export default function AlarmMode({ admin, armedCount, onChange, className = '' }: { admin: boolean, armedCount: number, onChange?: () => void, className?: string }) {
    const [mode, setMode] = useState<Mode | null>(null);
    useEffect(() => { void API.alarm.get().then(r => { if (r.success) setMode(r.data.mode); }); }, []);
    if (!mode) return null;
    const armed = armedCount > 0;
    return (
        <div className={`flex items-center gap-1.5 ${className}`}>
            <span className={`chip shrink-0 ${armed ? 'bg-danger-soft text-danger' : 'bg-surface-alt text-ink-muted'}`} title={armed ? `${armedCount} câmera(s) com alarme armado agora` : 'Nenhuma câmera com alarme armado agora'}>
                <MdShield /> {armed ? 'Alarme armado' : 'Alarme desarmado'}
            </span>
            {admin && (
                <select className="inp h-8 w-auto text-[13px]" value={mode} aria-label="Modo do alarme"
                    onChange={async e => { const r = await API.alarm.set(e.target.value as Mode); if (r.success) { setMode(r.data.mode); onChange?.(); } }}>
                    {ALARM_MODES.map(m => <option key={m} value={m}>{ALARM_MODE_LABEL[m]}</option>)}
                </select>
            )}
        </div>
    );
}
