#!/bin/bash
# Produce local protected deployment files. No secret is printed or committed.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
umask 077
[[ $# == 3 ]] || { echo 'Uso: prepare-service-config.sh BACKEND_IPV4 ROUTER_IPV4 NOVO_DIRETORIO' >&2; exit 2; }
for ip in "$1" "$2"; do
    [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || exit 2
    for octet in "${BASH_REMATCH[@]:1:4}"; do (( 10#$octet <= 255 )) || exit 2; done
done
[[ ! -e "$3" ]] || { echo 'Diretorio deve ser novo para nao sobrescrever credenciais' >&2; exit 2; }
mkdir -m 0700 -- "$3"
OUTPUT=$(cd -- "$3" && pwd)
[[ "$OUTPUT" =~ ^/[A-Za-z0-9_./-]+$ ]] || { echo 'Caminho de saida invalido' >&2; exit 2; }
mkdir -m 0700 "$OUTPUT/backend" "$OUTPUT/router"
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj '/CN=Lab Guard Internal CA' \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$OUTPUT/ca-key.pem" -out "$OUTPUT/router/ca.pem" 2>/dev/null
openssl req -newkey rsa:3072 -nodes -subj '/CN=Lab Guard Internal API' \
    -keyout "$OUTPUT/backend/internal-key.pem" -out "$OUTPUT/server.csr" 2>/dev/null
printf 'subjectAltName=IP:%s\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n' "$1" > "$OUTPUT/server.ext"
openssl x509 -req -days 365 -in "$OUTPUT/server.csr" -CA "$OUTPUT/router/ca.pem" -CAkey "$OUTPUT/ca-key.pem" -CAcreateserial \
    -extfile "$OUTPUT/server.ext" -out "$OUTPUT/backend/internal-cert.pem" 2>/dev/null
TOKEN=$(openssl rand -base64 48 | tr '+/' '-_' | tr -d '=\n')
printf 'Authorization: Bearer %s\n' "$TOKEN" > "$OUTPUT/router/service-header"
printf 'https://%s:3443/api/internal/firewall\n' "$1" > "$OUTPUT/router/api-url"
printf 'INTERNAL_FIREWALL_PORT=3443\nINTERNAL_FIREWALL_BIND=%s\nINTERNAL_FIREWALL_CLIENT_IPS=%s\nINTERNAL_FIREWALL_TLS_CERT=%s/backend/internal-cert.pem\nINTERNAL_FIREWALL_TLS_KEY=%s/backend/internal-key.pem\nINTERNAL_FIREWALL_TOKEN=%s\n' \
    "$1" "$2" "$OUTPUT" "$OUTPUT" "$TOKEN" > "$OUTPUT/backend.env"
unset TOKEN
chmod 0600 "$OUTPUT"/*.pem "$OUTPUT"/*.env "$OUTPUT"/backend/* "$OUTPUT"/router/*
rm -f "$OUTPUT/server.csr" "$OUTPUT/server.ext"
printf 'Configuracao protegida criada em %s\n' "$OUTPUT"
