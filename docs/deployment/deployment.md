# Self-hosting Balto

**Status:** draft for team review · 26 November 2026. Replaces the Firebase deployment brief of 22 to 26 November 2026 (decision D40).

Balto is one program, `balto`, with its data in one SQLite file. It runs on a Linux machine or in a small container on the company's own network, behind Caddy or Nginx for HTTPS ([constitution article 24](../constitution.md)). It calls no outside service: no cloud, no mail relay, no identity provider, and never GitLab or Jira. What the hosting means for the design is in [C2 deployment](../architecture/c2-containers.md#deployment).

The example files live in `deploy/` (`balto.service`, `balto-backup.service`, `balto-backup.timer`, `Caddyfile`, `nginx.conf`) and the container recipe in `Dockerfile` at the repository root. They are being finished in ROADMAP phase R15; until it is ticked, treat them as the intended setup and check them on a test machine first.

## What you need

| Thing | Why |
|---|---|
| A Linux machine (amd64 or arm64), or a container host | Runs `balto`. One CPU and 256 MB of memory are plenty; Balto stays under 50 MB when idle. |
| A host name, for example `balto.company.internal` | Join links, device links and every extension use it. Choose it once: changing it means sharing a new link and telling every extension. |
| A certificate for that name | Caddy can get one itself, or use one from the company's internal CA. Nginx needs one. |
| A place off the machine for backups | The database file is the source of every timeline. |

The members' browsers must reach Balto's address. Balto does not need to reach GitLab, Jira or the internet.

## Build

Building needs Go 1.25 and Node.js 22, on a developer's machine or in CI. The server needs neither.

| To | Command |
|---|---|
| Build for this machine | `npm run setup` once, then `npm run build`. It builds the web app and the extension, embeds the web app, and writes `bin/balto`. |
| Build for a Linux server | `GOOS=linux GOARCH=amd64 bash scripts/build.sh` (or `GOARCH=arm64`). The binary is static (`CGO_ENABLED=0`), so it runs on any Linux. |
| Set the version it reports | `BALTO_VERSION=1.0.0 bash scripts/build.sh`. Without it, `git describe`, else `dev`. |
| Write the binary elsewhere | `BALTO_OUT=dist/balto-linux-amd64 GOOS=linux GOARCH=amd64 bash scripts/build.sh` |
| Build the container image | `docker build -t balto .` (see [Container](#container)) |

`bin/balto version` prints the version. The build also writes the extension's archive into the web app, so Balto serves it at `/downloads/balto-extension.zip` (UC-23 A6).

## Run

```sh
balto serve --addr 127.0.0.1:5005 --data /var/lib/balto \
  --base-url https://balto.company.internal --trust-proxy
```

On first start Balto creates the data folder, the database `balto.db` with its migrations, and the pepper file. It logs one line, "Balto is running", with its address and version. Open the address, choose "Create a team", and share the join link the page shows (UC-18, UC-19).

The commands:

| Command | What it does |
|---|---|
| `balto serve [flags]` | Runs Balto: the web app, both APIs and the worker. Stops cleanly on SIGINT or SIGTERM, letting requests finish for up to 15 seconds. |
| `balto migrate [flags]` | Creates the database or applies new migrations, then exits. `serve` does the same at start. |
| `balto backup [flags] <file>` | Writes a consistent copy of the database to a new file, while Balto runs. Refuses a file that exists. |
| `balto health [flags]` | Exits 0 when the server at `--addr` answers its health check. The container's health check uses it. |
| `balto version` | Prints the version. |

### Configuration

Every flag has an environment variable. A flag given on the command line wins over the variable.

| Flag | Variable | Default | Meaning |
|---|---|---|---|
| `--addr` | `BALTO_ADDR` | `127.0.0.1:5005` | Address and port to listen on. Keep it on localhost behind a proxy; `0.0.0.0:5005` only inside a container. |
| `--data` | `BALTO_DATA` | `./data` | Folder of `balto.db` (with `balto.db-wal` and `balto.db-shm`) and, by default, the pepper. |
| `--base-url` | `BALTO_BASE_URL` | `http://<addr>` | Balto's address as people open it, for example `https://balto.company.internal`. Join links and device links are built from it. Always set it on a server. |
| `--trust-proxy` | `BALTO_TRUST_PROXY` | `false` | Balto is behind Caddy or Nginx. The caller's network address is taken from the last entry of `X-Forwarded-For`, for the limits per address (UC-02 E9). Never set it when Balto is reachable without the proxy. |
| `--pepper-file` | `BALTO_PEPPER_FILE` | `<data>/pepper` | The secret mixed into every stored hash. Created with 32 random bytes, mode 0600, when missing. See [The pepper](#the-pepper). |
| `--allow-create` | `BALTO_ALLOW_CREATE` | `true` | `false` lets only the first team be created; later attempts are refused (UC-18 A3, E3). |
| `--dev` | `BALTO_DEV` | `false` | Local run only: no limits per network address, the worker every 5 seconds, and `POST /api/dev/worker`. Never on a server. |
| `--web-dir` | `BALTO_WEB_DIR` | none | Serve the web app from this folder instead of the copy embedded in the binary. For development. |
| `--worker-seconds` | `BALTO_WORKER_SECONDS` | `60` (`5` with `--dev`) | Seconds between worker runs. The worker also runs soon after an observation arrives. |

Logs go to standard error, one line per event. Requests are logged without the `Authorization` header, so no token ends up in a log. `GET /api/health` answers `{"status":"ok","version":"…"}` for the proxy and for monitoring.

## systemd

`deploy/balto.service` runs Balto as a throw-away system user (`DynamicUser=yes`) that owns only `/var/lib/balto` (`StateDirectory=balto`, mode 0700), with the rest of the system read-only.

```sh
sudo install -m 0755 bin/balto /usr/local/bin/balto
sudo cp deploy/balto.service /etc/systemd/system/
sudoedit /etc/systemd/system/balto.service      # set BALTO_BASE_URL to your address
sudo systemctl daemon-reload
sudo systemctl enable --now balto
journalctl -u balto -f                           # "Balto is running"
```

The unit sets `BALTO_ADDR=127.0.0.1:5005`, `BALTO_DATA=/var/lib/balto`, `BALTO_BASE_URL` and `BALTO_TRUST_PROXY=true`, restarts Balto on failure, and caps its memory at 256 MB. The database and the pepper are in `/var/lib/balto`.

## Container

`Dockerfile` builds in three stages: Node builds the web app and the extension, Go builds the static binary with the web app embedded, and the final image is `FROM scratch` with the binary only. It runs as the non-root user 65532, keeps its data in the volume `/data`, listens on `0.0.0.0:5005` inside the container, and sets `BALTO_TRUST_PROXY=true`. It needs no CA certificates, because Balto makes no outgoing calls. Its `HEALTHCHECK` runs `/balto health`, which asks the server at `--addr` for `GET /api/health`, because a scratch image has no curl.

```sh
docker build -t balto --build-arg BALTO_VERSION=1.0.0 .
docker run -d --name balto --restart unless-stopped \
  -p 127.0.0.1:5005:5005 -v balto-data:/data \
  -e BALTO_BASE_URL=https://balto.company.internal balto
```

Publish the port on `127.0.0.1` only, and put Caddy or Nginx on the host in front of it, as below. A backup from the host: `docker exec balto /balto backup /data/backup-$(date +%Y%m%d).db`, then copy the file out of the volume.

## HTTPS with Caddy or Nginx

Balto speaks plain HTTP to the proxy on the same machine. The proxy holds the certificate, ends HTTPS, and passes every path through; it needs no rule per path. Start Balto with `--trust-proxy` and `--base-url https://<your name>`.

**Caddy** (`deploy/Caddyfile`). Caddy obtains a certificate by itself where it can, or uses the internal CA's files. It sets `X-Forwarded-For` by itself.

```caddyfile
balto.company.internal {
	# tls /etc/caddy/certs/balto.crt /etc/caddy/certs/balto.key
	encode zstd gzip
	reverse_proxy 127.0.0.1:5005
}
```

**Nginx** (`deploy/nginx.conf`). Set `X-Forwarded-For` to the caller's address, because Balto counts its limits by the last entry of that header. Allow bodies of a few megabytes: Balto refuses anything over 2 MB itself.

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name balto.company.internal;
    ssl_certificate     /etc/nginx/certs/balto.crt;
    ssl_certificate_key /etc/nginx/certs/balto.key;
    client_max_body_size 3m;

    location / {
        proxy_pass http://127.0.0.1:5005;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 70s;
    }
}

server {
    listen 80;
    server_name balto.company.internal;
    return 301 https://$host$request_uri;
}
```

Check the result: `https://balto.company.internal/api/health` answers `"status":"ok"`, and the address opens the start page.

## Backups

`balto backup <file>` copies the whole database with SQLite's `VACUUM INTO`. It is safe while Balto runs and gives a file that opens on its own. Restoring is putting that file back as `balto.db` (with Balto stopped and the old `-wal` and `-shm` files removed), with the same pepper.

`deploy/balto-backup.service` and `deploy/balto-backup.timer` make a copy every day at 02:30 into `/var/lib/balto/backups/` and keep the last 14:

```sh
sudo cp deploy/balto-backup.service deploy/balto-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now balto-backup.timer
systemctl list-timers balto-backup.timer
```

The backup service runs as the same dynamic user with the same state folder, so it can read the database. A copy on the same disk is not a backup: copy `/var/lib/balto/backups/` to another machine every day, with the company's usual tool. Restore one now and then on a test machine, and open Balto on it.

### The pepper

The pepper file (`/var/lib/balto/pepper` by default) is the secret mixed into the stored hash of every member token, API token, join secret and device link. Balto creates it on first start and never changes it.

- **Keep a copy with your backups, but stored apart from the database copies**, for example in the company's secret store. A database and its pepper together let someone test guessed tokens offline; the database alone does not.
- **Losing the pepper makes every member token, API token, join link and device link useless.** Members could no longer open their teams, and nobody could join; everyone would have to start over in a new team. There is no way to recover it.
- Do not change it on a running installation for the same reason. To move Balto to another machine, move the data folder and the pepper together.

## Upgrades

1. Build or download the new binary (or image).
2. Make a backup with the backup service, which runs as Balto's own user: `sudo systemctl start balto-backup`. Note the file it wrote in `/var/lib/balto/backups/`.
3. Replace the binary (`sudo install -m 0755 balto /usr/local/bin/balto`) and restart: `sudo systemctl restart balto`. In a container, start the new image on the same volume.
4. At start Balto applies any new migrations, each in its own transaction, and records them in `schema_migrations`. `journalctl -u balto` shows the new version.

Migrations only go forward. To go back, stop Balto, restore the backup from step 2, and start the old binary. The web app is part of the binary, so browsers pick up the new screens at their next load; extensions keep working across an upgrade and resend what they read while Balto was down.

## Moving, or changing the address

- **Another machine:** stop Balto, copy the data folder with the pepper, start the same version there, then upgrade if needed.
- **Another address:** change `--base-url` and the proxy. Old join links and device links point at the old address; an admin rotates the join link (UC-19 A2) and shares the new one. Every member types the new address in their extension (UC-23). Teams, members and history are kept.

## Security checklist

- Balto listens on localhost (or only on the container network), and the proxy is the only way in.
- `--trust-proxy` is set only behind the proxy, and the proxy overwrites `X-Forwarded-For`.
- `--dev` is never set on a server.
- `--allow-create=false` once the team exists, when this Balto serves one team.
- The data folder is readable by Balto alone (`StateDirectoryMode=0700`), and the pepper file is 0600.
- Backups leave the machine; the pepper is stored apart from them.
- The join link is shared only in the team's own channel. If it leaks, an admin rotates it and removes anyone who should not be in the team (UC-19 E2).

## Still to measure (ROADMAP R15)

| Measure | Target | Result |
|---|---|---|
| Binary size | — | Not measured yet |
| Idle memory (RSS), one team of 10 members and 200 MRs | Under 50 MB | Not measured yet |
| Memory under a replay of 10,000 observations | — | Not measured yet |
| The container starting on a clean machine, the app through Caddy with HTTPS | Works | Not checked yet |
