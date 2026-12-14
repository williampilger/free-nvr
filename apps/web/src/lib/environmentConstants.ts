/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Variáveis de ambiente tipadas (somente servidor!) - base: webcast
 * Nenhuma é obrigatória: o sistema sobe com os padrões e o resto é configurado pela tela.
 */
import 'server-only';

const int = (v: string | undefined, def: number) => {
    const n = parseInt(v ?? '', 10);
    return Number.isFinite(n) ? n : def;
};

const ENV = {
    SUPPRESS_RESPONSE_ERROR_MESSAGES: process.env.SUPPRESS_RESPONSE_ERROR_MESSAGES === 'true',
    SERVER_UNDER_MAINTENANCE: process.env.SERVER_UNDER_MAINTENANCE === 'true',
    SESSION_MAX_AGE_DAYS: int(process.env.SESSION_MAX_AGE_DAYS, 180),
    /** auto (padrão): cookie Secure quando o acesso é por HTTPS (x-forwarded-proto). true/false forçam. */
    COOKIE_SECURE: (process.env.COOKIE_SECURE ?? 'auto').toLowerCase() as 'auto' | 'true' | 'false',
    GO2RTC_API_PORT: int(process.env.GO2RTC_API_PORT, 1984),
    GO2RTC_RTSP_PORT: int(process.env.GO2RTC_RTSP_PORT, 8554),
    /** procurar câmeras: sub-redes extras para varrer (ex.: 192.168.10.0/24), além das da própria máquina */
    DISCOVERY_SUBNETS: (process.env.NVR_DISCOVERY_SUBNETS ?? '').split(',').map(s => s.trim()).filter(Boolean),
};

export default ENV;

export const go2rtcApi = (p: string) => `http://127.0.0.1:${ENV.GO2RTC_API_PORT}${p}`;
