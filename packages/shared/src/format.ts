/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Formatação (tamanhos, durações, datas) e limpeza das mensagens da API
 */

/** "261214101010 - Mensagem" -> "Mensagem" (o código fica só no log/console) */
export const cleanMsg = (msg: string) => msg.replace(/^\d{12}(:[0-9a-f]+)?\s*-\s*/, '');

export function formatBytes(n: number | null | undefined): string {
    if (n === null || n === undefined || !Number.isFinite(n)) return '-';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${u[i]}`;
}

export function formatDuration(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    if (h) return `${h}h${String(m).padStart(2, '0')}`;
    if (m) return `${m}min${ss ? ` ${ss}s` : ''}`;
    return `${ss}s`;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** "14:05:09" no fuso do navegador */
export const formatTime = (d: Date | string | number, seconds = true) => {
    const x = new Date(d);
    return `${pad2(x.getHours())}:${pad2(x.getMinutes())}${seconds ? `:${pad2(x.getSeconds())}` : ''}`;
};

/** "14/12/2026" */
export const formatDate = (d: Date | string | number) => new Date(d).toLocaleDateString('pt-BR');

export const formatDateTime = (d: Date | string | number) => `${formatDate(d)} ${formatTime(d)}`;

/** "2026-12-14" (data local, para <input type="date"> e URLs) */
export const toDateKey = (d: Date | string | number) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
};

/** "há 5 min" */
export function timeAgo(d: Date | string | number | null | undefined): string {
    if (!d) return 'nunca';
    const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
    if (s < 60) return 'agora';
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    return `há ${Math.floor(s / 86400)} dias`;
}
