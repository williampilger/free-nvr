/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Baixa o modelo da IA (models.json) e confere o sha256. Uso: node scripts/fetch-model.mjs [pasta]
 *
 * Roda na build do Docker (o modelo vai dentro da imagem) e no `npm run models` para rodar fora do Docker.
 * Sem dependências: o estágio do Docker que roda isto não tem node_modules.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const { detector } = JSON.parse(fs.readFileSync(path.join(here, '..', 'models.json'), 'utf8'));
const dir = path.resolve(process.argv[2] || path.join(here, '..', 'models'));
const file = path.join(dir, detector.file);

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
if (fs.existsSync(file) && sha(fs.readFileSync(file)) === detector.sha256) {
    console.log(`[models] ${detector.file} já está em ${dir}`);
    process.exit(0);
}
fs.mkdirSync(dir, { recursive: true });
console.log(`[models] baixando ${detector.name} de ${detector.url}`);
const r = await fetch(detector.url, { redirect: 'follow' });
if (!r.ok) throw new Error(`download do modelo: HTTP ${r.status}`);
const buf = Buffer.from(await r.arrayBuffer());
if (sha(buf) !== detector.sha256) throw new Error(`modelo com sha256 diferente do esperado (${sha(buf)}): download corrompido ou arquivo trocado`);
fs.writeFileSync(`${file}.tmp`, buf);
fs.renameSync(`${file}.tmp`, file);
console.log(`[models] ${detector.file} ok (${(buf.length / 1e6).toFixed(1)} MB) em ${dir}`);
