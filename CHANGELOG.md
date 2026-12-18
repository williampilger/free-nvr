# Changelog

Mudanças relevantes do Free NVR, da mais recente para a mais antiga. Formato inspirado no [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Toda mudança visível ao usuário entra em **Não lançado** no mesmo commit.

## [Não lançado]

### Novo
- **Gravações em H.265 no navegador do computador:** quando o navegador não decodifica o vídeo (Chrome/Firefox sem H.265 por hardware, ex.: Linux), o próprio app decodifica, sem precisar converter na câmera nem no servidor. Troca sozinho: tenta o vídeo do navegador e, se vier sem imagem, passa ao decodificador do app (WebAssembly num Worker, desenho por WebGL) e já abre direto nele os próximos trechos daquela câmera. Selo **H.265 no app** no vídeo. Funciona em http (não depende de WebCodecs), respeita a cor declarada pela câmera (faixa completa, BT.601/709), pulos, velocidades e reprodução sincronizada. Sem som nesse modo; com várias câmeras em 1080p ou 8×, depende da CPU do computador. Decodificador: [@hevcjs/core](https://github.com/lid-labs/hevc.js) (MIT), copiado para `public/hevc/vendor` na build.
- **Gravação sem buraco, uma por câmera:** quando é preciso gravar, a imagem secundária grava desde o primeiro instante, como rede de segurança, e a principal entra assim que tiver imagem. Se a principal cair ou travar, a gravação segue pela secundária sem intervalo; quando ela volta, a principal reassume. O que a principal cobriu da secundária é apagado sozinho; na linha do tempo os trechos só da secundária aparecem em azul acinzentado ("Gravado pela secundária") e o player mostra "Baixa definição". Exportação de um trecho misto sai num MP4 só (convertido para H.264, sem áudio).
- **Modo das imagens, por câmera** (quando há imagem secundária): **Padrão** (detecta pela secundária e grava a principal quando precisa), **Priorizar a principal** (detecta e grava pela principal; a secundária é só reserva) e **Duas abertas** (a principal fica sempre conectada e gravando: o movimento já começa em alta definição).
- **Erro visível e reconexão:** a câmera aparece como "Usando a imagem de reserva" quando a gravação ou a detecção está pela secundária (com desde quando e o motivo), e como erro "Sem imagem para gravar" quando nenhuma das duas manda imagem. Gravação conectada mas sem receber imagem por 20 s é derrubada e reconectada.
- **Gravações no jeito Intelbras:** no computador, calendário com os dias gravados e as câmeras ao lado, vídeo em cima e linha do tempo de 24 h embaixo, uma faixa por câmera (clique vai, roda do mouse aproxima, arrastar desloca). No celular, agulha fixa no meio: arrasta a régua e solta, pinça aproxima. Cores: azul gravado, laranja movimento, vermelho gravação manual.
- **Até 4 câmeras tocando juntas**, no mesmo horário (velocidade, ±30 s, movimento anterior/próximo e pausa valem para todas). Duplo clique amplia uma.
- **Gravação manual:** botão **Gravar/Parar** na tela da câmera. Grava mesmo com a câmera em "não gravar"; os trechos ficam **protegidos da limpeza** (idade, modo só movimento e disco cheio) até o administrador tirar a proteção. Ao parar, o arquivo do trecho é preparado para baixar.
- **Exportar:** botão de recorte nas Gravações: marque início e fim (botões ou arrastando na régua, no computador), escolha as câmeras e baixe um MP4 (uma câmera) ou um ZIP (várias). O servidor monta o arquivo sem recodificar; a bandeja **Exportações** avisa quando fica pronto. Disponível por 24 h, até 24 h de vídeo por exportação.
- **Imagem na hora ao abrir:** o gravador mantém a foto mais recente de cada câmera (1 por segundo, da imagem secundária) e o app a mostra imediatamente, sem esperar o próximo quadro-chave da câmera. A imagem secundária também fica sempre conectada.
- **Ao vivo da câmera:** a imagem secundária aparece primeiro, com a marca "Aguardando alta definição", e é trocada pela principal quando esta começa a tocar ("Alta definição indisponível" se ela falhar).
- **Reprodução sem tela preta muda:** horário sem gravação mostra "Sem gravação neste horário" e a próxima gravação; arquivo carregando ou sem quadros mostra "Aguardando imagem"; arquivo que não toca diz o motivo (apagado, corrompido, formato que o navegador não decodifica, só áudio).
- **Mostrar a senha:** todo campo de senha (câmera, login, primeiro acesso, conta, usuários) tem um botão de olho para conferir o que foi digitado.

### Corrigido
- **Tela da câmera aberta com `?t=` dizia "Sem gravação neste horário"** quando a primeira busca do dia era cancelada (troca rápida de dia/câmera, ou o modo dev do React): a busca cancelada contava como "carregou vazio".
- **"Carregando..." sobre a imagem com a reprodução pausada:** o aviso só saía quando o vídeo começava a tocar; agora sai quando a primeira imagem fica pronta.
- **Movimento à noite com "não possui gravação":** a imagem principal da Yoosee parou de mandar vídeo mas a conexão ficou aberta; o gravador continuava "conectando", sem erro e sem gravar, e nunca reconectava. Agora a saúde da gravação é medida pelo tempo de vídeo que o ffmpeg realmente gravou, com reconexão e a secundária cobrindo.
- **Gravações congeladas no mesmo quadro (Yoosee e câmeras RTSP por UDP):** a câmera manda o vídeo com a marca de tempo parada e o gravador a copiava: cada minuto virava 1 quadro congelado e o arquivo "durava" horas, cobrindo o dia todo na linha do tempo (o player tocava sempre o quadro da manhã; a exportação vinha com horas de duração). Agora a gravação e a leitura por UDP no go2rtc usam o relógio de chegada; o fim de cada arquivo nunca passa da hora em que ele foi escrito; o índice antigo é consertado sozinho quando o gravador sobe; o player e a exportação, havendo sobreposição, usam o arquivo mais recente.
- **"Testar conexão" avisa quando a câmera manda H.265** (a maioria dos navegadores de computador não mostra) e oferece "Converter para H.264".
- **REC aceso sem movimento** no modo "gravar só com movimento": agora o REC acende só durante o movimento e os segundos depois (o que realmente fica guardado).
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
