/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Cliente da API (front) - base: webcast
 *
 * ⚠️ DIRETRIZ: TODO fetch do front é feito AQUI. Componentes chamam API.<domínio>.<ação>(...).
 * `basicFetch` NUNCA lança exceção: retorna { conex, reqStat, success, data, msg }.
 * Vídeo (ao vivo e gravado) e fotos não passam por aqui: são URLs usadas direto no <video>/<img> (ver `urls`).
 * 2026.12.21 - PTZ (joystick, posição padrão/limites, testar)
 * 2026.12.21 - Avisos por push, modo do alarme, luz/sirene, descobrir recursos da câmera
 * 2026.12.21 - Excluir gravações (recordings.remove)
 * 2026.12.22 - Tags (tags.*), filtro por tag e ações em massa nos eventos (events.bulk)
 */
import { toast } from 'react-toastify';
import { withBase } from '@/lib/basePath';
import {
    cleanMsg, type AppState, type BackupFileInfo, type CameraDetail, type CameraInfo, type CameraSaveData, type CameraTestResult, type DeviceSessionInfo,
    type DiscoveredDevice, type EventInfo, type ExportInfo, type ManualResult, type MotionLogEntry, type OutageInfo, type AlarmMode, type CameraFeatures, type PushDeviceInfo, type PushSubscribeData, type PtzCaps, type PtzCommandInput, type PtzSetup, type PtzStateInfo, type RecordingDays, type SegmentInfo, type Settings, type SettingsInfo,
    type SystemInfo, type UserInfo, type UserSaveData,
    type RecordingsDeleteData, type RecordingsDeleteResult,
    type EventsBulkData, type EventsBulkResult, type TagInfo, type TagSaveData,
} from '@nvr/shared';

export type resultType<T> = { conex: boolean, reqStat: number, success: boolean, data: T, msg: string };

type FetchOptions = {
    /** exibe toast de erro (padrão: true) */
    alertError?: boolean;
    /** exibe toast de sucesso com a msg da API (padrão: false) */
    alertSuccess?: boolean;
    retryAttempts?: number;
    retryDelay_ms?: number;
    signal?: AbortSignal;
};

/**
 * Servidor fora do ar atrás de um proxy/túnel: quem responde é o intermediário, com uma página de erro própria.
 * Toda resposta do nosso servidor leva o header `X-NVR-App` (next.config.ts); sem ele, veio de outro lugar.
 */
export function serverDown(res: Response) {
    return !res.headers.has('X-NVR-App');
}

async function basicFetch<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', endpoint: string, body?: unknown, options: FetchOptions = {}): Promise<resultType<T>> {
    const { alertError = true, alertSuccess = false, retryAttempts = method === 'GET' ? 1 : 0, retryDelay_ms = 600 } = options;

    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(withBase(`/api/${endpoint}`), {
                method,
                credentials: 'same-origin',
                headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: options.signal,
                cache: 'no-store',
            });
            if (serverDown(res)) throw new Error('server down');
            const ct = res.headers.get('content-type') ?? '';
            const data = ct.includes('application/json') ? await res.json() : await res.text();
            const msg = typeof data === 'object' && data && 'msg' in data ? String((data as { msg: string }).msg) : '';

            if (!res.ok && alertError) {
                const issues = typeof data === 'object' && data && 'issues' in data ? (data as { issues: { path: string, message: string }[] }).issues : null;
                toast.error(issues?.length ? issues.map(i => i.message).join('; ') : cleanMsg(msg) || `Erro ${res.status}`);
            }
            if (res.ok && alertSuccess && msg) toast.success(cleanMsg(msg));
            return { conex: true, reqStat: res.status, success: res.ok, data: data as T, msg };
        } catch (e) {
            if ((e as Error).name === 'AbortError') return { conex: true, reqStat: 0, success: false, data: undefined as T, msg: 'cancelado' };
            if (attempt < retryAttempts) { await new Promise(r => setTimeout(r, retryDelay_ms)); continue; }
            if (alertError) toast.error('Sem conexão com o servidor');
            return { conex: false, reqStat: 0, success: false, data: undefined as T, msg: 'Sem conexão' };
        }
    }
}

// ─── URLs (vídeo e fotos) ───────────────────────────────────────────────────

export const urls = {
    /** WebSocket do ao vivo (go2rtc, pelo gateway) */
    live: (stream: string) => withBase(`/live/api/ws?src=${encodeURIComponent(stream)}`),
    /** foto mais recente (na hora, ~640 px). `t` evita o cache do navegador ao atualizar */
    snapshot: (cameraId: number, sub = false, t?: number) => withBase(`/api/cameras/${cameraId}/snapshot${sub ? '?sub=1' : ''}${t ? `${sub ? '&' : '?'}t=${t}` : ''}`),
    segment: (id: number) => withBase(`/api/segments/${id}/file`),
    segmentDownload: (id: number) => withBase(`/api/segments/${id}/file?download=1`),
    eventSnapshot: (id: number) => withBase(`/api/events/${id}/snapshot`),
    backup: (name: string) => withBase(`/api/backups/${encodeURIComponent(name)}`),
    exportConfig: () => withBase('/api/backups/export'),
    /** arquivo de uma exportação pronta (MP4 ou ZIP) */
    exportFile: (id: number) => withBase(`/api/exports/${id}/file`),
};

/** aviso entre componentes: uma exportação foi pedida (a bandeja de exportações recarrega e abre) */
export const EXPORTS_CHANGED = 'nvr:exports';
export const notifyExports = () => window.dispatchEvent(new Event(EXPORTS_CHANGED));

// ─── Endpoints ──────────────────────────────────────────────────────────────

const API = {
    state: () => basicFetch<AppState>('GET', 'state', undefined, { alertError: false, retryAttempts: 2 }),
    setup: {
        create: (data: { name: string, login: string, password: string, systemName?: string, deviceName?: string }) => basicFetch('POST', 'setup', data),
        restore: (backup: unknown) => basicFetch<{ cameras: number, users: number }>('POST', 'setup/restore', backup),
    },
    auth: {
        login: (data: { login: string, password: string, deviceName?: string }) => basicFetch('POST', 'auth/login', data),
        logout: () => basicFetch('POST', 'auth/logout', undefined, { alertError: false }),
    },
    me: {
        update: (data: { name?: string, deviceName?: string }) => basicFetch('PATCH', 'me', data, { alertSuccess: true }),
        password: (currentPassword: string, newPassword: string) => basicFetch<{ outrosAparelhos: number }>('POST', 'me/password', { currentPassword, newPassword }),
        sessions: () => basicFetch<{ aparelhos: DeviceSessionInfo[] }>('GET', 'me/sessions'),
        revokeSession: (id: number) => basicFetch('DELETE', `me/sessions/${id}`, undefined, { alertSuccess: true }),
    },
    cameras: {
        list: (opts?: FetchOptions) => basicFetch<{ cameras: CameraInfo[] }>('GET', 'cameras', undefined, opts),
        get: (id: number) => basicFetch<{ camera: CameraDetail }>('GET', `cameras/${id}`),
        create: (data: CameraSaveData) => basicFetch<{ camera: CameraDetail }>('POST', 'cameras', data, { alertSuccess: true }),
        update: (id: number, data: CameraSaveData) => basicFetch<{ camera: CameraDetail }>('PUT', `cameras/${id}`, data, { alertSuccess: true }),
        remove: (id: number, purgeRecordings: boolean) => basicFetch('DELETE', `cameras/${id}`, { purgeRecordings }, { alertSuccess: true }),
        order: (ids: number[]) => basicFetch('PUT', 'cameras/order', { ids }),
        test: (sourceMain: string, sourceSub: string | null) => basicFetch<CameraTestResult>('POST', 'cameras/test', { sourceMain, sourceSub }),
        segments: (id: number, from: Date, to: Date, signal?: AbortSignal) => basicFetch<{ segments: SegmentInfo[], events: EventInfo[], outages?: OutageInfo[], motionLog?: boolean }>('GET', `cameras/${id}/segments?from=${from.toISOString()}&to=${to.toISOString()}`, undefined, { signal }),
        /** registro do movimento (diagnóstico) de um intervalo de até 2 h */
        motionLog: (id: number, from: number, to: number, signal?: AbortSignal) => basicFetch<{ entries: MotionLogEntry[] }>('GET', `cameras/${id}/motionlog?from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`, undefined, { signal, alertError: false }),
        /** gravação manual: começar / parar (parar devolve a exportação do trecho) */
        manual: (id: number, action: 'start' | 'stop') => basicFetch<ManualResult>('POST', `cameras/${id}/manual`, { action }),
    },
    push: {
        info: (endpoint: string | null) => basicFetch<{ publicKey: string, devices: PushDeviceInfo[] }>('GET', `push${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`, undefined, { alertError: false }),
        subscribe: (d: PushSubscribeData) => basicFetch<{ publicKey: string, devices: PushDeviceInfo[] }>('POST', 'push', d),
        unsubscribe: (by: { endpoint?: string, id?: number }) => basicFetch<{ publicKey: string, devices: PushDeviceInfo[] }>('DELETE', 'push', by),
        test: (endpoint: string | null, kind: 'alert' | 'alarm') => basicFetch<{ msg: string }>('POST', 'push/test', { endpoint, kind }, { alertSuccess: true }),
    },
    alarm: {
        get: () => basicFetch<{ mode: AlarmMode }>('GET', 'alarm', undefined, { alertError: false }),
        /** 🔐 admin */
        set: (mode: AlarmMode) => basicFetch<{ mode: AlarmMode }>('POST', 'alarm', { mode }),
    },
    output: (id: number, which: 'light' | 'siren', on: boolean) => basicFetch<{ on: boolean }>('POST', `cameras/${id}/output`, { which, on }),
    /** 🔐 admin: não mexe na câmera */
    features: (d: { host: string, port: number, user: string, password: string, cameraId: number | null }) => basicFetch<{ features: CameraFeatures }>('POST', 'cameras/features', d),
    ptz: {
        state: (id: number, signal?: AbortSignal) => basicFetch<{ state: PtzStateInfo }>('GET', `cameras/${id}/ptz`, undefined, { signal, alertError: false }),
        /** joystick: o erro é mostrado por quem chama (sem um aviso a cada repetição) */
        command: (id: number, cmd: PtzCommandInput) => basicFetch<{ state: PtzStateInfo }>('POST', `cameras/${id}/ptz`, cmd, { alertError: false }),
        /** 🔐 admin */
        setup: (id: number, d: PtzSetup) => basicFetch<{ msg: string, state: PtzStateInfo }>('POST', `cameras/${id}/ptz/setup`, d, { alertSuccess: true }),
        /** 🔐 admin: gira a câmera um pouco e volta */
        test: (d: { host: string, port: number, user: string, password: string, cameraId: number | null }) => basicFetch<{ caps: PtzCaps }>('POST', 'cameras/ptz-test', d),
    },
    exports: {
        list: (opts?: FetchOptions) => basicFetch<{ exports: ExportInfo[] }>('GET', 'exports', undefined, opts),
        create: (data: { cameraIds: number[], startAt: string, endAt: string }) => basicFetch<{ export: ExportInfo }>('POST', 'exports', data),
        remove: (id: number) => basicFetch('DELETE', `exports/${id}`),
    },
    recordings: {
        /** dias (a partir da meia-noite local `start`) com gravação de alguma das câmeras */
        days: (cameraIds: number[], start: Date, days: number, signal?: AbortSignal) => basicFetch<RecordingDays>('GET', `recordings/days?cameraIds=${cameraIds.join(',')}&start=${start.getTime()}&days=${days}`, undefined, { signal, alertError: false }),
        /** 🔐 admin - dryRun: só conta o que sumiria */
        remove: (data: RecordingsDeleteData) => basicFetch<{ result: RecordingsDeleteResult }>('POST', 'recordings/delete', data),
        /** protege um trecho já gravado (vira gravação manual) */
        protect: (data: { cameraId: number, startAt: string, endAt: string }) => basicFetch<{ msg: string }>('POST', 'recordings/protect', data, { alertSuccess: true }),
    },
    events: {
        /** labels: "person,vehicle" (vazio = todos); tags: "1,2" (com qualquer uma delas) */
        list: (q: { cameraId?: number, before?: string, from?: string, limit?: number, labels?: string, tags?: string }) => {
            const p = new URLSearchParams();
            for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
            return basicFetch<{ events: EventInfo[], hasMore: boolean }>('GET', `events?${p}`);
        },
        /** 🔐 admin: tira a proteção de uma gravação manual */
        removeManual: (id: number) => basicFetch('DELETE', `events/${id}`, undefined, { alertSuccess: true }),
        /** 🔐 admin: tira o evento de movimento (e a foto) da lista; o vídeo fica */
        remove: (id: number) => basicFetch('DELETE', `events/${id}`, undefined, { alertSuccess: true }),
        /** vários de uma vez (tirar a proteção e excluir: admin). `alertSuccess`: mostra o resumo */
        bulk: (data: EventsBulkData, alertSuccess = true) => basicFetch<{ result: EventsBulkResult }>('POST', 'events/bulk', data, { alertSuccess: false }).then(r => {
            if (r.success && alertSuccess) toast.success(cleanMsg(r.data.result.msg));
            return r;
        }),
    },
    tags: {
        list: (opts?: FetchOptions) => basicFetch<{ tags: TagInfo[] }>('GET', 'tags', undefined, opts),
        /** nome que já existe devolve a existente (created: false) */
        create: (data: TagSaveData) => basicFetch<{ tag: TagInfo, created: boolean }>('POST', 'tags', data),
        /** 🔐 admin */
        update: (id: number, data: TagSaveData) => basicFetch<{ tag: TagInfo }>('PUT', `tags/${id}`, data, { alertSuccess: false }),
        /** 🔐 admin: sai de todos os eventos */
        remove: (id: number) => basicFetch('DELETE', `tags/${id}`, undefined, { alertSuccess: true }),
    },
    discover: {
        scan: () => basicFetch<{ devices: DiscoveredDevice[], subnets: string[] }>('GET', 'discover', undefined, { retryAttempts: 0 }),
        onvif: (data: { host: string, port: number, user: string, password: string }) => basicFetch<{ profiles: { url: string, name: string | null }[] }>('POST', 'discover/onvif', data),
    },
    users: {
        list: () => basicFetch<{ users: UserInfo[] }>('GET', 'users'),
        create: (data: UserSaveData) => basicFetch<{ user: UserInfo }>('POST', 'users', data, { alertSuccess: true }),
        update: (id: number, data: UserSaveData) => basicFetch<{ user: UserInfo }>('PUT', `users/${id}`, data, { alertSuccess: true }),
        remove: (id: number) => basicFetch('DELETE', `users/${id}`, undefined, { alertSuccess: true }),
    },
    settings: {
        get: () => basicFetch<SettingsInfo>('GET', 'settings'),
        save: (data: Partial<Settings>) => basicFetch<SettingsInfo>('PUT', 'settings', data, { alertSuccess: true }),
    },
    system: () => basicFetch<SystemInfo>('GET', 'system'),
    backups: {
        list: () => basicFetch<{ backups: BackupFileInfo[] }>('GET', 'backups'),
        create: () => basicFetch<{ name: string }>('POST', 'backups', undefined, { alertSuccess: true }),
        remove: (name: string) => basicFetch('DELETE', `backups/${encodeURIComponent(name)}`, undefined, { alertSuccess: true }),
        restore: (backup: unknown) => basicFetch('POST', 'backups/restore', backup, { alertSuccess: true }),
    },
};

export default API;
