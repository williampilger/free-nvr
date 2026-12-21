/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - ONVIF PTZ: o mínimo para girar a câmera (sem dependência: SOAP à mão)
 *
 * Usado pela web (joystick: precisa responder na hora, então fala direto com a câmera) e pelo recorder (seguir
 * movimento, volta automática). Só o que o PTZ precisa: data/hora da câmera (a senha do ONVIF leva um carimbo de
 * tempo, e câmera barata costuma estar com o relógio errado), endereços dos serviços, perfil com PTZ, nós (o que
 * ela suporta), mover contínuo / parar / posição / ir para posição / Home / presets.
 * ⚠️ A senha nunca vai para mensagem de erro nem para log.
 */
import crypto from 'node:crypto';
import type { PtzCaps } from '@nvr/shared';

export type OnvifTarget = { host: string, port: number, user: string, password: string };

export class OnvifError extends Error {
    constructor(message: string, readonly kind: 'network' | 'auth' | 'fault' | 'unsupported' = 'fault') { super(message); }
}

const NS = [
    'xmlns:s="http://www.w3.org/2003/05/soap-envelope"',
    'xmlns:tds="http://www.onvif.org/ver10/device/wsdl"',
    'xmlns:trt="http://www.onvif.org/ver10/media/wsdl"',
    'xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl"',
    'xmlns:tt="http://www.onvif.org/ver10/schema"',
].join(' ');

const esc = (s: string) => s.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '\'': '&apos;', '"': '&quot;' }[c]!));
const num = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** conteúdo da primeira tag com esse nome (qualquer prefixo) */
export function xmlTag(xml: string, name: string): string | null {
    const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>)`).exec(xml);
    return m ? (m[1] ?? '') : null;
}
/** todas as tags com esse nome: [atributos, conteúdo] */
export function xmlTags(xml: string, name: string): { attrs: string, body: string }[] {
    const re = new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>)`, 'g');
    const out: { attrs: string, body: string }[] = [];
    for (let m; (m = re.exec(xml));) out.push({ attrs: m[1] ?? '', body: m[2] ?? '' });
    return out;
}
export function xmlAttr(attrs: string, name: string): string | null {
    const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
    return m ? m[1] : null;
}

function security(user: string, password: string, offsetMs: number) {
    if (!user) return '';
    const nonce = crypto.randomBytes(16);
    const created = new Date(Date.now() + offsetMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const digest = crypto.createHash('sha1').update(Buffer.concat([nonce, Buffer.from(created), Buffer.from(password)])).digest('base64');
    return '<s:Header><Security s:mustUnderstand="1" xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">'
        + `<UsernameToken><Username>${esc(user)}</Username>`
        + `<Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</Password>`
        + `<Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</Nonce>`
        + `<Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">${created}</Created>`
        + '</UsernameToken></Security></s:Header>';
}

async function soap(url: string, body: string, auth: { user: string, password: string, offsetMs: number } | null, timeoutMs = 4000): Promise<string> {
    const env = `<?xml version="1.0" encoding="UTF-8"?><s:Envelope ${NS}>${auth ? security(auth.user, auth.password, auth.offsetMs) : ''}<s:Body>${body}</s:Body></s:Envelope>`;
    let res: Response;
    try {
        res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' }, body: env, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
        const why = (e as Error).name === 'TimeoutError' ? 'não respondeu' : 'não aceitou a conexão';
        throw new OnvifError(`A câmera ${why} no ONVIF (${new URL(url).host})`, 'network');
    }
    const text = await res.text();
    if (!res.ok || /<(?:\w+:)?Fault\b/.test(text)) {
        const reason = (xmlTag(text, 'Text') ?? xmlTag(text, 'Reason') ?? '').replace(/<[^>]+>/g, '').trim();
        const sub = xmlTags(text, 'Value').map(v => v.body.trim()).join(' ');
        if (res.status === 401 || /NotAuthorized|Sender not authorized|authority/i.test(`${reason} ${sub}`)) throw new OnvifError('Usuário ou senha do ONVIF recusados pela câmera', 'auth');
        if (/ActionNotSupported|NoPTZProfile|NotSupported|NoSuchService/i.test(sub)) throw new OnvifError(`A câmera não suporta isto pelo ONVIF${reason ? ` (${reason})` : ''}`, 'unsupported');
        throw new OnvifError(`A câmera recusou o comando ONVIF${reason ? `: ${reason}` : ` (HTTP ${res.status})`}`, 'fault');
    }
    return text;
}

export type OnvifPtzInfo = {
    profileToken: string;
    ptzUrl: string;
    /** espaços suportados (pelos nós do PTZ) */
    continuous: boolean;
    absolute: boolean;
    zoom: boolean;
    home: boolean;
    maxPresets: number;
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Uma câmera com PTZ pelo ONVIF. `connect()` descobre tudo uma vez; os comandos reaproveitam. */
export class OnvifPtz {
    private offsetMs = 0;
    info!: OnvifPtzInfo;
    private constructor(private t: OnvifTarget) { }

    private get auth() { return { user: this.t.user, password: this.t.password, offsetMs: this.offsetMs }; }
    private get base() { return `http://${this.t.host.includes(':') && !this.t.host.startsWith('[') ? `[${this.t.host}]` : this.t.host}:${this.t.port}`; }

    /** endereço de serviço informado pela câmera, mas com o host/porta que funcionam daqui (atrás de NAT ela informa o IP interno) */
    private fix(xaddr: string | null, fallback: string) {
        if (!xaddr) return `${this.base}${fallback}`;
        try { const u = new URL(xaddr.trim()); return `${this.base}${u.pathname}${u.search}`; } catch { return `${this.base}${fallback}`; }
    }

    static async connect(t: OnvifTarget): Promise<OnvifPtz> {
        const c = new OnvifPtz(t);
        const device = `${c.base}/onvif/device_service`;
        // relógio da câmera (sem senha)
        try {
            const x = await soap(device, '<tds:GetSystemDateAndTime/>', null);
            const utc = xmlTag(x, 'UTCDateTime');
            if (utc) {
                const n = (k: string) => Number(xmlTag(utc, k) ?? NaN);
                const cam = Date.UTC(n('Year'), n('Month') - 1, n('Day'), n('Hour'), n('Minute'), n('Second'));
                if (Number.isFinite(cam)) c.offsetMs = cam - Date.now();
            }
        } catch (e) {
            if ((e as OnvifError).kind === 'network') throw e;
        }
        // endereços dos serviços
        let mediaUrl = `${c.base}/onvif/media_service`, ptzUrl = `${c.base}/onvif/ptz_service`;
        try {
            const caps = await soap(device, '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>', c.auth);
            const media = xmlTag(caps, 'Media'), ptz = xmlTag(caps, 'PTZ');
            mediaUrl = c.fix(media ? xmlTag(media, 'XAddr') : null, '/onvif/media_service');
            if (ptz) ptzUrl = c.fix(xmlTag(ptz, 'XAddr'), '/onvif/ptz_service');
            else ptzUrl = '';
        } catch (e) {
            if ((e as OnvifError).kind === 'auth' || (e as OnvifError).kind === 'network') throw e;
        }
        // perfil com PTZ
        const profilesXml = await soap(mediaUrl, '<trt:GetProfiles/>', c.auth);
        const profiles = xmlTags(profilesXml, 'Profiles').map(p => ({ token: xmlAttr(p.attrs, 'token') ?? '', ptz: /PTZConfiguration\b/.test(p.body) }));
        const prof = profiles.find(p => p.ptz) ?? null;
        if (!prof || !prof.token) throw new OnvifError('A câmera não tem PTZ pelo ONVIF (nenhum perfil com controle de movimento)', 'unsupported');
        if (!ptzUrl) ptzUrl = device; // algumas atendem tudo no mesmo endereço
        // o que os nós suportam
        let continuous = true, absolute = false, zoom = false, home = false, maxPresets = 0;
        try {
            const nodes = await soap(ptzUrl, '<tptz:GetNodes/>', c.auth);
            continuous = /ContinuousPanTiltVelocitySpace/.test(nodes);
            absolute = /AbsolutePanTiltPositionSpace/.test(nodes);
            zoom = /ContinuousZoomVelocitySpace/.test(nodes);
            home = /HomeSupported>\s*true/i.test(nodes);
            maxPresets = Number(xmlTag(nodes, 'MaximumNumberOfPresets') ?? 0) || 0;
            if (!continuous && !absolute) continuous = true; // nó sem espaços declarados: tenta mesmo assim
        } catch { /* sem GetNodes: tenta o contínuo */ }
        c.info = { profileToken: prof.token, ptzUrl, continuous, absolute, zoom, home, maxPresets };
        return c;
    }

    private p(body: string) { return soap(this.info.ptzUrl, body, this.auth); }
    private get tok() { return `<tptz:ProfileToken>${esc(this.info.profileToken)}</tptz:ProfileToken>`; }

    /** gira sem parar até stop() (ou até `timeoutMs`, se a câmera respeitar). Velocidades -1..1 */
    async continuousMove(pan: number, tilt: number, zoom = 0, timeoutMs = 2000) {
        const pt = pan || tilt ? `<tt:PanTilt x="${num(pan)}" y="${num(tilt)}"/>` : '';
        const z = zoom ? `<tt:Zoom x="${num(zoom)}"/>` : '';
        await this.p(`<tptz:ContinuousMove>${this.tok}<tptz:Velocity>${pt}${z}</tptz:Velocity><tptz:Timeout>PT${Math.max(0.1, timeoutMs / 1000).toFixed(1)}S</tptz:Timeout></tptz:ContinuousMove>`);
    }

    async stop() {
        await this.p(`<tptz:Stop>${this.tok}<tptz:PanTilt>true</tptz:PanTilt><tptz:Zoom>true</tptz:Zoom></tptz:Stop>`);
    }

    /** posição informada pela câmera (null = ela não informa) */
    async position(): Promise<{ pan: number, tilt: number, zoom: number } | null> {
        const x = await this.p(`<tptz:GetStatus>${this.tok}</tptz:GetStatus>`);
        const pos = xmlTag(x, 'Position');
        if (!pos) return null;
        const pt = xmlTags(pos, 'PanTilt')[0], z = xmlTags(pos, 'Zoom')[0];
        if (!pt) return null;
        const pan = Number(xmlAttr(pt.attrs, 'x')), tilt = Number(xmlAttr(pt.attrs, 'y'));
        if (!Number.isFinite(pan) || !Number.isFinite(tilt)) return null;
        const zoom = z ? Number(xmlAttr(z.attrs, 'x')) : 0;
        return { pan, tilt, zoom: Number.isFinite(zoom) ? zoom : 0 };
    }

    async absoluteMove(pan: number, tilt: number, zoom?: number) {
        const z = zoom !== undefined && this.info.zoom ? `<tt:Zoom x="${num(zoom)}"/>` : '';
        await this.p(`<tptz:AbsoluteMove>${this.tok}<tptz:Position><tt:PanTilt x="${num(pan)}" y="${num(tilt)}"/>${z}</tptz:Position></tptz:AbsoluteMove>`);
    }

    async gotoHome() { await this.p(`<tptz:GotoHomePosition>${this.tok}</tptz:GotoHomePosition>`); }
    async setHome() { await this.p(`<tptz:SetHomePosition>${this.tok}</tptz:SetHomePosition>`); }

    /** movimento curto de ida e volta: diz se a posição informada muda (se a câmera informa a posição de verdade) */
    async probePosition(): Promise<boolean> {
        const p0 = await this.position().catch(() => null);
        if (!p0) return false;
        await this.continuousMove(0.5, 0, 0, 1000);
        await sleep(600);
        await this.stop().catch(() => { });
        await sleep(500);
        const p1 = await this.position().catch(() => null);
        await this.continuousMove(-0.5, 0, 0, 1000).catch(() => { });
        await sleep(600);
        await this.stop().catch(() => { });
        return !!p1 && Math.abs(p1.pan - p0.pan) + Math.abs(p1.tilt - p0.tilt) > 0.005;
    }
}

/**
 * Teste completo para a tela: conecta, descobre e (com `move`) dá uma girada curta para ver se a posição é informada.
 * Nunca lança: o erro vai em `error`, em linguagem de quem usa.
 */
export async function testOnvifPtz(t: OnvifTarget, move = true): Promise<PtzCaps> {
    const testedAt = new Date().toISOString();
    try {
        const c = await OnvifPtz.connect(t);
        const position = move ? await c.probePosition().catch(() => false) : false;
        return { ok: true, error: null, ptz: true, continuous: c.info.continuous, absolute: c.info.absolute, zoom: c.info.zoom, position, home: c.info.home, presets: c.info.maxPresets, testedAt };
    } catch (e) {
        const err = e as OnvifError;
        return { ok: false, error: err.message, ptz: false, continuous: false, absolute: false, zoom: false, position: false, home: false, presets: 0, testedAt };
    }
}
