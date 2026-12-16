/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - go2rtc do lado da web: testar uma fonte antes de salvar, descoberta (ONVIF / XMeye) e fotos
 * ⚠️ Quem configura as câmeras de verdade no go2rtc é o recorder. Aqui só entram fontes TEMPORÁRIAS de teste
 *    (nome __teste_<aleatório>), sempre removidas no fim.
 */
import 'server-only';
import { randomBytes } from 'node:crypto';
import { redactUrl, type StreamTestResult } from '@nvr/shared';
import { go2rtcApi } from '@/lib/environmentConstants';
import LogSystem from '@/lib/LogSystem';

async function g2r(method: string, p: string, timeoutMs = 10_000) {
    return fetch(go2rtcApi(p), { method, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
}

export async function go2rtcVersion(): Promise<string | null> {
    try {
        const r = await g2r('GET', '/api', 3000);
        if (!r.ok) return null;
        const j = (await r.json()) as { version?: string };
        return j.version ?? 'desconhecida';
    } catch {
        return null;
    }
}

/** procura nomes de codec em qualquer lugar do JSON do go2rtc (o formato muda entre versões) */
function findCodecs(j: unknown): string[] {
    const out = new Set<string>();
    const walk = (v: unknown) => {
        if (typeof v === 'string') {
            const m = /^(video|audio), (?:recvonly|sendonly|sendrecv), (.+)$/.exec(v);
            if (m) for (const c of m[2].split(', ')) out.add(`${m[1] === 'video' ? 'vídeo' : 'áudio'} ${c.split('/')[0]}`);
            return;
        }
        if (Array.isArray(v)) { v.forEach(walk); return; }
        if (v && typeof v === 'object') {
            const o = v as Record<string, unknown>;
            if (typeof o.codec_name === 'string' && typeof o.codec_type === 'string') out.add(`${o.codec_type === 'video' ? 'vídeo' : 'áudio'} ${o.codec_name.toUpperCase()}`);
            Object.values(o).forEach(walk);
        }
    };
    walk(j);
    return [...out];
}

/** Testa uma fonte: cria um stream temporário, pega uma foto e os codecs, e remove */
export async function testSource(src: string): Promise<StreamTestResult> {
    const name = `__teste_${randomBytes(4).toString('hex')}`;
    try {
        const put = await g2r('PUT', `/api/streams?name=${name}&src=${encodeURIComponent(src)}`);
        if (!put.ok) return { ok: false, snapshot: null, codecs: [], error: `O go2rtc recusou o endereço (${put.status}): ${(await put.text()).slice(0, 200)}` };
        const shot = await g2r('GET', `/api/frame.jpeg?src=${name}`, 25_000).catch((e: Error) => ({ ok: false, status: 0, text: async () => e.message }) as unknown as Response);
        if (!shot.ok) {
            const txt = (await shot.text().catch(() => '')).trim().slice(0, 300);
            return { ok: false, snapshot: null, codecs: [], error: humanError(txt) };
        }
        const jpg = Buffer.from(await shot.arrayBuffer());
        let codecs: string[] = [];
        try {
            const info = await g2r('GET', `/api/streams?src=${name}`, 5000);
            if (info.ok) codecs = findCodecs(await info.json());
        } catch { /* só informativo */ }
        return { ok: jpg.length > 100, snapshot: jpg.length > 100 ? `data:image/jpeg;base64,${jpg.toString('base64')}` : null, codecs, error: jpg.length > 100 ? null : 'A câmera respondeu, mas sem imagem' };
    } catch (e) {
        const msg = (e as Error).name === 'TimeoutError' ? 'A câmera não respondeu a tempo' : (e as Error).message;
        LogSystem.warn(261214180201, `teste de câmera (${redactUrl(src)}): ${msg}`);
        return { ok: false, snapshot: null, codecs: [], error: msg.includes('fetch failed') ? 'O go2rtc não está rodando' : msg };
    } finally {
        await g2r('DELETE', `/api/streams?src=${name}`).catch(() => { });
    }
}

/** mensagens do go2rtc/ffmpeg -> o que a pessoa entende */
function humanError(txt: string): string {
    const t = txt.toLowerCase();
    if (!t) return 'A câmera não mandou imagem';
    if (t.includes('401') || t.includes('unauthorized') || t.includes('auth')) return 'Usuário ou senha incorretos';
    if (t.includes('transport') || t.includes('461')) return 'A câmera não aceita RTSP por TCP: mude o Transporte para UDP';
    if (t.includes('404') || t.includes('not found')) return 'A câmera respondeu, mas o caminho do vídeo não existe (confira canal/endereço)';
    if (t.includes('connection refused')) return 'A câmera recusou a conexão (porta errada ou protocolo desligado na câmera)';
    if (t.includes('timeout') || t.includes('i/o timeout') || t.includes('deadline')) return 'A câmera não respondeu (IP errado, desligada ou em outra rede)';
    if (t.includes('no route') || t.includes('unreachable')) return 'Sem caminho até a câmera (IP fora da rede)';
    return redactUrl(txt);
}

export type DiscoveryItem = { url: string, name: string | null };

async function sourcesOf(p: string, timeoutMs: number): Promise<DiscoveryItem[]> {
    try {
        const r = await g2r('GET', p, timeoutMs);
        if (!r.ok) return [];
        const j = (await r.json()) as { sources?: { name?: string, url?: string }[] };
        return (j.sources ?? []).filter(s => s.url).map(s => ({ url: s.url!, name: s.name ?? null }));
    } catch {
        return [];
    }
}

/** câmeras que se anunciaram na rede (ONVIF WS-Discovery e XMeye/DVRIP) */
export async function discoverAnnounced() {
    const [onvif, dvrip] = await Promise.all([sourcesOf('/api/onvif', 12_000), sourcesOf('/api/dvrip', 12_000)]);
    return { onvif, dvrip };
}

/** perfis (imagem principal / secundária) de uma câmera ONVIF, já com usuário e senha */
export async function onvifProfiles(host: string, port: number, user: string, password: string): Promise<DiscoveryItem[]> {
    const auth = user ? `${encodeURIComponent(user)}${password ? `:${encodeURIComponent(password)}` : ''}@` : '';
    return sourcesOf(`/api/onvif?src=${encodeURIComponent(`onvif://${auth}${host}:${port}`)}`, 20_000);
}

/** foto atual da câmera (JPEG) */
export async function snapshotOf(stream: string): Promise<Buffer | null> {
    try {
        const r = await g2r('GET', `/api/frame.jpeg?src=${encodeURIComponent(stream)}`, 15_000);
        if (!r.ok) return null;
        const b = Buffer.from(await r.arrayBuffer());
        return b.length > 100 ? b : null;
    } catch {
        return null;
    }
}
