#!/bin/sh
# certbot's deploy hook for single preview certificates (ADR 0186 addendum, PREVIEW_CERTIFICATES=single).
# certbot runs it after it got or renewed a host's certificate, also from its own renewal timer, with
# RENEWED_LINEAGE (/etc/letsencrypt/live/<host>). It copies the certificate where nginx's workers can
# read it (nginx picks it per handshake by the host's name, so no reload is needed). Only hosts
# p-<16 hex>.<preview domain>; its settings come from /etc/academy/preview-certs.env.
set -eu
. /etc/academy/preview-certs.env
name=$(basename "${RENEWED_LINEAGE:?}")
printf '%s\n' "$name" | grep -Eq "^p-[0-9a-f]{16}\.$(printf '%s' "$PREVIEW_DOMAIN" | sed 's/\./\./g')\$" || exit 0
dir="$PREVIEW_TLS_DIR/$name"
install -d -m 0750 -o root -g "$PREVIEW_TLS_GROUP" "$dir"
install -m 0644 -o root -g "$PREVIEW_TLS_GROUP" "$RENEWED_LINEAGE/fullchain.pem" "$dir/fullchain.pem.new"
install -m 0640 -o root -g "$PREVIEW_TLS_GROUP" "$RENEWED_LINEAGE/privkey.pem" "$dir/privkey.pem.new"
mv -f "$dir/privkey.pem.new" "$dir/privkey.pem"
mv -f "$dir/fullchain.pem.new" "$dir/fullchain.pem"
