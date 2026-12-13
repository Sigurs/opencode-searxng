DEV_IMAGE   := localhost/opencode-searxng-dev
# Trivy 0.77.0, pinned by digest: update version and digest together.
TRIVY       := docker.io/aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
TRIVY_CACHE := $(HOME)/.cache/trivy
SEARXNG     := docker.io/searxng/searxng:2026.12.12-24d2ed53d@sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0
IT_POD      := opencode-searxng-it

# Non-root (your UID), read-only root fs, no capabilities, no credentials.
SANDBOX := podman run --rm --read-only --tmpfs /tmp -e HOME=/tmp --cap-drop=all \
	--security-opt no-new-privileges --userns=keep-id --user $(shell id -u):$(shell id -g)
# Project mounted read-only, no network.
DEV_RO  := $(SANDBOX) --network none -v $(CURDIR):/src:ro,Z $(DEV_IMAGE)

.PHONY: image install typecheck test integration scan

image:
	podman build -q -t $(DEV_IMAGE) -f Containerfile .

install: image
	$(SANDBOX) -v $(CURDIR):/src:Z $(DEV_IMAGE) bun install --frozen-lockfile --ignore-scripts

typecheck: image
	$(DEV_RO) bunx tsc --noEmit

test: image
	$(DEV_RO) bun test

# Real SearXNG and the tests share one pod, so the tests reach it on localhost.
integration: image
	podman pod rm -f $(IT_POD) >/dev/null 2>&1 || true
	podman pod create --name $(IT_POD) >/dev/null
	podman run -d --pod $(IT_POD) --cap-drop=all --cap-add=CHOWN,SETUID,SETGID,DAC_OVERRIDE \
		--security-opt no-new-privileges \
		-v $(CURDIR)/test/integration/settings.yml:/etc/searxng/settings.yml:ro,Z $(SEARXNG) >/dev/null
	podman run --rm --pod $(IT_POD) --read-only --tmpfs /tmp --cap-drop=all --security-opt no-new-privileges \
		-e SEARXNG_URL=http://127.0.0.1:8080/ -v $(CURDIR):/src:ro,Z $(DEV_IMAGE) \
		bun test test/integration; rc=$$?; podman pod rm -f $(IT_POD) >/dev/null; exit $$rc

scan: image
	mkdir -p $(TRIVY_CACHE)
	$(SANDBOX) -v $(CURDIR):/src:ro,Z -v $(TRIVY_CACHE):/cache:Z $(TRIVY) \
		fs --cache-dir /cache --severity HIGH,CRITICAL --exit-code 1 --ignorefile /src/.trivyignore /src
	tar=$$(mktemp --suffix=.tar) && podman save -q -o $$tar $(DEV_IMAGE) && \
	$(SANDBOX) -v $$tar:/image.tar:ro,Z -v $(TRIVY_CACHE):/cache:Z $(TRIVY) \
		image --cache-dir /cache --severity HIGH,CRITICAL --exit-code 1 --input /image.tar; \
	rc=$$?; rm -f $$tar; exit $$rc
