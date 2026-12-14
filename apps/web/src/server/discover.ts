/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - "Procurar câmeras na rede": junta três buscas
 *  1. ONVIF (WS-Discovery): as câmeras que se anunciam (a maioria das IP)
 *  2. DVRIP: câmeras XMeye/iCSee
 *  3. varredura das portas 554 (RTSP) e 34567 (DVRIP) nas sub-redes /24 da própria máquina (e NVR_DISCOVERY_SUBNETS)
 * ⚠️ O container precisa estar na rede do host (network_mode: host) para enxergar a rede da casa.
 */
import 'server-only';
import net from 'node:net';
import os from 'node:os';
import { prisma } from '@nvr/db';
import type { DiscoveredDevice } from '@nvr/shared';
import ENV from '@/lib/environmentConstants';
import { discoverAnnounced } from './go2rtc';

/** prefixos /24 das interfaces da máquina (ignora loopback e as redes internas do Docker) */
export function localSubnets(): string[] {
    const out = new Set<string>();
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
        if (/^(docker|br-|veth|virbr|tailscale|zt|lo)/.test(name)) continue;
        for (const a of addrs ?? []) {
            if (a.family !== 'IPv4' || a.internal) continue;
            if (/^(127\.|169\.254\.|172\.(1[7-9]|2\d|3[01])\.)/.test(a.address)) continue;
            out.add(a.address.split('.').slice(0, 3).join('.'));
        }
    }
    for (const s of ENV.DISCOVERY_SUBNETS) {
        const m = /^(\d+\.\d+\.\d+)\.\d+(\/24)?$/.exec(s);
        if (m) out.add(m[1]);
    }
    return [...out].slice(0, 4);
}

function probePort(host: string, port: number, timeoutMs = 600): Promise<boolean> {
    return new Promise(resolve => {
        const s = net.connect({ host, port });
        const done = (ok: boolean) => { s.destroy(); resolve(ok); };
        s.setTimeout(timeoutMs, () => done(false));
        s.once('connect', () => done(true));
        s.once('error', () => done(false));
    });
}

async function scanPorts(prefixes: string[], ports: number[]): Promise<{ host: string, port: number }[]> {
    const jobs: { host: string, port: number }[] = [];
    for (const p of prefixes) for (let i = 1; i < 255; i++) for (const port of ports) jobs.push({ host: `${p}.${i}`, port });
    const found: { host: string, port: number }[] = [];
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) {
            const j = jobs[next++];
            if (await probePort(j.host, j.port)) found.push(j);
        }
    };
    await Promise.all(Array.from({ length: 128 }, worker));
    return found;
}

const hostOf = (url: string) => {
    try { return new URL(url.replace(/^(onvif|dvrip):/, 'http:')).hostname; } catch { return ''; }
};
const portOf = (url: string) => {
    try { const p = new URL(url.replace(/^(onvif|dvrip):/, 'http:')).port; return p ? Number(p) : null; } catch { return null; }
};

export async function discover(): Promise<{ devices: DiscoveredDevice[], subnets: string[] }> {
    const subnets = localSubnets();
    const [announced, open] = await Promise.all([discoverAnnounced(), scanPorts(subnets, [554, 34567])]);
    const map = new Map<string, DiscoveredDevice>();
    const get = (host: string) => {
        let d = map.get(host);
        if (!d) map.set(host, d = { host, kinds: [], name: null, url: null, port: null, knownCameraId: null });
        return d;
    };
    for (const s of announced.onvif) {
        const h = hostOf(s.url);
        if (!h) continue;
        const d = get(h);
        if (!d.kinds.includes('onvif')) d.kinds.push('onvif');
        d.name ??= s.name;
        d.url = s.url.replace(/\/\/[^@/]*@/, '//');
        d.port = portOf(s.url) ?? 80;
    }
    for (const s of announced.dvrip) {
        const h = hostOf(s.url);
        if (!h) continue;
        const d = get(h);
        if (!d.kinds.includes('dvrip')) d.kinds.push('dvrip');
        d.name ??= s.name;
    }
    for (const o of open) {
        const d = get(o.host);
        const k = o.port === 554 ? 'rtsp' : 'dvrip';
        if (!d.kinds.includes(k)) d.kinds.push(k);
    }
    // já cadastradas (mesmo IP)
    const cams = await prisma.camera.findMany({ where: { deletedAt: null }, select: { id: true, sourceMain: true } });
    for (const d of map.values()) {
        const hit = cams.find(c => new RegExp(`[@/]${d.host.replace(/\./g, '\\.')}([:/?]|$)`).test(c.sourceMain));
        d.knownCameraId = hit?.id ?? null;
    }
    const ipNum = (h: string) => h.split('.').reduce((a, b) => a * 256 + Number(b), 0);
    return { devices: [...map.values()].sort((a, b) => ipNum(a.host) - ipNum(b.host)), subnets };
}
