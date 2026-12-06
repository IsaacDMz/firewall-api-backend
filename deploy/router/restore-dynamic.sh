#!/bin/bash
# Called by the existing root-owned GNS3 restore.sh, before visudo/sshd checks.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
ASSETS=$(cd -- "$(dirname -- "$0")" && pwd)
if [[ ! -x /usr/bin/curl || ! -x /usr/bin/jq ]]; then
    (cd "$ASSETS" && sha256sum -c --status dynamic-packages.sha256)
    DEBIAN_FRONTEND=noninteractive dpkg -i "$ASSETS"/dynamic-packages/*.deb
fi
/usr/bin/curl --version >/dev/null
/usr/bin/jq --version >/dev/null
install -d -o root -g root -m 0700 /etc/labguard
install -d -o root -g root -m 0755 /run/labguard
for name in api-url service-header ca.pem; do
    install -o root -g root -m 0600 "$ASSETS/dynamic-config/$name" "/etc/labguard/$name"
done
