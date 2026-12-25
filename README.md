# Free NVR

> **EN:** Free, self-hosted NVR (network video recorder) for your home or small business. Add any IP/Wi-Fi camera (RTSP, ONVIF, Intelbras/Dahua, Hikvision, Tapo, Reolink, XMEye/iCSee, Yoosee, MJPEG, USB...) from the browser, watch live, record continuously or on motion, and browse the recordings on a timeline. Runs with Docker on any Linux box (PC, mini-PC, Raspberry Pi 4/5). Installable as an app (PWA) on phones and computers. UI in Brazilian Portuguese.
>
> **Quick start (x86-64, prebuilt images):** `git clone https://github.com/williampilger/free-nvr.git && cd free-nvr && cp .env.sample .env && echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.imagens.yml' >> .env && docker compose up -d`, then open `http://<machine-ip>:3080` **right away** and create the administrator. On ARM64 (Raspberry Pi), build locally instead: skip the `echo` and run `docker compose up -d --build`.

Gravador de câmeras (NVR) **gratuito e seu**: cada casa roda o próprio servidor, as imagens não saem de lá e não tem mensalidade nem nuvem de terceiros.

- **Qualquer câmera, pela tela:** escolha o modelo (ONVIF, Intelbras/Dahua, Hikvision, EZVIZ, Tapo, Reolink, XMEye/iCSee, Yoosee, Foscam, Axis, RTSP, MJPEG, USB ou um endereço qualquer), preencha IP, usuário e senha, **Testar conexão**, salvar. Tem também **Procurar na rede**.
- **Ao vivo** em grade ou em tela cheia, com pouco atraso (WebRTC na rede da casa; pela internet, MSE/HLS).
- **Gravação contínua** ou **só com movimento** (com alguns segundos antes e depois), por câmera. Arquivos MP4 comuns, de 1 minuto, abrem em qualquer player.
- **Linha do tempo** por dia, com os trechos de movimento marcados, e lista de **eventos** com foto.
- **Limpeza automática:** apaga o mais antigo por idade (padrão 30 dias) ou quando o disco passa do limite (padrão 90%).
- **Usuários** administrador e visualizador, cada um com as câmeras que pode ver. "Aparelhos conectados" (na conta) para encerrar sessões.
- **Instalável (PWA)** no celular e no computador. Funciona bem nos dois.
- **Tudo configurado pelo navegador**, inclusive o primeiro acesso. O `.env` é opcional (portas, pastas e, se quiser, travar algum ajuste).
- **Backup da configuração** (câmeras, usuários, ajustes) automático todo dia, e restauração pela tela.

## Instalação

Precisa de uma máquina Linux ligada o tempo todo, com **Docker** e **Docker Compose 2.24 ou mais novo** ([instalar](https://docs.docker.com/engine/install/); confira com `docker compose version`).

| | Imagens prontas | Compilar na máquina |
|---|---|---|
| Para quem | PC ou mini-PC comum (x86-64) | Raspberry Pi e outros ARM64, `NVR_BASE_PATH` ou código alterado |
| Primeira subida | só baixa | demora mais e usa bastante RAM durante o build |

**1. Baixe o projeto** (nos dois casos):

```bash
git clone https://github.com/williampilger/free-nvr.git
cd free-nvr
cp .env.sample .env    # veja as pastas (principalmente NVR_RECORDINGS_DIR) e a porta
```

**2a. Com imagens prontas (x86-64):**

```bash
echo 'COMPOSE_FILE=docker-compose.yml:docker-compose.imagens.yml' >> .env
docker compose up -d
```

**2b. Ou compilando na máquina:**

```bash
docker compose up -d --build
```

**3.** Abra `http://<ip-da-máquina>:3080` e faça o **primeiro acesso** (cria o administrador).

> ⚠️ **Faça o primeiro acesso logo depois de subir.** Enquanto não houver usuário, qualquer pessoa na rede consegue criar o administrador.

### Atualizar

| Instalação | Comando |
|---|---|
| Imagens prontas | `git pull && docker compose pull && docker compose up -d` |
| Compilando | `git pull && docker compose up -d --build` (ou `npm run update`) |

As gravações e a configuração ficam nas pastas do `.env`, fora dos containers. A gravação para por alguns segundos durante a troca. Antes de atualizar, vale baixar um backup em Configurar › Backup.

**Fixar uma versão** (imagens prontas): ponha `NVR_TAG=raiz-<commit completo>` no `.env` e rode `docker compose up -d`. Sem isso, vale a `latest`. Voltar para uma versão antiga não desfaz mudanças já feitas no banco.

**Trocar de um jeito para o outro:** ponha ou tire a linha `COMPOSE_FILE` do `.env` e suba de novo com o comando correspondente. Os dados continuam os mesmos.

### Comandos do dia a dia

```bash
docker compose ps                    # o que está rodando (web e go2rtc devem ficar "healthy")
docker compose logs -f --tail=200    # logs (ou só um serviço: ... logs -f recorder)
docker compose restart               # reiniciar
docker compose down                  # parar (não apaga gravações nem configuração)
```

**Não abriu?** Veja os logs. As causas mais comuns são porta já em uso (mude `PORT` no `.env`) e firewall da máquina bloqueando a 3080.

**`init` falhou com "database is locked"?** Acontece ao repetir `docker compose up -d` sem nada novo para atualizar, com o sistema já no ar. Ele continua funcionando. Se quiser reiniciar tudo (sem perder dados), `docker compose down && docker compose up -d`.

### Pastas

| Variável | Padrão | O que guarda |
|---|---|---|
| `NVR_DATA_DIR` | `./data` | banco de dados (SQLite) e configuração do go2rtc |
| `NVR_RECORDINGS_DIR` | `./data/recordings` | gravações e fotos dos eventos: **aponte para o disco grande** |
| `NVR_BACKUPS_DIR` | `./data/backups` | backups da configuração: de preferência outro disco ou uma pasta sincronizada |

### Acesso de fora de casa

O jeito mais simples e seguro é uma **VPN** (ex.: [Tailscale](https://tailscale.com/)): o celular acessa como se estivesse em casa, com WebRTC.

Também dá para publicar num domínio com HTTPS (proxy reverso: nginx, Caddy, Cloudflare Tunnel...). O proxy precisa repassar **WebSocket** (o ao vivo usa `/live/api/ws`). Coloque `NVR_BIND=127.0.0.1` no `.env` se só o proxy for acessar. Para dividir o domínio com outros apps, `NVR_BASE_PATH=/cameras` põe o sistema em `https://seu.dominio/cameras` (e o `http://ip:porta` continua funcionando); isso exige **compilar na máquina**, porque as imagens prontas são da raiz. Exemplos em [docs/deploy.md](docs/deploy.md).

### Instalar como app (PWA)

O navegador só instala com **HTTPS** (ou em `localhost`). Pelo IP da rede (`http://192.168...`) o sistema funciona normalmente, só não aparece o "Instalar". No iPhone: Safari › Compartilhar › Adicionar à Tela de Início.

### Câmeras

- Prefira cadastrar a **transmissão secundária** (resolução menor): o ao vivo em grade e a detecção de movimento usam ela, e o servidor trabalha bem menos.
- **H.265 (HEVC):** grava normalmente, mas nem todo navegador mostra H.265 (ao vivo e nas gravações). Se a imagem não aparecer, mude a câmera para H.264 (no app/página dela); a transmissão secundária costuma ser H.264. Para as gravações, há também **Converter para H.264** (usa bastante CPU).
- **Câmera USB:** descomente `devices` do serviço `go2rtc` no `docker-compose.yml`.
- Casos avançados do motor de vídeo ([go2rtc](https://github.com/AlexxIT/go2rtc)): `NVR_DATA_DIR/go2rtc/custom.yaml`.

### Esqueci a senha

```bash
npm run nvr:user -- user-list.ts
npm run nvr:user -- user-reset.ts <login> <nova-senha>
```

(precisa do Node na máquina; sem ele: `docker compose run --rm --no-deps init sh -c "cd /app/packages/db && ../../node_modules/.bin/tsx scripts/user-reset.ts <login> <nova-senha>"`)

### Backup

- **Configuração** (câmeras com as senhas delas, usuários, ajustes): automática todo dia (padrão 3h, mantém 14) em `NVR_BACKUPS_DIR`, e manual em Configurar › Backup. Restaurar: na tela do primeiro acesso (instalação nova) ou em Configurar › Backup.
- ⚠️ O arquivo de backup tem as **senhas das câmeras** e os hashes das senhas dos usuários: guarde-o como guardaria uma senha.
- **Gravações não entram no backup** (são grandes demais). Se quiser cópia delas, copie a pasta `NVR_RECORDINGS_DIR`.

## Stack

| Parte | O que é |
|---|---|
| `apps/web` | Next.js 16 (App Router) + React 19 + Tailwind 4: telas, API e o `gateway.mjs` (porta pública, login do ao vivo) |
| `apps/recorder` | Node + ffmpeg: grava, detecta movimento, limpa, faz o backup automático |
| `packages/db` | Prisma 7 + SQLite (`better-sqlite3`): sem servidor de banco |
| `packages/shared` | zod, tipos, modelos de câmera |
| go2rtc | [AlexxIT/go2rtc](https://github.com/AlexxIT/go2rtc) (MIT): conecta nas câmeras e entrega o ao vivo |

## Desenvolvimento

```bash
npm install
cp .env.sample .env
npm run db:generate && npm run db:migrate:deploy
npm run dev:go2rtc     # terminal 1 (Docker)
npm run dev:recorder   # terminal 2
npm run dev            # terminal 3 -> http://localhost:3080
```

Antes de subir: `npm run lint && npm run typecheck && npm test && npm run build`.

## Documentação

| Arquivo | Assunto |
|---|---|
| [docs/arquitetura.md](docs/arquitetura.md) | como as peças conversam, gravação, movimento, limpeza |
| [docs/deploy.md](docs/deploy.md) | instalação, proxy com HTTPS, exemplo do servidor do autor |
| [docs/seguranca.md](docs/seguranca.md) | login, sessões, o que fica exposto, recomendações |
| [docs/0-Diretrizes.md](docs/0-Diretrizes.md) | padrões de código |
| [docs/1-LogLevels.md](docs/1-LogLevels.md) | níveis de log |
| [CHANGELOG.md](CHANGELOG.md) | mudanças |

## Licença

[MIT](LICENSE). Inclui o player `video-rtc.js` do go2rtc (MIT, © Alexey Khit).

---

By: **will.i.am** | github.com/williampilger
