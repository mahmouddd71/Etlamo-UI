# Hosting Weddo

The repository includes a production configuration, a container definition, and an optional email delivery adapter. It has not been deployed or certified for public launch. Production disables local email previews. With the default `WEDDO_MAIL_MODE=disabled`, self-service email verification and password recovery remain unavailable; configure the email provider to enable delivery. Payments continue through the existing operator-reviewed external process; the website does not charge cards.

## Inputs the owner must supply

- A domain and HTTPS reverse proxy with a valid certificate. Preserve the original public `Host` header, redirect HTTP to HTTPS, and restrict direct access to the Node port. The application serves internal HTTP; it does not issue certificates or terminate TLS.
- A persistent local disk for SQLite, writable by the service user. Keep one running application instance with that disk. Do not use an ephemeral/serverless filesystem, multiple replicas, or a shared network filesystem for this setup.
- A separate staging database and approved venue/provider information, packages, prices, availability, deposits, cancellation rules, privacy terms, and customer support contact. The repository includes sample inventory; review or replace it before inviting customers.
- An operator responsible for admin access, backups, restoring a backup into a new database, monitoring, software updates, and payment verification.
- A Resend account, private API key, and verified sending domain before enabling customer verification/recovery emails. A payment provider and reviewed integration are needed only if online payment collection is added.

## Configuration

No package installation or frontend build is needed to run the source. Use Node.js 24 or newer. `npm start` retains the loopback-only local preview and its `.data/weddo.sqlite` database.

Copy `.env.example` to a private configuration file outside the repository, change the origin and storage path, and start using:

```sh
node --env-file=/private/path/weddo.env scripts/server.mjs
```

The environment file is not loaded automatically by `npm start`.

| Setting | Required production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `WEDDO_ALLOW_PRODUCTION` | `true`; explicit acknowledgement of this hosting setup |
| `WEDDO_HOST` | Explicit listen address, e.g. `127.0.0.1` behind a same-host proxy or `0.0.0.0` inside a private container network |
| `PORT` | Integer 1–65535; default 4173 |
| `WEDDO_PUBLIC_ORIGINS` | Comma-separated exact HTTPS origins, e.g. `https://weddo.example,https://www.weddo.example`; no trailing slash, paths, credentials, or wildcards |
| `WEDDO_DB_PATH` | Absolute SQLite file path on persistent storage outside the application directory, e.g. `/data/weddo.sqlite` |
| `WEDDO_MAIL_MODE` | `disabled`, or `resend` after setting up delivery; `preview` is allowed only in local preview |
| `WEDDO_MAIL_FROM` | Required for `resend`; a bare verified sender address, e.g. `hello@weddo.example` |
| `RESEND_API_KEY` | Required for `resend`; keep it only in the private service configuration |
| `WEDDO_TRUST_PROXY` | `false`; forwarded headers never decide origins or cookie security |
| `WEDDO_TRUSTED_PROXIES` | Optional comma-separated exact socket peer IPs; see below |

The service rejects invalid production configuration before opening the database. Allowed hosts come from the configured HTTPS origins. Session cookies receive `Secure` in production; mutations still require both an allowed Origin and the CSRF token. The reverse proxy must overwrite/preserve `Host` correctly. Do not expose the internal HTTP listener publicly.

For real email, select `WEDDO_MAIL_MODE=resend` and supply both sender and API key. Provider credentials and delivery status must be checked on staging before inviting users. The application includes a durable mail outbox so queued messages survive restarts; restrict operator access to it because verification and recovery messages contain account links. Keep preview mode for local development. Never expose the local mail preview tool or copy a development database into a public service.

Rate limits use the socket peer by default. With a proxy, configure `WEDDO_TRUSTED_PROXIES` to the exact IP addresses from which that proxy connects to Node. Only those peers can supply a single valid `X-Real-IP`. The proxy must overwrite this header; never forward a client-supplied value. For a same-host Nginx proxy, use `proxy_set_header X-Real-IP $remote_addr;` and preserve `Host`. Keep the Node port private. CIDR ranges, hostnames and wildcard trust are rejected; arbitrary `X-Forwarded-For`, forwarded hosts and forwarded protocols are never trusted. Without the allowlist, users behind the same proxy share the socket rate limit. Retain request limits at the proxy too.

### Delivering queued mail

The website queues mail; an operator must schedule the bounded worker, for example once per minute with the same private environment and database:

```sh
node --env-file=/private/path/weddo.env scripts/deliver-mail.mjs
```

Each run processes at most 25 eligible messages. It retries transient failures with the same provider idempotency key, at most five attempts, inside a 23-hour delivery window. Expired/revoked security links and withdrawn quote revisions are skipped. Sent/expired message bodies are cleared; restrict access to unexpired outbox contents. Do not run separate workers against different copies of the database. The API status `SENT` means the provider accepted the request; inbox delivery and bounces need provider monitoring. Check failed rows and the customer order's mail status on staging. A message already accepted by a provider cannot be recalled. No live delivery was tested without owner credentials.

## Container

The Dockerfile uses the [official Node.js image](https://hub.docker.com/_/node), runs as the existing non-root `node` user, copies only application paths, and uses `/data` for persistent records. No dependencies are installed. Building the image requires access to the image registry unless the base image is already cached.

After setting the private environment file to use `/data/weddo.sqlite`:

```sh
docker build -t weddo .
docker volume create weddo-data
docker run -d --name weddo --restart unless-stopped \
  --env-file /private/path/weddo.env \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 100 --memory 512m --cpus 1 \
  --mount source=weddo-data,target=/data \
  -p 127.0.0.1:4173:4173 weddo
```

Run the HTTPS reverse proxy on the host and send traffic to `127.0.0.1:4173`. Keep `WEDDO_HOST=0.0.0.0` inside this container. A named volume created by this image starts with the data directory owned by the non-root service user. A bind mount must be prepared for UID/GID 1000 by the operator. Do not mount credentials or host sockets into the application container.

`GET /api/health` performs a database check and returns only `{ "ok": true, "mode": "production" }`. Its request must use a configured public Host; the built-in container health check does this. This reports process/database availability, not successful email delivery, payment processing, or launch readiness. Request headers and bodies have bounded receive timeouts using [Node's HTTP server options](https://nodejs.org/download/release/latest-v24.x/docs/api/http.html).

## Backup, update, and rollback

Use the existing backup command with an explicit destination on a separate persistent backup disk:

```sh
WEDDO_DB_PATH=/data/weddo.sqlite node scripts/database.mjs backup /backups/weddo-2026-10-31.sqlite
```

For a container, mount the backup destination only into an operator-run backup job using the same application image and data volume. The normal web container does not need access to backup storage. Protect backups because they include personal data and password hashes. Schedule backups, copy them off the application host, define retention, and perform an actual restore rehearsal.

To restore, stop the service, use `scripts/database.mjs restore <backup> <new-database-path>`, set `WEDDO_DB_PATH` to that new file, and start the service. Existing files are never overwritten. Keep the old database and application image until the replacement is verified. Database schema changes happen on startup; do not roll an older image back over a migrated database without a compatible backup.

Before each release, run `npm test`, `npm run check`, and test the customer/admin journey on staging, including permissions, quote changes, date conflicts, external payment review, browser refresh, and mobile use. Rebuild the base image for security updates. Validate the actual TLS/proxy/storage/email configuration before public launch. No hosting accounts, external credentials, live emails, payments, or public deployment were created as part of these files.
