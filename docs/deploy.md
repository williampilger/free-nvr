# Deploy

## Qualquer máquina (o normal)

```bash
git clone https://github.com/williampilger/free-nvr.git && cd free-nvr
cp .env.sample .env      # opcional
docker compose up -d --build
```

- Primeiro acesso em `http://<ip>:3080`, **logo em seguida**.
- Atualizar: `git pull && docker compose up -d --build`. Logs: `docker compose logs -f --tail=200` (ou só um serviço: `... logs -f recorder`).
- Portas usadas na máquina (rede do host): `PORT` (3080) e `PORT+1` (Next interno, 127.0.0.1), `1984` e `8554` (go2rtc, 127.0.0.1), `8555` (WebRTC, aberta). Conflito com outra coisa? Mude no `.env` (`ss -ltnup` mostra o que já está em uso).
- Requisitos: qualquer Linux com Docker (x86-64 ou ARM64). Gravando sem converter (o padrão), a CPU quase não trabalha: um Raspberry Pi 4 dá conta de várias câmeras. O que pesa é a detecção de movimento (use a transmissão secundária) e o **Converter para H.264**.
- Disco: H.264 1080p a ~2 Mbit/s ≈ **21 GB por câmera por dia** gravando o tempo todo. Ajuste a retenção em Configurar.

## Proxy reverso com HTTPS

Necessário para instalar o app (PWA) fora do `localhost` e para acessar de fora sem VPN.

- No `.env`: `NVR_BIND=127.0.0.1` (só o proxy acessa). Proxy em outra máquina: deixe `0.0.0.0` e ponha o IP dela em `NVR_TRUSTED_PROXIES`.
- O proxy precisa: **WebSocket** (`/live/api/ws`), sem buffer, timeouts longos (o ao vivo fica aberto por horas), e repassar `Host` e `X-Forwarded-Proto`.

nginx:

```nginx
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
  listen 80;
  server_name cameras.exemplo.com;
  client_max_body_size 10M;               # restaurar backup (JSON)

  location / {
    proxy_pass http://127.0.0.1:3080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_buffering off;
    proxy_read_timeout 1d;
    proxy_send_timeout 1d;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;   # atrás do Cloudflare: $http_x_forwarded_proto
  }
}
```

Caddy: `cameras.exemplo.com { reverse_proxy 127.0.0.1:3080 }` (já faz tudo isso e o HTTPS).

⚠️ **Túneis (Cloudflare Tunnel e afins) não passam WebRTC** (UDP): de fora, o ao vivo vai por MSE (WebSocket), com um pouco mais de atraso. Na rede de casa ou pela VPN, WebRTC normal. Confira também os termos do serviço de túnel/CDN para tráfego de vídeo.

## Num caminho do domínio (vários apps no mesmo endereço)

Com `NVR_BASE_PATH=/cameras` no `.env` o sistema fica em `https://intranet.exemplo.com/cameras`, e continua respondendo
no `http://ip:porta` (que leva para `/cameras`). É usado no **build**: mudou, `docker compose up -d --build`.

nginx (o gateway espera o caminho inteiro: `proxy_pass` **sem** caminho no fim):

```nginx
location ~ ^/cameras(/|$) {
  proxy_pass http://127.0.0.1:3080;
  # ... os mesmos proxy_set_header / timeouts do exemplo acima
}
```

⚠️ Apps no mesmo domínio são o **mesmo site** para o navegador: o cookie do Free NVR fica em `Path=/cameras`, mas uma
falha de segurança em outro app do mesmo domínio consegue usar o login daqui. Junte só apps em que você confia (os seus).

## Servidor do autor (sony)

Infra em `infrastructure/sony` (nginx + Cloudflare Tunnel `pilgerdev`). Endereço **`https://intranet.pilger.dev.br/cameras`**
(o `intranet.` reúne os apps particulares, cada um no seu caminho), porta **26010**, também em `http://sony:26010` na
LAN/Tailscale (com WebRTC).

1. Clonar e configurar:
   ```bash
   cd ~/github/williampilger && git clone git@github.com:williampilger/free-nvr.git && cd free-nvr
   cp .env.sample .env && nano .env
   ```
   No `.env`: `PORT=26010`, `NVR_BASE_PATH=/cameras`, `NVR_BIND=0.0.0.0` (IP:porta na LAN/Tailscale; `127.0.0.1` = só pelo
   domínio), `NVR_RECORDINGS_DIR=<disco com espaço>`, `NVR_BACKUPS_DIR=<pasta fora do repo>`, `PUID`/`PGID` (`id -u` / `id -g`),
   `GOOGLE_CHAT_WEBHOOK` se quiser avisos.
2. Subir: `npm run deploy:sony` (= `docker compose up -d --build`; o primeiro build demora). Conferir: `docker compose ps`
   (web e go2rtc `healthy`) e `curl -sL 127.0.0.1:26010/api/health`.
3. **Primeiro acesso logo em seguida**: `http://sony:26010` (LAN/Tailscale).
4. nginx (`/etc/nginx/sites-available/pilgerdev`): o `map` uma vez no arquivo e o `server` do `intranet`:
   ```nginx
   map $http_upgrade $connection_upgrade {
     default upgrade;
     ''      close;
   }
   server {
     listen 80;
     server_name intranet.pilger.dev.br;
     client_max_body_size 10M;                   # restaurar backup (JSON)

     location = / { return 404; }                # (um dia: índice dos apps particulares)

     # free-nvr: gateway (Docker, network_mode: host) -> Next / go2rtc. Caminho inteiro, sem barra no proxy_pass.
     location ~ ^/cameras(/|$) {
       proxy_pass http://127.0.0.1:26010;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;   # ao vivo: WebSocket
       proxy_set_header Connection $connection_upgrade;
       proxy_buffering off;
       proxy_read_timeout 1d;
       proxy_send_timeout 1d;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $http_cf_connecting_ip;
       proxy_set_header X-Forwarded-For $http_cf_connecting_ip;
       proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
     }
   }
   ```
   `sudo nginx -t && sudo systemctl reload nginx`.
5. DNS: `cloudflared tunnel route dns pilgerdev intranet.pilger.dev.br`.
6. Atualizar depois: `npm run redeploy:sony`.

Próximo app particular: outro `location ~ ^/<nome>(/|$)` no mesmo `server` (com o app configurado para viver nesse caminho).

### Backup no sony

**Fora do `backup.sh`** dos apps públicos, de propósito: este sistema faz o próprio.

- Configuração: automática (Configurar › Backup) em `NVR_BACKUPS_DIR`. Aponte para uma pasta que já vá para outro disco/nuvem, ou copie de lá.
- Banco "a quente" (opcional, além do JSON): `sqlite3 <NVR_DATA_DIR>/db/nvr.db ".backup '/destino/nvr.db'"`.
- Gravações: não entram (são descartáveis pela retenção). Se quiser, `rsync` da pasta `NVR_RECORDINGS_DIR`.

## Restaurar em outra máquina

1. Instalação nova (passos acima), **sem** fazer o primeiro acesso.
2. Na tela do primeiro acesso: **Restaurar um backup** › escolher o `nvr-config-*.json`.
3. Entrar com um usuário do backup. As câmeras voltam com as senhas. As gravações antigas **não** voltam para a linha do tempo (o backup não tem o índice delas); os arquivos MP4 continuam abrindo em qualquer player.

---

By: **will.i.am** | github.com/williampilger
