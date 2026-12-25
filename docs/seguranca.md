# Segurança

O Free NVR roda na casa de cada um e mostra câmeras de dentro de casa. O padrão é **fechado**: sem login, nada de imagem.

## Login e sessões

- Senhas com **argon2** (`@node-rs/argon2`). Mínimo de 8 caracteres.
- Sessão: token aleatório de 32 bytes no cookie `NVRSID` (`httpOnly`, `SameSite=Lax`, `Secure` automático quando o acesso chega por HTTPS, ou forçado por `COOKIE_SECURE`). No banco, só o **sha256** do token.
- Cada login é um **aparelho** (Minha conta › Aparelhos conectados), que pode ser desconectado. Sem uso por `SESSION_MAX_AGE_DAYS` (180), expira.
- Trocar a senha, desativar ou remover o usuário, ou restaurar um backup **desconecta** os aparelhos.
- Limite de tentativas (memória): login, 10 a cada 15 min por IP e por usuário; troca de senha e primeiro acesso, idem.
- Esqueceu a senha: só com acesso à máquina (`npm run nvr:user -- user-reset.ts`).

## Permissões

- **Administrador:** tudo. **Visualizador:** só as câmeras liberadas para ele (ou todas), ao vivo e gravações. Não vê endereços nem senhas das câmeras.
- Câmera que a pessoa não pode ver dá **404** (não "proibido"), na API e no ao vivo.
- O ao vivo é conferido no `gateway.mjs` a cada conexão (cache de 20 s): `src` precisa ser `cam<id>` ou `cam<id>_sub` de uma câmera permitida.

## O que fica exposto na rede

| Porta | O quê | Observação |
|---|---|---|
| `PORT` (3080) | web (gateway) | `NVR_BIND=127.0.0.1` se só um proxy local acessa |
| `GO2RTC_WEBRTC_PORT` (8555) | mídia WebRTC | só pacotes de mídia de sessões abertas por quem passou pelo gateway; `0` desliga |
| 1984 / 8554 | API e RTSP do go2rtc | **só 127.0.0.1**. A API do go2rtc não tem senha: nunca a exponha |

- ⚠️ O `custom.yaml` vem por cima da configuração gerada: mudar ali o `listen` da API ou do RTSP para `0.0.0.0` expõe as câmeras sem senha.
- ⚠️ **Primeiro acesso:** enquanto não existe usuário, qualquer um na rede cria o administrador. Faça logo depois de instalar.
- Escritas na API com `Origin` de outro site são recusadas (CSRF; o cookie `SameSite=Lax` cobre o resto), e as páginas têm CSP com nonce.

## Dados sensíveis

| Onde | O quê |
|---|---|
| banco (`NVR_DATA_DIR/db`) | endereços e **senhas das câmeras** (em texto: o go2rtc precisa delas), hashes das senhas dos usuários |
| `NVR_DATA_DIR/go2rtc/go2rtc.yaml` | endereços e **senhas das câmeras** (modo 600) |
| `NVR_BACKUPS_DIR` | o mesmo que o banco (modo 600) |
| `NVR_RECORDINGS_DIR` | vídeos e fotos |

- Logs e telas mostram os endereços das câmeras com usuário e senha trocados por `***` (`redactUrl`).
- Os containers rodam como `PUID:PGID`, não como root (o `entrypoint.sh` só acerta o dono das pastas e troca de usuário).

## Recomendações

- Acesso de fora de casa por **VPN** (Tailscale, WireGuard). Se publicar num domínio, use HTTPS e, se possível, uma camada de acesso na frente (ex.: Cloudflare Access).
- Com `NVR_BASE_PATH` (vários apps no mesmo domínio), todos são o mesmo site para o navegador: o cookie fica em `Path=/cameras`, mas isso não isola de uma falha em outro app do domínio. Junte só apps em que confia.
- Coloque as câmeras numa rede/VLAN sem internet quando der: muitas "ligam para casa" do fabricante.
- Mantenha atualizado ([README › Atualizar](../README.md#atualizar)).

---

By: **will.i.am** | github.com/williampilger
