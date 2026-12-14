# Níveis de log

`LogSystem.<nível>(código, mensagem, ctx?)`: `apps/web/src/lib/LogSystem.ts` (app `nvr-web`) e `apps/recorder/src/log.ts` (`nvr-recorder`). O `gateway.mjs` loga JSON no mesmo formato (`nvr-gateway`).

| Tipo | Utilização(ões) |
| --- | --- |
| `trace` | Informações minuciosas, dados para debug específico de algum problema (valores de variáveis, dumps de objetos...). |
| `debug` | Marcações de passagem por locais, início e fim de requisição, comandos do ffmpeg, etc. |
| `info` | Coisas normais: ações do usuário, alteração de dados, câmera iniciada/parada, limpeza feita. |
| `INFO (info)` | Mesmo que `info`, mas também é comunicado via notificação (Google Chat). Ex.: primeiro acesso, restauração de backup. |
| `warn` | Algo que deu errado por erro do usuário ou por fora do sistema: falha de login, dados inválidos, **câmera sem imagem**. |
| `error` | Algo que deu errado, mas não por erro normal do usuário. Não deveria acontecer no uso normal. |
| `ERROR (error)` | Mesmo que `error`, mas também é comunicado via notificação. Ex.: backup automático falhou, possíveis tentativas de invasão. |
| `fatal` | Algo que pode, e provavelmente vai, parar o sistema (sempre notificado). |

As notificações vão para `GOOGLE_CHAT_WEBHOOK`. Se a variável estiver vazia, ficam desativadas.

⚠️ **Nunca** logar senha, token de sessão ou endereço de câmera com usuário/senha: use `redactUrl()` (`@nvr/shared`).

---

By: **will.i.am** | github.com/williampilger
