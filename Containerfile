# Dev/test image: install, typecheck and test run here, never on the host.
FROM docker.io/oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b

# Pick up Alpine security fixes released after the base image was built.
RUN apk upgrade --no-cache

# Writable state lives under /tmp so the image works read-only and with any UID.
ENV HOME=/tmp \
    BUN_INSTALL_CACHE_DIR=/tmp/.bun-cache \
    NO_COLOR=1

WORKDIR /src
USER 10001:0
