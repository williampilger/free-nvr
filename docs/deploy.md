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

## Servidor do autor (sony)

Infra em `infrastructure/sony` (nginx + Cloudflare Tunnel `pilgerdev`). Porta **26010**.

1. Clonar e configurar:
   ```bash
   cd ~/github/williampilger && git clone git@github.com:williampilger/free-nvr.git && cd free-nvr
   cp .env.sample .env
   ```
   No `.env`: `PORT=26010`, `NVR_BIND=127.0.0.1`, `NVR_RECORDINGS_DIR=<disco grande>`, `NVR_BACKUPS_DIR=<pasta fora do repo>`, `PUID`/`PGID` (`id -u` / `id -g`), `GOOGLE_CHAT_WEBHOOK` se quiser avisos.
2. Subir: `npm run deploy:sony` (= `docker compose up -d --build`). Conferir: `docker compose ps` e `curl -s 127.0.0.1:26010/api/health`.
3. **Primeiro acesso logo em seguida**, pela LAN (`ssh -L 26010:127.0.0.1:26010 sony` e `http://localhost:26010`) antes de abrir o domínio.
4. nginx (`/etc/nginx/sites-available/pilgerdev`), no padrão dos outros blocos:
   ```nginx
   server {
     listen 80;
     server_name pa2-cameras.pilger.dev.br;
     client_max_body_size 10M;             # restaurar backup

     location / {
       proxy_pass http://127.0.0.1:26010;   # free-nvr (Docker, network_mode: host): gateway -> Next / go2rtc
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
   (o `map $http_upgrade $connection_upgrade` precisa existir uma vez no `http {}`; se não houver, acrescente o do exemplo acima no topo do arquivo). `sudo nginx -t && sudo systemctl reload nginx`.
5. DNS: `cloudflared tunnel route dns pilgerdev pa2-cameras.pilger.dev.br`.
6. Atualizar depois: `npm run redeploy:sony`.

> ⚠️ **Nome com `_`** (ex.: `pa2_cameras`): sublinhado não é válido em nome de host (RFC 952/1123). Certificados novos não podem ser emitidos para ele, e navegadores, proxies e o próprio Cloudflare tratam de jeitos diferentes. Use hífen (`pa2-cameras`).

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
