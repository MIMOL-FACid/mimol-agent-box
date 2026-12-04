# MIMol agent box blueprint — the central execution environment.
#
# This Dockerfile is the master configuration every customer Agent Box is
# created from. It is version-controlled (VERSION file + git tags); new
# boxes always get the latest approved version, existing boxes are never
# rebuilt in place (see README.md for the release process).
#
# Container contract (https://maritime.sh/docs/frameworks/custom):
#   - binds 0.0.0.0:$PORT via a real program (no shell-string CMD)
#   - GET /health, POST /chat
#   - state under /data only (root disk is ~2 GB; /data is the sized volume)
FROM node:22-bookworm-slim

ARG MIMOL_ENV_VERSION=v1.1
ENV MIMOL_ENV_VERSION=${MIMOL_ENV_VERSION}

# ── base OS + utilities ────────────────────────────────────────────────
# ca-certificates is mandatory (slim ships without it; HTTPS breaks).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl wget \
    git openssh-client git-lfs \
    python3 python3-pip python3-venv python3-dev \
    build-essential pkg-config libssl-dev \
    ripgrep jq tree unzip zip tar gzip fzf bat \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# ── Python tooling ─────────────────────────────────────────────────────
RUN pip3 install --no-cache-dir --break-system-packages uv poetry

# ── agent runtimes: every executor MIMol can dispatch ───────────────────
# Keep in sync with CLAIMABLE_EXECUTORS (src/desktop-agent/job-worker.ts)
# and infra/ec2/setup.sh.
RUN npm install -g --unsafe-perm \
    opencode-ai \
    @anthropic-ai/claude-code \
    @openai/codex \
    @google/gemini-cli \
    playwright \
    tsx \
 && npm cache clean --force

# ── MIMol runtime configuration ────────────────────────────────────────
# PLAYWRIGHT_BROWSERS_PATH points at /data: browser bytes (~600 MB) must
# not live on the ~2 GB root disk, and /data persists across sleep/wake.
# Browsers are downloaded on first boot by bin/mimol-firstboot.
ENV PLAYWRIGHT_BROWSERS_PATH=/data/ms-playwright \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    TMPDIR=/data/tmp \
    MIMOL_HOME=/opt/mimol

COPY server.js /opt/mimol/server.js
COPY bin/ /opt/mimol/bin/
RUN chmod +x /opt/mimol/bin/*

# Work lives on the persistent volume; everything else is disposable.
WORKDIR /data/work

# Real program (never `sh -c ... $PORT`: micro-VM init flattens CMD and
# kernel-panics on a shell string).
CMD ["node", "/opt/mimol/server.js"]
