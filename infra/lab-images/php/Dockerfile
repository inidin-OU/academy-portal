FROM php:8.4-cli-trixie@sha256:6b13a8678b38ca38e4e3950be57b664ed8c8706131a0586111f68792aede4c58
# PHP with PDO and SQLite, both built into the official image. Runs have no network, so packages a
# course needs (Composer) go into the image here, never at run time.
COPY lab.ini /usr/local/etc/php/conf.d/lab.ini
RUN php -m | grep -qx pdo_sqlite \
 && mkdir -p /work && chmod 1777 /work
