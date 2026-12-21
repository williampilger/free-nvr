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
 * 2026.12.21 - Envelope e cabeçalho de senha no formato do go2rtc (wsse:/wsu:, namespaces no corpo); falha no relógio
 *   da câmera (GetSystemDateAndTime) não derruba mais a conexão.
 * 2026.12.21 - Yoosee fechava a conexão sem responder: cabeçalho e corpo iam em dois pacotes e o servidor dela só lê o
 *   primeiro. Agora vai tudo num write, com os cabeçalhos do cliente Go (o go2rtc funciona com ela).
 * 2026.12.21 - HTTP feito à mão (socket), tolerante: o servidor ONVIF da Yoosee responde um HTTP que o fetch do Node
 *   recusa (ele é estrito com o formato; o go2rtc, em Go, aceita), e o teste dava "não aceitou a conexão". Agora lê
 *   o que vier (fim de linha só com \n, cabeçalhos tortos, sem Content-Length, chunked) e, se falhar, diz o motivo real.
 * 2026.12.21 - Recursos extras: comandos auxiliares do PTZ (luz, sirene...), relés (saídas) e se há alto-falante.
 *   `connect(t, false)` aceita câmera sem PTZ (para os recursos).
 */
import crypto from 'node:crypto';
import net from 'node:net';
import type { CameraFeatures, PtzCaps } from '@nvr/shared';

export type OnvifTarget = { host: string, port: number, user: string, password: string };

export class OnvifError extends Error {
    constructor(message: string, readonly kind: 'network' | 'auth' | 'fault' | 'unsupported' = 'fault') { super(message); }
}

const NS = [
    'xmlns:s="http://www.w3.org/2003/05/soap-envelope"',
    'xmlns:tds="http://www.onvif.org/ver10/device/wsdl"',
    'xmlns:trt="http://www.onvif.org/ver10/media/wsdl"',
    'xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl"',
    'xmlns:tmd="http://www.onvif.org/ver10/deviceIO/wsdl"',
    'xmlns:tt="http://www.onvif.org/ver10/schema"',
].join(' ');
const NS_BODY = NS.replace('xmlns:s="http://www.w3.org/2003/05/soap-envelope" ', '');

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
    // mesmo formato do go2rtc (prefixos wsse:/wsu:): servidores ONVIF simples (Yoosee) procuram esses nomes no texto
    return '<s:Header>\n<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">\n'
        + `<wsse:UsernameToken>\n<wsse:Username>${esc(user)}</wsse:Username>\n`
        + `<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</wsse:Password>\n`
        + `<wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</wsse:Nonce>\n`
        + `<wsu:Created>${created}</wsu:Created>\n`
        + '</wsse:UsernameToken>\n</wsse:Security>\n</s:Header>\n';
}

/** decodifica corpo "chunked" (tolerante: para no que conseguir) */
function unchunk(b: Buffer): Buffer {
    const out: Buffer[] = [];
    let i = 0;
    while (i < b.length) {
        const nl = b.indexOf('\n', i);
        if (nl < 0) break;
        const size = parseInt(b.subarray(i, nl).toString('latin1').trim(), 16);
        if (!Number.isFinite(size) || size <= 0) break;
        out.push(b.subarray(nl + 1, nl + 1 + size));
        i = nl + 1 + size;
        while (b[i] === 13 || b[i] === 10) i++;
    }
    return Buffer.concat(out);
}

/**
 * POST HTTP/1.1 por socket, com `Connection: close`, lendo a resposta sem exigir HTTP perfeito.
 * Devolve status e corpo; erro de rede vem como OnvifError 'network' com o motivo (recusou, sem rota, não respondeu...).
 */
export function httpPostLenient(url: string, contentType: string, body: string, timeoutMs: number): Promise<{ status: number, text: string }> {
    const u = new URL(url);
    if (u.protocol !== 'http:') return Promise.reject(new OnvifError(`Endereço ONVIF não suportado (${u.protocol})`, 'network'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const port = Number(u.port || 80);
    const payload = Buffer.from(body, 'utf8');
    // igual ao Go (go2rtc, que a Yoosee aceita): sem "Connection: close" e tudo num pacote só (ver o write abaixo)
    const head = `POST ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUser-Agent: Go-http-client/1.1\r\nContent-Length: ${payload.length}\r\nContent-Type: ${contentType}\r\n\r\n`;
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let done = false;
        const sock = net.connect({ host, port });
        const fail = (msg: string) => { if (done) return; done = true; sock.destroy(); reject(new OnvifError(`A câmera ${msg} no ONVIF (${u.host})`, 'network')); };
        const finish = () => {
            if (done) return;
            const raw = Buffer.concat(chunks);
            // separador cabeçalho/corpo: \r\n\r\n ou só \n\n
            let sep = raw.indexOf('\r\n\r\n'), skip = 4;
            const lf = raw.indexOf('\n\n');
            if (sep < 0 || (lf >= 0 && lf < sep)) { sep = lf; skip = 2; }
            if (sep < 0) return fail(raw.length ? 'respondeu algo que não é HTTP' : 'fechou a conexão sem responder');
            const headText = raw.subarray(0, sep).toString('latin1');
            const status = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/i.exec(headText)?.[1] ?? NaN);
            if (!Number.isFinite(status)) return fail('respondeu algo que não é HTTP');
            let b: Buffer = raw.subarray(sep + skip);
            if (/^transfer-encoding:\s*chunked/im.test(headText)) b = unchunk(b);
            else {
                const len = Number(/^content-length:\s*(\d+)/im.exec(headText)?.[1] ?? NaN);
                if (Number.isFinite(len) && len < b.length) b = b.subarray(0, len);
            }
            done = true;
            sock.destroy();
            resolve({ status, text: b.toString('utf8') });
        };
        sock.setTimeout(timeoutMs, () => (chunks.length ? finish() : fail('não respondeu')));
        // cabeçalho e corpo num write só: o servidor ONVIF da Yoosee lê um pacote e, se o corpo não veio junto, fecha sem responder
        sock.setNoDelay(true);
        sock.on('connect', () => sock.write(Buffer.concat([Buffer.from(head, 'latin1'), payload])));
        sock.on('data', c => {
            chunks.push(c);
            // resposta completa com Content-Length: não espera a câmera fechar
            const raw = Buffer.concat(chunks);
            const m = /\r?\n\r?\n/.exec(raw.toString('latin1'));
            if (!m) return;
            const headText = raw.subarray(0, m.index).toString('latin1');
            const len = Number(/^content-length:\s*(\d+)/im.exec(headText)?.[1] ?? NaN);
            if (Number.isFinite(len)) { if (raw.length - (m.index + m[0].length) >= len) finish(); return; }
            // sem Content-Length (conexão mantida aberta): o envelope SOAP fechou = acabou
            if (!/^transfer-encoding:\s*chunked/im.test(headText) && /<\/(?:[\w.-]+:)?Envelope>\s*$/.test(raw.toString('utf8'))) finish();
            else if (/\r?\n0\r?\n\r?\n$/.test(raw.toString('latin1'))) finish();
        });
        sock.on('end', finish);
        sock.on('close', finish);
        sock.on('error', (e: NodeJS.ErrnoException) => {
            const why: Record<string, string> = { ECONNREFUSED: 'recusou a conexão (porta errada ou ONVIF desligado)', EHOSTUNREACH: 'está fora da rede', ENETUNREACH: 'está fora da rede', ETIMEDOUT: 'não respondeu', ECONNRESET: 'derrubou a conexão' };
            if (e.code === 'ECONNRESET' && chunks.length) return finish();
            fail(why[e.code ?? ''] ?? `deu erro de conexão (${e.code ?? e.message})`);
        });
    });
}

async function soap(url: string, body: string, auth: { user: string, password: string, offsetMs: number } | null, timeoutMs = 4000): Promise<string> {
    // envelope como o do go2rtc (que a Yoosee aceita): só xmlns:s no Envelope; os outros prefixos declarados no elemento do corpo
    const inner = body.replace(/^<([\w-]+:[\w-]+)/, (_, tag: string) => `<${tag} ${NS_BODY}`);
    const env = `<?xml version="1.0" encoding="UTF-8"?>\n<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">\n${auth ? security(auth.user, auth.password, auth.offsetMs) : ''}<s:Body>\n${inner}\n</s:Body>\n</s:Envelope>`;
    const action = /^<[\w-]+:([\w-]+)/.exec(body)?.[1] ?? '?';
    const res = await httpPostLenient(url, 'application/soap+xml;charset=utf-8', env, timeoutMs).catch((e: unknown) => {
        // diz em qual pedido parou (ajuda a saber o que a câmera não aceita)
        throw e instanceof OnvifError ? new OnvifError(`${e.message}, no pedido ${action}`, e.kind) : e;
    });
    const text = res.text;
    const ok = res.status >= 200 && res.status < 300;
    if (!ok || /<(?:[\w.-]+:)?Fault\b/.test(text)) {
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
    /** comandos auxiliares que os nós do PTZ declaram (ex.: tt:Wiper|On) */
    auxCommands: string[];
    /** tem perfil com PTZ */
    ptz: boolean;
    deviceUrl: string;
    mediaUrl: string;
    /** endereço do serviço de entradas/saídas (relés), se a câmera informar */
    ioUrl: string | null;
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

    static async connect(t: OnvifTarget, requirePtz = true): Promise<OnvifPtz> {
        const c = new OnvifPtz(t);
        const device = `${c.base}/onvif/device_service`;
        // relógio da câmera (para o carimbo da senha). Não é fatal: a Yoosee fecha a conexão neste pedido e o go2rtc nem o faz
        try {
            const x = await soap(device, '<tds:GetSystemDateAndTime/>', c.auth);
            const utc = xmlTag(x, 'UTCDateTime');
            if (utc) {
                const n = (k: string) => Number(xmlTag(utc, k) ?? NaN);
                const cam = Date.UTC(n('Year'), n('Month') - 1, n('Day'), n('Hour'), n('Minute'), n('Second'));
                if (Number.isFinite(cam)) c.offsetMs = cam - Date.now();
            }
        } catch { /* segue com o relógio daqui */ }
        // endereços dos serviços
        let mediaUrl = `${c.base}/onvif/media_service`, ptzUrl = `${c.base}/onvif/ptz_service`, ioUrl: string | null = null;
        try {
            const caps = await soap(device, '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>', c.auth);
            const media = xmlTag(caps, 'Media'), ptz = xmlTag(caps, 'PTZ'), io = xmlTag(caps, 'DeviceIO');
            mediaUrl = c.fix(media ? xmlTag(media, 'XAddr') : null, '/onvif/media_service');
            if (io && xmlTag(io, 'XAddr')) ioUrl = c.fix(xmlTag(io, 'XAddr'), '/onvif/deviceio_service');
            if (ptz) ptzUrl = c.fix(xmlTag(ptz, 'XAddr'), '/onvif/ptz_service');
            else ptzUrl = '';
        } catch (e) {
            if ((e as OnvifError).kind === 'auth' || (e as OnvifError).kind === 'network') throw e;
        }
        // perfil com PTZ
        const profilesXml = await soap(mediaUrl, '<trt:GetProfiles/>', c.auth);
        const profiles = xmlTags(profilesXml, 'Profiles').map(p => ({ token: xmlAttr(p.attrs, 'token') ?? '', ptz: /PTZConfiguration\b/.test(p.body) }));
        const prof = profiles.find(p => p.ptz) ?? (requirePtz ? null : profiles.find(p => p.token) ?? null);
        if (!prof || !prof.token) {
            throw new OnvifError(requirePtz ? 'A câmera não tem PTZ pelo ONVIF (nenhum perfil com controle de movimento)' : 'A câmera não informou nenhum perfil de vídeo pelo ONVIF', 'unsupported');
        }
        const hasPtz = profiles.some(p => p.ptz);
        if (!ptzUrl) ptzUrl = device; // algumas atendem tudo no mesmo endereço
        // o que os nós suportam
        let continuous = true, absolute = false, zoom = false, home = false, maxPresets = 0;
        let auxCommands: string[] = [];
        if (hasPtz) try {
            const nodes = await soap(ptzUrl, '<tptz:GetNodes/>', c.auth);
            continuous = /ContinuousPanTiltVelocitySpace/.test(nodes);
            absolute = /AbsolutePanTiltPositionSpace/.test(nodes);
            zoom = /ContinuousZoomVelocitySpace/.test(nodes);
            home = /HomeSupported>\s*true/i.test(nodes);
            maxPresets = Number(xmlTag(nodes, 'MaximumNumberOfPresets') ?? 0) || 0;
            auxCommands = [...new Set(xmlTags(nodes, 'AuxiliaryCommands').map(a => a.body.trim()).filter(Boolean))];
            if (!continuous && !absolute) continuous = true; // nó sem espaços declarados: tenta mesmo assim
        } catch { /* sem GetNodes: tenta o contínuo */ }
        c.info = { profileToken: prof.token, ptzUrl, continuous, absolute, zoom, home, maxPresets, auxCommands, ptz: hasPtz, deviceUrl: device, mediaUrl, ioUrl };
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

    /** comando auxiliar (luz, sirene, limpador...): o texto exatamente como a câmera declarou */
    async sendAux(cmd: string) {
        await this.p(`<tptz:SendAuxiliaryCommand>${this.tok}<tptz:AuxiliaryData>${esc(cmd)}</tptz:AuxiliaryData></tptz:SendAuxiliaryCommand>`);
    }

    /** relés (saídas) da câmera */
    async relays(): Promise<{ token: string, mode: string }[]> {
        const x = await soap(this.info.deviceUrl, '<tds:GetRelayOutputs/>', this.auth).catch(() => (this.info.ioUrl ? soap(this.info.ioUrl, '<tmd:GetRelayOutputs/>', this.auth) : ''));
        return xmlTags(x, 'RelayOutputs').map(r => ({ token: xmlAttr(r.attrs, 'token') ?? '', mode: (xmlTag(r.body, 'Mode') ?? '').trim() })).filter(r => r.token);
    }

    /** liga/desliga um relé */
    async setRelay(token: string, active: boolean) {
        await soap(this.info.deviceUrl, `<tds:SetRelayOutputState><tds:RelayOutputToken>${esc(token)}</tds:RelayOutputToken><tds:LogicalState>${active ? 'active' : 'inactive'}</tds:LogicalState></tds:SetRelayOutputState>`, this.auth);
    }

    /** a câmera declara saída de áudio (alto-falante)? */
    async hasAudioOutput(): Promise<boolean> {
        const a = await soap(this.info.mediaUrl, '<trt:GetAudioOutputs/>', this.auth).catch(() => '');
        if (xmlTags(a, 'AudioOutputs').length) return true;
        const b = await soap(this.info.mediaUrl, '<trt:GetAudioOutputConfigurations/>', this.auth).catch(() => '');
        return xmlTags(b, 'Configurations').length > 0;
    }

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

/** "Descobrir" recursos (luz, sirene, alto-falante). Nunca lança: o erro vai em `error`. Não mexe na câmera. */
export async function discoverCameraFeatures(t: OnvifTarget): Promise<CameraFeatures> {
    const testedAt = new Date().toISOString();
    try {
        const c = await OnvifPtz.connect(t, false);
        const [relays, audioOutput] = await Promise.all([c.relays().catch(() => []), c.hasAudioOutput().catch(() => false)]);
        return { ok: true, error: null, auxCommands: c.info.auxCommands, relays, audioOutput, testedAt };
    } catch (e) {
        return { ok: false, error: (e as Error).message, auxCommands: [], relays: [], audioOutput: false, testedAt };
    }
}
