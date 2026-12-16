# Changelog

Mudanças relevantes do Free NVR, da mais recente para a mais antiga. Formato inspirado no [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Toda mudança visível ao usuário entra em **Não lançado** no mesmo commit.

## [Não lançado]

### Novo
- **Mostrar a senha:** todo campo de senha (câmera, login, primeiro acesso, conta, usuários) tem um botão de olho para conferir o que foi digitado.

### Corrigido
- **Câmeras que só falam RTSP por UDP (Yoosee e muitas genéricas) não conectavam:** o go2rtc só lê RTSP por TCP. Toda conexão RTSP, de qualquer marca ou endereço manual, agora tem a opção **Transporte do vídeo: TCP (padrão) ou UDP**. Com UDP, o vídeo é lido pelo ffmpeg, sem recodificar. O modelo Yoosee já vem em UDP.
- **Testar conexão** tenta de novo por UDP quando o RTSP falha por TCP e, se funcionar, oferece **Usar UDP**.
- Câmera Yoosee já cadastrada: abra, clique em **Voltar ao automático** e salve.
- **Logo quebrado com `NVR_BASE_PATH`:** o ícone do cabeçalho e da tela de primeiro acesso apontava para `/icon.svg` na raiz do domínio, e não dentro do caminho do sistema.

### Num caminho do domínio
- **`NVR_BASE_PATH`** (ex. `/cameras`): o sistema pode ficar num caminho do domínio (`https://intranet.exemplo.com/cameras`), dividindo o endereço com outros apps. O `http://ip:porta` continua funcionando e leva para o caminho. O app instalado (PWA) e o login ficam restritos ao caminho.

### Primeira versão (0.1.0)
- **Instalação com um comando** (`docker compose up -d --build`) em qualquer Linux com Docker, x86-64 ou ARM64. Sem servidor de banco, sem conta em serviço externo. `.env` opcional.
- **Primeiro acesso pelo navegador:** cria o administrador e dá nome ao sistema, ou restaura um backup.
- **Câmeras pela tela:** modelos prontos (ONVIF, Intelbras/Dahua, Hikvision, EZVIZ, Tapo, Reolink, XMEye/iCSee, Yoosee, Foscam, Axis, RTSP, MJPEG, HTTP, IP Webcam, USB) ou endereço livre. **Testar conexão** mostra uma foto e os formatos de vídeo/áudio antes de salvar. **Procurar na rede** acha câmeras ONVIF, XMEye e com RTSP aberta, e lista os perfis ONVIF (principal/secundária).
- **Ao vivo** em grade (transmissão secundária) e em tela cheia (principal), com WebRTC, MSE ou HLS, o que o aparelho e a rede permitirem.
- **Gravação** por câmera: o tempo todo, só quando houver movimento (com segundos antes e depois) ou não gravar. MP4 de 1 minuto, sem recodificar; áudio opcional; **Converter para H.264** para câmeras H.265.
- **Movimento:** sensibilidade por câmera; eventos com foto, filtráveis por câmera, que abrem a gravação no momento do evento.
- **Gravações:** linha do tempo por dia com os trechos de movimento, avançar/voltar, velocidade, baixar o trecho.
- **Limpeza automática** por idade (padrão 30 dias, ou por câmera) e por espaço (padrão 90% do disco).
- **Usuários** administrador e visualizador, com as câmeras que cada um pode ver. **Aparelhos conectados** na conta, com desconectar.
- **Backup da configuração** automático (todo dia, 3h, mantém 14) e manual; baixar, restaurar, apagar. Gravações não entram.
- **Sistema:** situação do gravador, do motor de vídeo, das câmeras e do disco.
- **Instalável (PWA)** no celular e no computador, com guia para iPhone.
- Ajustes da tela podem ser **travados pelo `.env`** (`NVR_SYSTEM_NAME`, `NVR_RETENTION_DAYS`, `NVR_MAX_DISK_PERCENT`, `NVR_BACKUP_*`).
