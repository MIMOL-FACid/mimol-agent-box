# MIMol Agent Box Blueprint (central execution environment)

The **master configuration** every customer Agent Box is created from. Each
MIMol customer gets their own isolated box (own micro-VM, own `/data`);
this directory is the reusable runtime they are all built from. The central
environment never executes customer work itself — it is the blueprint.

## Layout

```
Dockerfile          the environment: Linux base, runtimes, agent CLIs, tools
server.js           container contract (GET /health, POST /chat on $PORT)
bin/mimol-firstboot first-boot setup: browsers + system libs onto /data
bin/mimol-doctor    self-check used by provisioning tests
VERSION             current approved environment version
```

## What's preinstalled

| Layer | Contents |
|---|---|
| Base | Debian bookworm (node:22), ca-certificates, git, openssh |
| Runtimes | Node.js 22, Python 3 (pip/venv), uv, poetry |
| Agent CLIs | OpenCode, Claude Code, Codex, Gemini CLI, tsx |
| Browser | Playwright + Chromium (binaries on `/data/ms-playwright`) |
| Tools | ripgrep, jq, tree, fzf, bat, ffmpeg, zip/unzip, build-essential |
| MIMol | `/opt/mimol/*` scripts, env defaults, contract server |

Keep the agent CLI list in sync with `CLAIMABLE_EXECUTORS`
(`src/desktop-agent/job-worker.ts`) and `infra/ec2/setup.sh`.

## Environment versioning

| Version | Changes |
|---|---|
| v1.1 | adds git-lfs (LFS repos fail to clone without it) |
| v1.0 | Base Linux, Node 22, Python 3, Git, all agent CLIs, Playwright |

Rules (from the MIMol architecture):

- **New boxes always use the latest approved version** (the branch/main the
  provisioning code names).
- **Existing customer boxes are never rebuilt in place** — their running
  work must not be touched. Migration is a deliberate, per-customer action.
- Versions are immutable: once released, a version's tag is not moved.

### Releasing a new version

1. Edit the Dockerfile / scripts here (source of truth in the MIMol repo).
2. Bump `VERSION` (e.g. `v1.1`) and add a row to the table above.
3. Run `infra/maritime/publish-blueprint.ps1` — commits this folder to the
   public blueprint repo and tags it with `VERSION`.
4. Point provisioning at the new version (tag or `main`) in
   `src-tauri/src/maritime.rs` (`MIMOL_ENV_VERSION` / branch constant).
5. New customer boxes pick it up on their next provision; existing boxes
   stay until migrated on purpose.

## Provisioning (how a customer box is made)

`POST /api/v1/end-users/{external_id}/agents` with
`{"name": "...", "framework": "custom", "githubRepo": "<blueprint repo>",
"branch": "<version tag>"}` — idempotent (201 create / 200 existing), so it
is safe on every sign-in and never double-provisions.

MIMol's backend (`src-tauri/src/maritime.rs`) holds the `MARITIME_API_KEY`,
stores the returned box id in `mimol_agent_boxes`, and is the only caller.

## Container contract

- binds `0.0.0.0:$PORT` (PORT injected; never hardcode 8080)
- `GET /health` → 2xx, no side effects
- `POST /chat` → reply within 30 s
- state under `/data` only; root disk is ~2 GB, `/data` is the sized volume
- no shell-string CMD (micro-VM init flattens it and kernel-panics)
