#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# Free NVR - entrada dos containers `web`, `recorder` e `init`
#
# by: will.i.am | github.com/williampilger | 2026.12.14
#
# Começa como root só para acertar o dono das pastas montadas (o Docker cria como root as que ainda não existem
# na máquina) e então roda o processo como PUID:PGID (o mesmo usuário dono dos arquivos na máquina).
# A pasta de gravações NÃO é varrida (pode ter milhares de arquivos): só o dono dela mesma é conferido.
# ─────────────────────────────────────────────────────────────────────────────
set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
    for d in "$NVR_DATA_DIR" "$NVR_RECORDINGS_DIR" "$NVR_BACKUPS_DIR"; do
        [ -n "$d" ] || continue
        mkdir -p "$d"
        [ "$(stat -c %u:%g "$d")" = "$PUID:$PGID" ] || chown "$PUID:$PGID" "$d"
    done
    # banco e configuração do go2rtc: poucos arquivos, garante o dono de todos
    for d in "$NVR_DATA_DIR/db" "$NVR_DATA_DIR/go2rtc"; do
        if [ -d "$d" ]; then find "$d" \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown "$PUID:$PGID" {} +; fi
    done
    # NVR_GROUPS: grupos extras (GIDs separados por vírgula), ex. o `video`/`render` da máquina para /dev/dri
    if [ -n "$NVR_GROUPS" ]; then
        exec setpriv --reuid="$PUID" --regid="$PGID" --groups="$NVR_GROUPS" -- "$@"
    fi
    exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi

exec "$@"
