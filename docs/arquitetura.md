# Arquitetura

```
                 navegador / app (PWA)
                         │  http(s) :PORT
                         ▼
┌──────────────── web (container) ─────────────────┐
│ gateway.mjs ── /live/api/* ── confere o login ───┼──► go2rtc :1984 (127.0.0.1)
│      │                                           │
│      └── resto ──► Next.js (127.0.0.1:PORT+1)    │
│                    telas + API ──► SQLite        │
└──────────────────────────────────────────────────┘
                                                        go2rtc ◄── câmeras (RTSP, ONVIF, DVRIP, Tapo, HTTP, USB...)
┌─────────────── recorder (container) ─────────────┐      │
│ lê o banco (2 s) ──► escreve go2rtc.yaml + API ──┼──────┘
│ ffmpeg (gravação) ◄── rtsp://127.0.0.1:8554/camN │
│ ffmpeg (movimento) ◄── .../camN_sub              │
│ índice, eventos, limpeza, backup ──► SQLite      │
└──────────────────────────────────────────────────┘
```

Todos com `network_mode: host`. Só ficam abertas na rede: **PORT** (web, padrão 3080) e **GO2RTC_WEBRTC_PORT** (8555, mídia WebRTC).

## Peças

| Peça | Papel |
|---|---|
| `init` | `prisma migrate deploy` + escreve o `go2rtc.yaml`. Roda e sai antes dos outros. |
| `go2rtc` | Única conexão com cada câmera. Reparte a imagem: ao vivo (WebRTC/MSE/HLS), gravação e movimento (RTSP local). |
| `recorder` | Dono da configuração do go2rtc. Grava, indexa, detecta movimento, limpa, faz o backup automático. |
| `web` | `gateway.mjs` (porta pública, Node puro) + Next standalone (telas e API). |

## Banco (SQLite, `NVR_DATA_DIR/db/nvr.db`)

- WAL + `busy_timeout`: web e recorder escrevem ao mesmo tempo sem travar.
- `Setting` guarda os ajustes da tela e, com chave começando em `_`, o estado interno (`_configRev`, `_recorder`, `_disk`, `_lastAutoBackup`).
- **A web nunca fala com o recorder diretamente.** Ela grava no banco e incrementa `_configRev`; o recorder confere a cada 2 s e aplica. A situação das câmeras volta pelo banco (`CameraStatus`, a cada 5 s, ou quando muda).
- `PtzState` (2026.12.21): posição e quem está mexendo na câmera que gira; escrito pela web (joystick) e pelo recorder (seguir, volta automática). Ver PTZ abaixo.
- `Outage` guarda o histórico de quando não houve imagem: `camera` (a câmera ficou mais de 20 s sem mandar imagem nenhuma) e `system` (o recorder esteve parado: do último pulso `_recorder.lastSeenAt` até ele voltar). A linha do tempo mostra listrado.

## Câmeras no go2rtc

- Nomes: `cam<id>` (principal) e `cam<id>_sub` (secundária; sem secundária cadastrada, ela lê a principal do próprio go2rtc).
- O recorder reescreve `go2rtc.yaml` (vale quando o go2rtc reinicia) e aplica pela API (`PUT/DELETE /api/streams`) sem derrubar as outras câmeras. O go2rtc grava essas mudanças no primeiro `-config`, que é o próprio `go2rtc.yaml`.
- `custom.yaml` é do usuário: entra por cima (último `-config`) e nunca é tocado pelo sistema.
- "Testar conexão" e "Procurar na rede" (web) criam streams temporários `__teste_*`, apagados logo depois.

## Ao vivo

- Player: `apps/web/src/live/video-rtc.js` (do go2rtc 1.10.0, sem alterações) dentro de `<nvr-video>` (`LivePlayer.tsx`), modo `webrtc,mse,hls`.
- O WebSocket `/live/api/ws?src=camN` passa pelo `gateway.mjs`, que pergunta ao Next (`/api/live/authorize`) se a sessão pode ver aquela câmera (cache de 20 s). Só os caminhos de assistir são liberados; o resto da API do go2rtc dá 404.
- Grade usa `camN_sub`; tela cheia, `camN`.
- WebRTC: a mídia vai direto do go2rtc (porta 8555 UDP/TCP) ao aparelho. Fora da rede (ou atrás de proxy/túnel que não passa UDP) o player cai para MSE pelo WebSocket.

## Gravação

- Um `ffmpeg` por câmera lendo `rtsp://127.0.0.1:8554/camN`, muxer `segment` com `segment_atclocktime` (arquivos de `NVR_SEGMENT_SECONDS`, cortados no relógio), MP4 com `faststart`.
- Vídeo copiado (H.264/H.265, este com a tag `hvc1`); com **Converter para H.264**, recodificado (`NVR_FFMPEG_H264_ENCODER`, aceleração opcional por `NVR_FFMPEG_HWACCEL_ARGS`). Áudio AAC copiado; outros (G.711...) viram AAC.
- Caminho: `<gravações>/<id>/<AAAA-MM-DD>/<HH-MM-SS>.mp4`, **em UTC**. O índice (`Segment`) usa o nome para o início e o `ffprobe` para a duração.
- O ffmpeg é supervisionado: caiu, volta com espera crescente. A mensagem de erro (com senha escondida) vai para a tela da câmera.
- Parada (`docker stop`): o recorder manda SIGINT para os ffmpeg fecharem o arquivo atual (SIGKILL depois de 6 s) (`stop_grace_period: 20s`).

## Movimento

- Outro `ffmpeg` lê `camN_sub` reduzida a 160×90 em tons de cinza, `NVR_MOTION_FPS` quadros/s, e manda os quadros crus para o `MotionDetector` (`apps/recorder/src/motion.ts`).
- Detector: fundo com média móvel; pixel muda se a diferença passa do limiar; movimento se a fração mudada passa do limiar de área por 2 quadros seguidos. Troca de luz da cena inteira (> 60%) reinicia o fundo em vez de disparar. Os limiares vêm da **sensibilidade** (1-100).
- Evento: início, fim (depois de `postSeconds` sem movimento), pico e uma foto (`frame.jpeg` do go2rtc) em `<gravações>/<id>/events/`.
- Modo **"Gravar só quando houver movimento"**: grava tudo e apaga depois os trechos que não encostam em nenhum evento (com `preSeconds` antes e `postSeconds` depois). É o jeito de ter os segundos ANTES do movimento.

## PTZ (câmera que gira)

- Pelo ONVIF (`packages/db/src/onvif.ts`, SOAP à mão, sem dependência): relógio da câmera (a senha leva carimbo de tempo), endereços dos serviços (corrigidos para o host/porta que funcionam daqui), perfil com PTZ, giro contínuo/parar/posição/posição absoluta/Home.
- Configuração na câmera (`Camera.ptz`, JSON de `PtzConfig`); situação em `PtzState`: posição na régua da tela (-1..1), velocidade e desde quando (a posição de agora é a conta: câmera que não informa a posição tem a posição **estimada** pelo tempo de giro), `manualUntil` (alguém no joystick), `lastMoveAt` e o que a câmera suporta (`caps`, do "Testar PTZ").
- **Joystick: a web fala direto com a câmera** (o laço do banco de 2 s seria lento para mover na mão). Não é exceção à regra "web e recorder só conversam pelo banco": a web não fala com o recorder, e o recorder fica sabendo pelo `PtzState`. O aparelho repete o comando a cada ~300 ms; sem comando por 1,2 s (ou chegando num limite) a web manda parar.
- **Recorder** (`apps/recorder/src/ptz.ts`, um por câmera com PTZ): lê o `PtzState` a cada 500 ms. Câmera girando (qualquer um) → os quadros não vão para o detector até assentar (1,5 s); depois o fundo recomeça e os objetos parados são esquecidos. Seguir: alvo da IA (ou a área que mexeu) fora do meio → um passo (gira um tempo proporcional e para) e espera assentar. Volta para a posição padrão depois de `returnAfterSeconds` sem mexer e sem movimento em andamento. Com alguém no joystick (`manualUntil`), não faz nada.

## Zonas, avisos e alarme

- Por câmera: `zones` (polígonos 0..1), `motionInZonesOnly`, `alerts` e `alarm` (JSON, esquemas em `packages/shared/src/alerts.ts`). Com "só dentro das zonas", o recorder passa ao `MotionDetector` uma máscara da grade (`zonesMask`): célula fora não conta.
- `Notifier` (`apps/recorder/src/notify.ts`), um por câmera: a cada objeto (rótulo da IA, ou "other" sem IA) confere alvo e zona (`boxInZones`: pés ou centro). Alarme armado (`alarmArmed`: modo `_alarmMode` = auto/armed/disarmed + horários no fuso do container) → push urgente uma vez por movimento e sirene/luz da câmera; senão aviso comum respeitando `cooldownSeconds`.
- Push (`packages/db/src/push.ts`, sem dependência): VAPID ES256 (chaves P-256 em `_vapid`), carga criptografada aes128gcm (RFC 8291). `PushSubscription` por aparelho, ligada à sessão (desconectar apaga); 404/410 ou mais de 20 falhas apagam a inscrição. O service worker (`public/sw.js`) mostra a notificação e, com o app aberto, avisa a página (`AlarmListener`: sirene WebAudio + tela de alarme).
- Luz/sirene (`packages/db/src/extras.ts`): `SendAuxiliaryCommand` ou `SetRelayOutputState` pelo ONVIF, com desligamento automático. A web chama direto (botões do ao vivo); o recorder chama no alarme. Falar: WebRTC do go2rtc com `microphone` (backchannel RTSP da câmera).

## Excluir gravações (admin)

`POST /api/recordings/delete` (`apps/web/src/server/recordings.ts`), com `dryRun` para a prévia. Apaga os trechos (arquivo + linha) que encostam no intervalo, os eventos de movimento cujo vídeo sumiu (com a foto) e as horas inteiras do registro do movimento; trechos `keep` e gravações manuais só com `includeProtected`. Recusa se houver exportação `pending/waiting/running` no mesmo período e câmera (o recorder está lendo os arquivos). É a web que apaga (mesma pasta montada); o recorder só indexa arquivos novos, então não traz nada de volta. O trecho aberto (ainda não indexado) fica. Também aceita `ranges` (um intervalo por câmera, soltos: o vídeo de vários eventos selecionados em Eventos); os da mesma câmera que se encostam viram um só, e o que se repete entre eles conta uma vez.

## Tags e ações em massa nos eventos

- `Tag` (nome único sem olhar maiúsculas, cor da paleta `TAG_COLORS`) e `EventTag` (evento × tag, `onDelete: Cascade` dos dois lados): a tag some junto com o evento (retenção, exclusão, "Tirar a proteção" de uma gravação manual) e sai de todos os eventos quando é excluída. Não entra no backup da configuração (como o índice).
- `GET/POST /api/tags` (quem está logado; criar com um nome que já existe devolve a existente), `PUT/DELETE /api/tags/:id` (admin). Os eventos vêm com `tags` em `/api/events` (filtro `tags=1,2`: qualquer uma; aí entram também as gravações manuais) e em `/api/cameras/:id/segments`.
- `POST /api/events/bulk` (`eventsBulk` em `apps/web/src/server/events.ts`): `tag`, `untag`, `protect` (vira gravação manual, ±5 s, como no menu do evento), `unprotect` e `delete` (só o evento; admin). Só valem os eventos das câmeras que a pessoa vê. Excluir com o vídeo vai por `recordings/delete` com `ranges`.

## Principal "não ao vivo" e arquivos deformados

A cada 30 s, com principal e secundária chegando, o recorder pega um quadro de cada uma (go2rtc, ffmpeg, 32x18 RGB) e compara (`apps/recorder/src/liveness.ts`): correlação da forma (sem a faixa de cima, do relógio), e cor/brilho — uma colorida e a outra cinza (IR) é "diferente" na hora. `LiveCheck` aprende o normal de cada câmera e só decide com 3 conferências seguidas. "Não ao vivo": arquivos da principal nesse período são descartados no índice (a secundária cobre) e ela é reconectada. Arquivo aberto mais de 3x `SEGMENT_SECONDS` reconecta o gravador e é descartado ao indexar (e no conserto do índice ao subir).

A IA confere cada detecção contra as manchas do instante (`MotionDetector.recentObjects`), e os objetos parados (`Stationary`) ficam em `settings` (`_still:<id>`).

## Limpeza (a cada minuto)

1. Câmera removida com "apagar as gravações": tudo dela, já.
2. Modo "só quando houver movimento": trechos sem evento, alguns minutos depois.
3. Idade: mais velhos que a retenção da câmera (ou a padrão, 30 dias).
4. Disco acima de `maxDiskPercent` (90%): os mais antigos de qualquer câmera, até baixar.
5. Pastas de dias vazias.

## Backup

- `packages/db/src/backup.ts`: JSON com câmeras (inclusive senhas), usuários (hash das senhas), permissões e ajustes. Sem gravações, sem sessões.
- Automático: o recorder, uma vez por dia na hora `backupHour`, mantém `backupKeep` arquivos (`nvr-config-AAAAMMDD-HHMMSS-auto.json`, modo 600).
- Restaurar: no primeiro acesso (sistema vazio) ou em Configurar › Backup (salva o atual antes e desconecta todo mundo).

---

By: **will.i.am** | github.com/williampilger
