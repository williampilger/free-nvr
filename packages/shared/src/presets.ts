/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Modelos de conexão por marca/tipo de câmera
 *
 * Cada modelo monta, a partir de campos simples (IP, usuário, senha, canal...), as FONTES do go2rtc: a principal
 * (alta resolução, gravada) e, quando a câmera tem, a secundária (baixa resolução: grade ao vivo e detecção de
 * movimento). A fonte é qualquer coisa que o go2rtc entende (rtsp://, onvif://, dvrip://, ffmpeg:..., http://...):
 * https://github.com/AlexxIT/go2rtc#module-streams
 *
 * ⚠️ Usuário e senha entram na URL: sempre com encodeURIComponent (senha com @, # ou / quebraria a URL).
 * ⚠️ Marca nova: só acrescentar aqui (a tela de câmera monta o formulário a partir dos `fields`).
 * ⚠️ Use sempre buildSources() (não preset.build direto): é ele que aplica o transporte RTSP escolhido.
 *
 * Transporte RTSP: o cliente RTSP do go2rtc só fala TCP, e várias câmeras (Yoosee e muitas genéricas) só entregam
 * o vídeo por UDP ("nonmatching transport"/"461 Unsupported transport"). Com `transport: 'udp'`, toda fonte rtsp://
 * de qualquer modelo passa a ser lida pelo ffmpeg (ffmpeg:<url>#input=rtsp/udp: tenta UDP, cai para TCP), sem
 * recodificar. O padrão continua TCP: conexão nativa do go2rtc, mais leve e com mais recursos.
 */

export type PresetField = 'host' | 'port' | 'user' | 'password' | 'channel' | 'url' | 'subUrl' | 'device';

export const RTSP_TRANSPORTS = ['tcp', 'udp'] as const;
export type RtspTransport = (typeof RTSP_TRANSPORTS)[number];
export const RTSP_TRANSPORT_LABEL: Record<RtspTransport, string> = {
    tcp: 'TCP (padrão)',
    udp: 'UDP (Yoosee e câmeras que recusam TCP)',
};

export type ConnectionValues = {
    preset: string;
    host?: string;
    port?: number | null;
    user?: string;
    password?: string;
    channel?: number | null;
    url?: string;
    subUrl?: string;
    device?: string;
    /** só vale para fontes rtsp:// (ausente = padrão do modelo, senão TCP) */
    transport?: RtspTransport;
};

export type CameraPreset = {
    key: string;
    label: string;
    group: 'Descoberta' | 'Marcas' | 'Genérico' | 'Outros';
    fields: PresetField[];
    defaults: { port?: number, user?: string, channel?: number, device?: string, transport?: RtspTransport };
    /** dica curta abaixo do formulário */
    hint?: string;
    build: (v: ConnectionValues) => { main: string, sub: string | null };
};

const enc = encodeURIComponent;
const auth = (v: ConnectionValues) => (v.user ? `${enc(v.user)}${v.password ? `:${enc(v.password)}` : ''}@` : '');
const hostPort = (v: ConnectionValues, def: number) => `${(v.host ?? '').trim()}${(v.port ?? def) !== def ? `:${v.port}` : ''}`;
const ch = (v: ConnectionValues, def = 1) => v.channel ?? def;

/** câmeras que seguem o padrão Dahua (Intelbras, Imou, Amcrest...) */
const dahua = (v: ConnectionValues) => {
    const base = `rtsp://${auth(v)}${hostPort(v, 554)}/cam/realmonitor?channel=${ch(v)}`;
    return { main: `${base}&subtype=0`, sub: `${base}&subtype=1` };
};

/** padrão Hikvision (Hikvision, HiLook, alguns DVRs) */
const hikvision = (v: ConnectionValues) => {
    const base = `rtsp://${auth(v)}${hostPort(v, 554)}/Streaming/Channels/${ch(v)}`;
    return { main: `${base}01`, sub: `${base}02` };
};

export const CAMERA_PRESETS: CameraPreset[] = [
    {
        key: 'onvif', label: 'ONVIF (a maioria das câmeras IP)', group: 'Descoberta',
        fields: ['host', 'port', 'user', 'password'], defaults: { port: 80, user: 'admin' },
        hint: 'Padrão aberto, aceito pela maioria das câmeras IP. Use "Buscar perfis" para achar a imagem principal e a secundária.',
        build: v => ({ main: `onvif://${auth(v)}${(v.host ?? '').trim()}:${v.port ?? 80}`, sub: null }),
    },
    {
        key: 'intelbras', label: 'Intelbras', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password', 'channel'], defaults: { port: 554, user: 'admin', channel: 1 },
        hint: 'Câmeras IP, Mibo (série IM: use a senha do adesivo / do app) e DVRs/NVRs (canal = número da câmera no gravador).',
        build: dahua,
    },
    {
        key: 'dahua', label: 'Dahua / Imou / Amcrest', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password', 'channel'], defaults: { port: 554, user: 'admin', channel: 1 },
        hint: 'Imou: a senha é o "Safety Code" do adesivo da câmera.',
        build: dahua,
    },
    {
        key: 'hikvision', label: 'Hikvision / HiLook', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password', 'channel'], defaults: { port: 554, user: 'admin', channel: 1 },
        build: hikvision,
    },
    {
        key: 'ezviz', label: 'EZVIZ', group: 'Marcas',
        fields: ['host', 'port', 'password'], defaults: { port: 554 },
        hint: 'Usuário "admin"; senha = código de verificação (6 letras) do adesivo. Ative o RTSP no app EZVIZ se não conectar.',
        build: v => {
            const base = `rtsp://admin:${enc(v.password ?? '')}@${hostPort(v, 554)}/h264/ch1`;
            return { main: `${base}/main/av_stream`, sub: `${base}/sub/av_stream` };
        },
    },
    {
        key: 'tapo', label: 'TP-Link Tapo / VIGI', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password'], defaults: { port: 554 },
        hint: 'Crie a "Conta da câmera" no app Tapo (Configurações avançadas) e use esse usuário e senha (não o login TP-Link).',
        build: v => ({ main: `rtsp://${auth(v)}${hostPort(v, 554)}/stream1`, sub: `rtsp://${auth(v)}${hostPort(v, 554)}/stream2` }),
    },
    {
        key: 'reolink', label: 'Reolink', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password', 'channel'], defaults: { port: 554, user: 'admin', channel: 1 },
        hint: 'Modelos 4K/5MP com H.265: se não abrir, troque "h264Preview" por "h265Preview" no modo Endereço manual.',
        build: v => {
            const n = String(ch(v)).padStart(2, '0');
            return { main: `rtsp://${auth(v)}${hostPort(v, 554)}/h264Preview_${n}_main`, sub: `rtsp://${auth(v)}${hostPort(v, 554)}/h264Preview_${n}_sub` };
        },
    },
    {
        key: 'xmeye', label: 'XMeye / iCSee / genéricas chinesas', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password', 'channel'], defaults: { port: 34567, user: 'admin', channel: 1 },
        hint: 'Protocolo DVRIP (porta 34567). Senha em branco é comum nessas câmeras.',
        build: v => {
            const base = `dvrip://${v.user ? enc(v.user) : 'admin'}:${enc(v.password ?? '')}@${(v.host ?? '').trim()}:${v.port ?? 34567}?channel=${ch(v) - 1}`;
            return { main: `${base}&subtype=0`, sub: `${base}&subtype=1` };
        },
    },
    {
        key: 'yoosee', label: 'Yoosee', group: 'Marcas',
        fields: ['host', 'port', 'password'], defaults: { port: 554, transport: 'udp' },
        hint: 'Usuário "admin"; a senha é a do RTSP/NVR, ativada no app Yoosee (Configurações > Segurança / Conexão NVR), não a da conta do app.',
        build: v => ({ main: `rtsp://admin:${enc(v.password ?? '')}@${hostPort(v, 554)}/onvif1`, sub: `rtsp://admin:${enc(v.password ?? '')}@${hostPort(v, 554)}/onvif2` }),
    },
    {
        key: 'foscam', label: 'Foscam', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password'], defaults: { port: 88, user: 'admin' },
        build: v => ({ main: `rtsp://${auth(v)}${(v.host ?? '').trim()}:${v.port ?? 88}/videoMain`, sub: `rtsp://${auth(v)}${(v.host ?? '').trim()}:${v.port ?? 88}/videoSub` }),
    },
    {
        key: 'axis', label: 'Axis', group: 'Marcas',
        fields: ['host', 'port', 'user', 'password'], defaults: { port: 554, user: 'root' },
        build: v => ({ main: `rtsp://${auth(v)}${hostPort(v, 554)}/axis-media/media.amp`, sub: `rtsp://${auth(v)}${hostPort(v, 554)}/axis-media/media.amp?resolution=640x360` }),
    },
    {
        key: 'rtsp', label: 'RTSP (endereço da câmera)', group: 'Genérico',
        fields: ['url', 'subUrl'], defaults: {},
        hint: 'Ex.: rtsp://usuario:senha@192.168.0.50:554/stream1. O manual da câmera ou o site ispyconnect.com/cameras listam o endereço de cada modelo.',
        build: v => ({ main: (v.url ?? '').trim(), sub: (v.subUrl ?? '').trim() || null }),
    },
    {
        key: 'mjpeg', label: 'HTTP MJPEG (câmeras antigas, ESP32-CAM)', group: 'Genérico',
        fields: ['url'], defaults: {},
        hint: 'O vídeo é convertido para H.264 no servidor (usa CPU). Ex.: http://192.168.0.60:81/stream',
        build: v => ({ main: `ffmpeg:${(v.url ?? '').trim()}#video=h264`, sub: null }),
    },
    {
        key: 'http', label: 'HTTP / HLS / RTMP (link de vídeo)', group: 'Genérico',
        fields: ['url', 'subUrl'], defaults: {},
        hint: 'Links .m3u8, .flv, .ts ou rtmp://. O go2rtc lê direto, sem converter.',
        build: v => ({ main: (v.url ?? '').trim(), sub: (v.subUrl ?? '').trim() || null }),
    },
    {
        key: 'ipwebcam', label: 'Celular Android (app IP Webcam)', group: 'Outros',
        fields: ['host', 'port', 'user', 'password'], defaults: { port: 8080 },
        hint: 'Instale o "IP Webcam" no celular, toque em "Iniciar servidor" e use o IP mostrado na tela.',
        build: v => ({ main: `rtsp://${auth(v)}${(v.host ?? '').trim()}:${v.port ?? 8080}/h264_aac.sdp`, sub: null }),
    },
    {
        key: 'usb', label: 'Webcam USB ligada ao servidor', group: 'Outros',
        fields: ['device'], defaults: { device: '/dev/video0' },
        hint: 'Libere o aparelho no docker-compose.yml (serviço go2rtc, "devices"). O vídeo é convertido para H.264 (usa CPU).',
        build: v => ({ main: `ffmpeg:device?video=${(v.device ?? '/dev/video0').trim()}&video_size=1280x720#video=h264`, sub: null }),
    },
    {
        key: 'custom', label: 'Avançado: fonte do go2rtc', group: 'Outros',
        fields: ['url', 'subUrl'], defaults: {},
        hint: 'Qualquer fonte do go2rtc: homekit://, tapo://, kasa://, ring, nest, rtmp, exec:..., ffmpeg:... (veja github.com/AlexxIT/go2rtc).',
        build: v => ({ main: (v.url ?? '').trim(), sub: (v.subUrl ?? '').trim() || null }),
    },
];

export const presetByKey = (key: string | null | undefined) => CAMERA_PRESETS.find(p => p.key === key) ?? CAMERA_PRESETS.find(p => p.key === 'rtsp')!;

/** fonte RTSP "pura" (a única em que o transporte se aplica) */
export const isRtspSource = (src: string | null | undefined) => /^rtsps?:\/\//i.test((src ?? '').trim());

/** aplica o transporte a uma fonte: UDP em rtsp:// vira ffmpeg:...#input=rtsp/udp; o resto fica como está */
export function withRtspTransport(src: string, transport: RtspTransport): string {
    return transport === 'udp' && isRtspSource(src) ? `ffmpeg:${src.trim()}#input=rtsp/udp` : src;
}

/** transporte efetivo da conexão: o escolhido, senão o padrão do modelo, senão TCP */
export const transportOf = (v: ConnectionValues): RtspTransport => v.transport ?? presetByKey(v.preset).defaults.transport ?? 'tcp';

/** o modelo gera fontes RTSP (a tela mostra a escolha de transporte) */
export function presetUsesRtsp(v: ConnectionValues): boolean {
    const b = presetByKey(v.preset).build(v);
    return isRtspSource(b.main) || isRtspSource(b.sub);
}

/** Fontes finais do go2rtc para a conexão (modelo + transporte). Use sempre esta, não preset.build. */
export function buildSources(v: ConnectionValues): { main: string, sub: string | null } {
    const b = presetByKey(v.preset).build(v);
    const t = transportOf(v);
    return { main: withRtspTransport(b.main, t), sub: b.sub ? withRtspTransport(b.sub, t) : null };
}

export const PRESET_FIELD_LABEL: Record<PresetField, string> = {
    host: 'IP ou endereço da câmera',
    port: 'Porta',
    user: 'Usuário',
    password: 'Senha',
    channel: 'Canal',
    url: 'Endereço do vídeo (principal)',
    subUrl: 'Endereço secundário (opcional, baixa resolução)',
    device: 'Dispositivo',
};
export const TRANSPORT_FIELD_LABEL = 'Transporte do vídeo (RTSP)';

/** Tira usuário e senha de uma URL para mostrar na tela / logar */
export function redactUrl(src: string): string {
    return src.replace(/(\w+:\/\/)([^/@\s]+)@/g, (_m, proto: string) => `${proto}***@`)
        .replace(/([?&](?:password|pass|pwd|user)=)[^&#\s]*/gi, '$1***');
}
