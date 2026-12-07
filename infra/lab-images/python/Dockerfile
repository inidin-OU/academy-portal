FROM python:3.12-slim-trixie@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b
# Libraries learners may import; runs have no network, so nothing is installed at run time.
RUN pip install --no-cache-dir numpy==2.1.3 pandas==2.2.3 \
 && mkdir -p /work && chmod 1777 /work
