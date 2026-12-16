/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - go2rtc: o recorder é o DONO da configuração dele
 *
 *  - writeConfig(): reescreve <data>/go2rtc/go2rtc.yaml a partir do banco (vale quando o go2rtc reinicia).
 *    O custom.yaml, ao lado, é do usuário (ajustes avançados) e nunca é tocado (só criado vazio).
 *  - reconcile(): aplica as mudanças com o go2rtc rodando (API), sem reiniciar: as outras câmeras não piscam.
 * ⚠️ A API do go2rtc não tem senha: ela só escuta em 127.0.0.1 (o ao vivo passa pelo gateway da web, que confere o login).
 */
import fs from 'node:fs';
import path from 'node:path';
import { go2rtcDir } from '@nvr/db';
import { redactUrl, streamName } from '@nvr/shared';
import ENV, { go2rtcApi, go2rtcRtsp } from './env';
import LogSystem from './log';

export type StreamSpec = { cameraId: number, main: string, sub: string | null };

/** nome -> fonte desejada */
export function desiredStreams(cams: StreamSpec[]): Map<string, string> {
    const m = new Map<string, string>();
    for (const c of cams) {
        m.set(streamName(c.cameraId), c.main);
        // sem secundária: a "_sub" lê a principal do próprio go2rtc (a câmera continua com uma conexão só)
        m.set(streamName(c.cameraId, true), c.sub ?? go2rtcRtsp(streamName(c.cameraId)));
    }
    return m;
}

const q = (s: string) => JSON.stringify(s); // string JSON = escalar YAML válido

/** entrada do ffmpeg do go2rtc para câmeras RTSP por UDP (#input=rtsp/udp, ver presets.ts): relógio de chegada */
export const RTSP_UDP_INPUT = '-fflags nobuffer -flags low_delay -timeout {timeout} -user_agent go2rtc/ffmpeg -use_wallclock_as_timestamps 1 -i {input}';

export function buildYaml(cams: StreamSpec[]): string {
    const lines = [
        '# ─────────────────────────────────────────────────────────────────────────────',
        '# Gerado pelo Free NVR: NÃO EDITE (é reescrito a cada mudança nas câmeras).',
        '# Ajustes próprios do go2rtc vão no custom.yaml, nesta mesma pasta.',
        '# ⚠️ Contém as senhas das câmeras.',
        '# ─────────────────────────────────────────────────────────────────────────────',
        'api:',
        `  listen: ${q(`127.0.0.1:${ENV.GO2RTC_API_PORT}`)}`,
        '  origin: "*"   # o WebSocket chega pelo gateway da web (que confere o login), com o Host do site',
        'rtsp:',
        `  listen: ${q(`127.0.0.1:${ENV.GO2RTC_RTSP_PORT}`)}`,
        'webrtc:',
        `  listen: ${q(ENV.GO2RTC_WEBRTC_PORT > 0 ? `:${ENV.GO2RTC_WEBRTC_PORT}` : '')}`,
        'log:',
        '  level: info',
        // 2026.12.16 - Câmeras RTSP por UDP (Yoosee e outras baratas) mandam o vídeo com a marca de tempo parada: o
        // ffmpeg que as lê usa o relógio de chegada. Sem isso, cada minuto gravado vira 1 quadro congelado e o
        // arquivo "dura" horas. Sobrescreve o modelo padrão do go2rtc (o mesmo, + -use_wallclock_as_timestamps).
        'ffmpeg:',
        `  ${q('rtsp/udp')}: ${q(RTSP_UDP_INPUT)}`,
    ];
    const streams = desiredStreams(cams);
    // sem câmeras, sem a seção: o go2rtc grava neste arquivo o que chega pela API (PUT /api/streams), e o editor de
    // YAML dele não sabe acrescentar itens num `streams: {}` (o "Testar conexão" falhava com o sistema vazio)
    if (streams.size) lines.push('streams:');
    for (const [name, src] of streams) lines.push(`  ${name}: ${q(src)}`);
    return `${lines.join('\n')}\n`;
}

export function writeConfig(cams: StreamSpec[]) {
    const dir = go2rtcDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'go2rtc.yaml');
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, buildYaml(cams), { mode: 0o600 });
    fs.renameSync(tmp, file);
    const custom = path.join(dir, 'custom.yaml');
    if (!fs.existsSync(custom)) fs.writeFileSync(custom, '# Ajustes avançados do go2rtc (opcional). Ver https://github.com/AlexxIT/go2rtc\n# Ex.: aceleração de hardware, HomeKit, log detalhado.\n', { mode: 0o600 });
}

// ─── API ────────────────────────────────────────────────────────────────────

type StreamsJson = Record<string, { producers?: { url?: string }[] | null } | null>;

async function api(method: string, p: string): Promise<Response> {
    return fetch(go2rtcApi(p), { method, signal: AbortSignal.timeout(8000) });
}

export async function go2rtcAlive(): Promise<boolean> {
    try {
        return (await api('GET', '/api')).ok;
    } catch {
        return false;
    }
}

/** último src aplicado por nome (evita reaplicar o que já está igual e derrubar a conexão) */
const applied = new Map<string, string>();

/** Deixa o go2rtc com exatamente as câmeras desejadas (só mexe nos nomes cam<id>/cam<id>_sub) */
export async function reconcile(cams: StreamSpec[]): Promise<boolean> {
    let current: StreamsJson;
    try {
        const res = await api('GET', '/api/streams');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        current = (await res.json()) as StreamsJson;
    } catch (e) {
        LogSystem.warn(261214110101, `go2rtc fora do ar (${(e as Error).message}): tento de novo em instantes`);
        return false;
    }
    const want = desiredStreams(cams);
    let ok = true;
    for (const [name, src] of want) {
        const exists = name in current;
        const curUrl = current[name]?.producers?.[0]?.url;
        if (exists && (applied.get(name) === src || curUrl === src)) {
            applied.set(name, src);
            continue;
        }
        try {
            if (exists) await api('DELETE', `/api/streams?src=${encodeURIComponent(name)}`);
            const r = await api('PUT', `/api/streams?name=${encodeURIComponent(name)}&src=${encodeURIComponent(src)}`);
            if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text().catch(() => '')}`);
            applied.set(name, src);
            LogSystem.info(261214110102, `go2rtc: ${name} -> ${redactUrl(src)}`);
        } catch (e) {
            ok = false;
            LogSystem.error(261214110103, `go2rtc: falha ao configurar ${name}: ${(e as Error).message}`);
        }
    }
    for (const name of Object.keys(current)) {
        if (!/^cam\d+(_sub)?$/.test(name) || want.has(name)) continue;
        try {
            await api('DELETE', `/api/streams?src=${encodeURIComponent(name)}`);
            applied.delete(name);
            LogSystem.info(261214110104, `go2rtc: ${name} removida`);
        } catch (e) {
            ok = false;
            LogSystem.error(261214110105, `go2rtc: falha ao remover ${name}: ${(e as Error).message}`);
        }
    }
    return ok;
}

/** Foto atual da câmera (JPEG), ou null */
export async function snapshot(stream: string): Promise<Buffer | null> {
    try {
        const res = await fetch(go2rtcApi(`/api/frame.jpeg?src=${encodeURIComponent(stream)}`), { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > 100 ? buf : null;
    } catch {
        return null;
    }
}
