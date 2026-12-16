/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Pastas do sistema (somente Node)
 *
 *  - NVR_DATA_DIR        : banco (db/nvr.db) e configuração do go2rtc (go2rtc/go2rtc.yaml). Container: /data
 *  - NVR_RECORDINGS_DIR  : gravações (<câmera>/<AAAA-MM-DD>/<HH-MM-SS>.mp4, UTC) e fotos dos eventos. Container: /recordings
 *  - NVR_BACKUPS_DIR     : backups da configuração. Container: /backups
 * Caminho relativo (dev) é resolvido a partir da raiz do repositório.
 */
import fs from 'node:fs';
import path from 'node:path';

let root: string | undefined;

/** raiz do monorepo (a pasta cujo package.json se chama "free-nvr"); fallback: pasta atual */
export function repoRoot(): string {
    if (root) return root;
    let dir = process.cwd();
    for (let i = 0; i < 8; i++) {
        try {
            const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: string };
            if (pkg.name === 'free-nvr') return (root = dir);
        } catch { /* sem package.json aqui: sobe */ }
        const up = path.dirname(dir);
        if (up === dir) break;
        dir = up;
    }
    return (root = process.cwd());
}

const resolveDir = (v: string | undefined, def: string) => {
    const p = (v ?? '').trim() || def;
    return path.isAbsolute(p) ? p : path.resolve(repoRoot(), p);
};

export const dataDir = () => resolveDir(process.env.NVR_DATA_DIR, 'data');
export const recordingsDir = () => resolveDir(process.env.NVR_RECORDINGS_DIR, path.join(dataDir(), 'recordings'));
export const backupsDir = () => resolveDir(process.env.NVR_BACKUPS_DIR, path.join(dataDir(), 'backups'));
export const go2rtcDir = () => path.join(dataDir(), 'go2rtc');
/** 2026.12.16 - exportações prontas para baixar (MP4/ZIP). Somem sozinhas depois de um tempo (recorder) */
export const exportsDir = () => path.join(dataDir(), 'exports');
export const dbFile = () => path.join(dataDir(), 'db', 'nvr.db');
export const databaseUrl = () => `file:${dbFile()}`;

export function ensureDirs() {
    for (const d of [path.dirname(dbFile()), go2rtcDir(), recordingsDir(), backupsDir(), exportsDir()]) fs.mkdirSync(d, { recursive: true });
}
