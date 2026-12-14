/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Dev: sobe o go2rtc (Docker, rede do host) com a mesma pasta de configuração do `npm run dev:recorder`.
 *   npm run dev:go2rtc
 * O recorder reescreve o go2rtc.yaml e aplica as câmeras pela API: a ordem de subir não importa.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* .env é opcional */ }

const dataDir = path.resolve(root, process.env.NVR_DATA_DIR || 'data');
const dir = path.join(dataDir, 'go2rtc');
fs.mkdirSync(dir, { recursive: true });
for (const f of ['go2rtc.yaml', 'custom.yaml']) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) continue;
    // só o mínimo seguro (tudo em 127.0.0.1) até o recorder escrever o de verdade
    const api = process.env.GO2RTC_API_PORT || 1984, rtsp = process.env.GO2RTC_RTSP_PORT || 8554;
    fs.writeFileSync(p, f === 'custom.yaml' ? '' : `api:\n  listen: "127.0.0.1:${api}"\nrtsp:\n  listen: "127.0.0.1:${rtsp}"\n`, { mode: 0o600 });
}

const version = process.env.GO2RTC_VERSION || '1.10.0';
const args = [
    'run', '--rm', '--name', 'free-nvr-go2rtc-dev', '--network', 'host',
    '--user', `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
    '-v', `${dir}:/config`,
    `alexxit/go2rtc:${version}`,
    'go2rtc', '-config', '/config/go2rtc.yaml', '-config', '/config/custom.yaml',
];
console.log(`go2rtc ${version} | config: ${dir}`);
const p = spawn('docker', args, { stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => p.kill(sig));
p.on('exit', code => process.exit(code ?? 0));
