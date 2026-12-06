#!/bin/bash
# Run from a trusted root console, not from the restricted labguard SSH account.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
umask 077
[[ $EUID == 0 && $# -ge 1 && $# -le 2 ]] || { echo 'Uso (root): install-router.sh CONFIG_DIR [OFFLINE_DEBS_DIR]' >&2; exit 2; }
HERE=$(cd -- "$(dirname -- "$0")" && pwd)
CONFIG=$(cd -- "$1" && pwd)
ASSETS=/etc/network/labguard-management
for name in api-url service-header ca.pem; do [[ -f "$CONFIG/$name" && ! -L "$CONFIG/$name" ]] || exit 2; done
for name in labguard-firewall labguard-ssh-gateway restore-dynamic.sh; do bash -n "$HERE/$name"; done
/usr/sbin/visudo -cf "$HERE/sudoers-labguard" >/dev/null
getent passwd labguard >/dev/null
[[ $(/usr/sbin/sshd -T -C user=labguard,host=router,addr=127.0.0.1 | sed -n 's/^forcecommand //p') == /usr/local/sbin/labguard-ssh-gateway ]] || { echo 'ForceCommand existente deve restringir labguard ao gateway' >&2; exit 2; }
if [[ -d "$ASSETS" ]]; then
    [[ $# == 2 && -f "$ASSETS/restore.sh" ]] || { echo 'GNS3 requer pacotes .deb offline e restore.sh existente' >&2; exit 2; }
    OFFLINE=$(cd -- "$2" && pwd)
    compgen -G "$OFFLINE/*.deb" >/dev/null || exit 2
    grep -q '^/usr/sbin/visudo -c' "$ASSETS/restore.sh" || { echo 'restore.sh desconhecido: revisar antes de instalar' >&2; exit 2; }
fi
BACKUP="/etc/network/labguard-backups/$(date -u +%Y%m%dT%H%M%S)-$$"
install -d -o root -g root -m 0700 "$BACKUP"
for file in /usr/local/sbin/labguard-firewall /usr/local/sbin/labguard-ssh-gateway /etc/sudoers.d/labguard; do cp -p -- "$file" "$BACKUP/$(basename "$file")"; done
if [[ -d /etc/labguard ]]; then cp -a /etc/labguard "$BACKUP/config"; fi
if [[ -d "$ASSETS" ]]; then cp -a "$ASSETS" "$BACKUP/management"; fi
/usr/local/sbin/labguard-firewall status > "$BACKUP/firewall-before.txt"
if [[ $# == 2 ]]; then
    OFFLINE=$(cd -- "$2" && pwd)
    DEBIAN_FRONTEND=noninteractive dpkg -i "$OFFLINE"/*.deb
else
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends curl jq ca-certificates
fi
/usr/bin/curl --version >/dev/null
/usr/bin/jq --version >/dev/null
# The old script has already checked this lock directory's owner and permissions.
exec 9>/run/labguard/firewall.lock
flock -x 9
install -d -o root -g root -m 0700 /etc/labguard
for name in api-url service-header ca.pem; do install -o root -g root -m 0600 "$CONFIG/$name" "/etc/labguard/$name"; done
install -o root -g root -m 0750 "$HERE/labguard-firewall" /usr/local/sbin/labguard-firewall
install -o root -g root -m 0755 "$HERE/labguard-ssh-gateway" /usr/local/sbin/labguard-ssh-gateway
install -o root -g root -m 0440 "$HERE/sudoers-labguard" /etc/sudoers.d/labguard
if [[ -d "$ASSETS" ]]; then
    install -d -o root -g root -m 0700 "$ASSETS"
    for name in labguard-firewall labguard-ssh-gateway sudoers-labguard restore-dynamic.sh; do install -o root -g root -m 0600 "$HERE/$name" "$ASSETS/$name"; done
    install -d -o root -g root -m 0700 "$ASSETS/dynamic-config" "$ASSETS/dynamic-packages"
    for name in api-url service-header ca.pem; do install -o root -g root -m 0600 "$CONFIG/$name" "$ASSETS/dynamic-config/$name"; done
    cp -- "$OFFLINE"/*.deb "$ASSETS/dynamic-packages/"
    chmod 0600 "$ASSETS/dynamic-packages/"*.deb
    (cd "$ASSETS" && sha256sum dynamic-packages/*.deb > dynamic-packages.sha256)
    if ! grep -q 'restore-dynamic.sh' "$ASSETS/restore.sh"; then
        sed '/^\/usr\/sbin\/visudo -c/i /bin/bash "$ASSETS/restore-dynamic.sh"' "$ASSETS/restore.sh" > "$BACKUP/restore.new"
        install -o root -g root -m 0700 "$BACKUP/restore.new" "$ASSETS/restore.sh"
    fi
    /bin/sh -n "$ASSETS/restore.sh"
fi
bash -n /usr/local/sbin/labguard-firewall
/usr/sbin/visudo -c >/dev/null
/usr/sbin/sshd -t
exec 9>&-
/usr/local/sbin/labguard-firewall status > "$BACKUP/firewall-after.txt"
cmp "$BACKUP/firewall-before.txt" "$BACKUP/firewall-after.txt"
sha256sum "$HERE/labguard-firewall" /usr/local/sbin/labguard-firewall
printf 'Instalacao conferida; backup: %s\n' "$BACKUP"
