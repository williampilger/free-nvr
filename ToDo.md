# ToDo

## Deploy
- [ ] Primeiro deploy no sony (porta 26010), seguindo [docs/deploy.md](docs/deploy.md)
  - [x] endereço: `intranet.pilger.dev.br/cameras` (`NVR_BASE_PATH`), e `sony:26010` na LAN/Tailscale
  - [ ] `.env`: `PORT=26010`, `NVR_BASE_PATH=/cameras`, `NVR_BIND=0.0.0.0`, pastas de gravação e backup
  - [ ] nginx (WebSocket, sem buffer, timeout longo) + `cloudflared tunnel route dns pilgerdev <domínio>`
  - [ ] backup da configuração numa pasta que vá para outro disco (fora do `backup.sh`)
- [ ] Testar com câmeras de verdade: Intelbras/Dahua, XMeye, Tapo, uma ONVIF genérica, uma H.265
- [ ] Testar no celular (Android e iPhone) e instalar o PWA
- [x] CI (`.github/workflows/ci.yml`): lint, typecheck, test, build e publicação das imagens no GHCR (x86-64)
- [ ] Depois do 1º push com publicação: deixar `free-nvr-web` e `free-nvr-app` **públicos** no GitHub (Packages › Package settings) e testar o README numa máquina sem login
- [ ] Imagens prontas também para ARM64

## Funcionalidades
- [ ] Zonas/máscaras de movimento (desenhar na imagem)
- [ ] Notificações de movimento (Web Push no PWA, Telegram)
- [ ] PTZ (mover câmeras motorizadas) via ONVIF
- [ ] Detecção de pessoas/veículos (IA local, opcional)
- [x] Assistir várias câmeras sincronizadas na gravação (até 4)
- [x] Exportar um intervalo (juntar vários trechos num arquivo)
- [ ] Backup criptografado (senha) e envio para outro lugar (S3, rclone)
- [ ] Aceleração de hardware configurável pela tela
- [ ] Inglês na interface (i18n)
- [ ] Re-indexar gravações antigas copiadas de outra máquina
