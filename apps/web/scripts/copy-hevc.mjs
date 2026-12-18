/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Copia o decodificador H.265 (@hevcjs/core, MIT) para public/hevc/vendor (roda antes do dev e do build)
 *
 * O worker (public/hevc/worker.js) importa só o decodificador: o ponto de entrada "decoder" do pacote e os arquivos
 * que ele importa, mais a cola do Emscripten e o .wasm. A cola não é módulo ES: ganha um `export default` no fim.
 * A pasta vendor é gerada (fica fora do git): trocar de versão = atualizar o pacote no package.json.
 */
import fs from 'node:fs';
import path from 'node:path';
const web = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
/** node_modules/@hevcjs/core subindo a partir de apps/web (o pacote não exporta o package.json) */
function findPkg() {
    for (let d = web; ; d = path.dirname(d)) {
        const p = path.join(d, 'node_modules', '@hevcjs', 'core');
        if (fs.existsSync(path.join(p, 'package.json'))) return p;
        if (path.dirname(d) === d) throw new Error('@hevcjs/core não instalado: rode npm install');
    }
}
const pkgDir = findPkg();
const dist = path.join(pkgDir, 'dist');
const out = path.join(web, 'public', 'hevc', 'vendor');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// decoder-entry.js e o que ele importa (relativo, transitivo)
const seen = new Set();
const copyJs = (name, as = name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const src = fs.readFileSync(path.join(dist, name), 'utf8');
    fs.writeFileSync(path.join(out, as), src.replace(/\n\/\/# sourceMappingURL=.*$/m, ''));
    for (const m of src.matchAll(/from\s+["']\.\/([^"']+\.js)["']/g)) copyJs(m[1]);
};
copyJs('decoder-entry.js', 'decoder.js');

const glue = fs.readFileSync(path.join(pkgDir, 'wasm', 'hevc-decode.js'), 'utf8');
if (!glue.includes('var HEVCDecoderModule')) throw new Error('@hevcjs/core: a cola do WASM mudou de formato (HEVCDecoderModule não encontrado)');
fs.writeFileSync(path.join(out, 'hevc-decode.glue.js'), `${glue}\nexport default HEVCDecoderModule;\n`);
fs.copyFileSync(path.join(pkgDir, 'wasm', 'hevc-decode.wasm'), path.join(out, 'hevc-decode.wasm'));
const lic = ['LICENSE', 'LICENSE.md'].map(f => path.join(pkgDir, f)).find(f => fs.existsSync(f));
if (lic) fs.copyFileSync(lic, path.join(out, 'LICENSE'));

const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
console.log(`[copy-hevc] @hevcjs/core ${version} -> public/hevc/vendor (${fs.readdirSync(out).join(', ')})`);
