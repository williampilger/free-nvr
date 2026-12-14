# Diretrizes de código - Free NVR

Segue o padrão dos sistemas do autor (base: **webcast** / **afiliados**): stack, `route()`, CSP com nonce, códigos de erro, PWA e CHANGELOG. Os ajustes deste projeto estão listados ao final.

## Regra de ouro: cada casa é um servidor

- **Tudo pela tela.** Câmera, usuário, gravação, retenção e backup se configuram no navegador. O `.env` é só para o que é da máquina (portas, pastas, fuso) e, opcionalmente, para **travar** um ajuste (`NVR_<AJUSTE>`, `packages/shared/src/settings.ts`).
- **Sobe sem nada além do Docker.** Sem servidor de banco (SQLite), sem serviço externo, sem conta em lugar nenhum. O `.env` é opcional.
- **Fechado por padrão.** Sem login, nada de imagem. A API do go2rtc nunca sai do 127.0.0.1.
- **Linguagem de quem usa.** Mensagens e telas para quem não é técnico ("Sem imagem da câmera", não "ECONNREFUSED").

## Geral

- **Identificadores em inglês**, **comentários e mensagens em PT-BR**. JSDoc acima de cada rota, com marcadores:
  - `🔓` público
  - `🔐` usuário logado (`🔐 admin` = só administrador)
  - `⚠️` atenção
- Cabeçalho dos arquivos (alterações posteriores entram abaixo, como linhas datadas):
  ```ts
  /**
   * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
   * by: will.i.am                   |  github.com/williampilger
   *
   * AAAA.MM.DD - descrição
   */
  ```
- **Códigos de erro e log** são timestamps `YYMMDDHHmmss` de quando a linha foi escrita. O mesmo código vai na resposta e no `LogSystem` (níveis em [1-LogLevels.md](1-LogLevels.md)).
- **Commits** direto na `main`, mensagens curtas em PT-BR. Toda mudança visível ao usuário entra no [CHANGELOG](../CHANGELOG.md) no mesmo commit.

## Pacotes

| Pacote | Roda em | Conteúdo |
|---|---|---|
| `@nvr/shared` | browser e Node | zod, enums, ajustes, modelos de câmera (`presets.ts`), formatação, tipos da API |
| `@nvr/db` | Node | Prisma 7 + SQLite, pastas, ajustes, backup, scripts `user-*` |
| `@nvr/recorder` | Node + ffmpeg | gravação, índice, movimento, limpeza, backup automático, configuração do go2rtc |
| `@nvr/web` | Next 16 + `gateway.mjs` | telas, API, autorização do ao vivo |

- Os pacotes exportam TypeScript direto. A web compila via `transpilePackages`; o recorder roda com `tsx`.
- `shared` **não** importa nada de Node nem do Prisma: roda no navegador.
- **Web e recorder só conversam pelo banco** (`_configRev`, `CameraStatus`, `_recorder`, `_disk`). Ver [arquitetura.md](arquitetura.md).

## Back-end (route handlers do Next)

- Toda rota passa por `route(opts, handler)` (`lib/authenticate.ts`). `auth`: `'user'` (padrão), `'admin'`, `'optional'`, `'none'`.
- O wrapper já: valida o `Origin` das escritas; transforma `ZodError` em 422 e erros do Prisma em 404/409; loga com `reqId`; esconde mensagens internas com `SUPPRESS_RESPONSE_ERROR_MESSAGES`.
- **Rotas finas**: `zodSchema_*.parse(await req.json())`, uma chamada a `server/*` e o retorno.
- Erros: `GenericError` / `AuthError` / `ForbiddenError` / `NotFoundError` / `InputError` / `InconsistencyError` (`lib/errors.ts`), com código.
- **404 para o que a pessoa não pode ver** (câmera de outro usuário, gravação, evento, ao vivo).
- Senha de câmera só sai da API para administrador (detalhes da câmera) e nunca vai para log (`redactUrl`).

## Banco (Prisma 7 + SQLite)

- `packages/db/prisma/schema.prisma`, nomes de tabela/coluna em `snake_case` (`@@map`/`@map`).
- Migrations: `npm run db:migrate -- --name <nome>` (dev). Em produção o serviço `init` roda `migrate deploy`.
- WAL + `busy_timeout` (`dbReady()`): dois processos escrevem ao mesmo tempo.
- Ajustes da tela em `Setting` (JSON); chaves internas começam com `_` e não aparecem na tela.

## Web (Next)

- Telas em `src/views/<Nome>/index.tsx`; `src/app/**/page.tsx` só importa a view.
- **`NVR_BASE_PATH`**: `<Link>`, `router` e `redirect()` já colocam o caminho. URL crua (fetch, `src` de imagem/vídeo, download, WebSocket, service worker, manifesto) passa por `withBase()` (`src/lib/basePath.ts`); `urls` do `src/api` já faz isso.
- Chamadas à API só por `src/api/index.ts` (`basicFetch` nunca lança: `{ success, data | msg }`).
- Cores só pelos tokens do `globals.css`. Ícones `react-icons/md`. Avisos `react-toastify`.
- Mobile primeiro: tudo precisa funcionar no celular (barra de abas embaixo) e no computador.
- PWA: `public/sw.js` escrito à mão (não guarda nada de `/api` nem `/live`). Mudou o sw.js: suba o `SW_VERSION`.
- O player do ao vivo (`src/live/video-rtc.js`) é o do go2rtc **sem alterações**: atualize junto com `GO2RTC_VERSION`.

## Ajustes conscientes em relação às referências

| Referência (webcast/afiliados) | Aqui | Por quê |
|---|---|---|
| Postgres compartilhado do servidor | SQLite no volume | cada casa sobe sem servidor de banco |
| Domínio fixo, HTTPS sempre, HSTS | acesso por IP (http) ou domínio (https); sem HSTS; cookie `Secure` automático | cada casa acessa como puder |
| `next start` direto | `gateway.mjs` na frente do Next | o ao vivo (WebSocket do go2rtc) precisa de login, e o Next não faz proxy de WebSocket |
| Profile `prod` no compose | sem profile | é o único jeito de rodar |
| Backup pelo `backup.sh` do servidor | backup próprio (JSON) | é público: cada casa precisa do seu, sem o script do autor |
| Usuário desativado | usuário pode ser removido de vez | não há dados ligados ao usuário além das sessões |
| Container como `node` | entrypoint como root acerta as pastas e troca para `PUID:PGID` | as pastas são da máquina de quem instala |

---

By: **will.i.am** | github.com/williampilger
