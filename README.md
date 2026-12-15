# Vertile Flags

Self-host a [GO Feature Flag](https://github.com/thomaspoignant/go-feature-flag) relay
with a local web console and [OpenFeature](https://openfeature.dev/) clients.
The console opens on **Production** for live users. **Local** uses the existing
`development` key for each product. A server selects its flag set with its credential.
Both can use the same hosted endpoint. The console keeps the credentials out of the browser.

| Console | Flag set | Server key |
| --- | --- | --- |
| Production | `<product>/production` | `.private/<product>-production.key` |
| Local | `<product>/development` | `.private/<product>-development.key` |

Local changes affect every app connected to that service with the same development key.
Use an isolated Docker instance for a private test. Its files are independent of the hosted database.

## Operate the service

Run from this directory with Node 24 and Docker Compose:

```sh
node setup.mjs
docker compose up -d
docker compose ps
```

Open [the local console](http://127.0.0.1:10311/). Select an environment and change a default.
Production changes require confirmation. The relay polls every second. Allow up to five more
seconds for the Node client cache. On first setup, the sample product is copied from
[examples/flags.json](examples/flags.json). Try changing `notes.create` in development.

```sh
curl -fsS http://127.0.0.1:10310/ofrep/v1/evaluate/flags/notes.create \
  -H "Authorization: Bearer $(cat .private/template-development.key)" \
  -H 'Content-Type: application/json' -d '{"context":{"targetingKey":"service"}}'
```

Live settings in `flags/` and credentials in `.private/` are ignored by Git. Back up both
directories securely. A fresh set of keys requires reprovisioning consumers. Keep the console
on loopback. For remote consumers, expose only the single-flag evaluation route over HTTPS.
On macOS, `bash ops/tunnel.sh flags.example.com` provisions a Cloudflare Tunnel with this
restriction. Requires an authenticated cloudflared CLI, jq and a hostname you control.

## Owner-only HTTPS console

The default console accepts only local host names. To require Vertile Auth, provision a
confidential client with PKCE, Google as its only provider and closed registration. Disable
Google sign-up at the issuer and pre-register the owner's verified Google identity. Register
the exact callback URL `https://flags.example.com/auth/callback`. Configure the console in
`.private/console.env` (mode 0600), then recreate the console container.

```dotenv
CONSOLE_ORIGIN=https://flags.example.com
AUTH_ISSUER=https://auth-flags.example.com
AUTH_CLIENT_ID=vertile-flags
AUTH_CLIENT_SECRET=replace-with-confidential-client-secret
AUTH_OWNER_SUB=replace-with-pre-provisioned-issuer-user-id
```

Route only `/`, `/flags`, `/auth/callback` and `/auth/logout` to port 10311, preserving the
public Host header. Keep the OFREP route on port 10310. Never rewrite an external request's
Host to localhost. With remote access configured, the local root redirects to HTTPS and
local management requests are denied. The server exchanges a one-time code, checks the
issuer's verified userinfo against the configured subject and keeps sessions in memory for
up to eight hours. Signing out or restarting the console invalidates the session.

## Deploy from main on macOS

Use a separate checkout for the running service. Provision it once with the commands above.
From a clean checkout on main with a trusted GitHub origin, run `bash ops/install-macos.sh`.
The login agent checks origin/main every 30 seconds and applies fast-forward updates with
Docker Compose. Only trusted maintainers should have write access to main. The agent does not
execute pull request branches. Keep the login session and Docker running. Runtime settings
survive releases. New products require the provisioning step below.
Run the installer again after changing the deployment script.
Check `~/Library/Logs/ai.vertile.flags.deploy.log` and `.private/deployed-sha` for status.

## Add a product

1. Add a directory under `flags/` with `production.json` and `development.json`.
   Use the same keys across environments. Start from a single boolean such as
   `{"editor.preview":{"variations":{"on":true,"off":false},"defaultRule":{"variation":"off"}}}`.
   Keep secrets and personal data out of flag files.
2. Run `node setup.mjs` and `docker compose up -d --force-recreate relay console` when adding a product
   or changing the environment list. Setup reuses the matching keys and ignores unused files.
   Existing sets pick up edits to their flags without a restart.
3. Provision the matching `.private/<product>-<environment>.key` as the server secret
   `VERTILE_FLAGS_KEY`. Set `OFREP_ENDPOINT` to `http://127.0.0.1:10310` on this host or
   `https://flags.example.com` elsewhere. Use no trailing slash. Do not ship a key in browser,
   mobile or desktop builds. Provision managed installations separately.
4. Check permissions first. Evaluate the flag on the server before taking action. Return only
   the boolean or resulting capability to clients. Keep a safe code default. Use false for
   unreleased features and preserve current behaviour for existing features. Verify both states
   in development, the denied request and the cold default before release.

## SDK contract

Use OpenFeature with the OFREP provider for supported server languages. The common evaluation
context is `{"targetingKey":"service"}`. This standard covers product-wide switches. Never use
these global caches for user targeting, permissions, entitlements or emergency access control.
A stale value can persist for the life of a process during an outage.

- **Node / Vercel Functions / Lambda** — copy [flags.ts](sdk/flags.ts) into the server and install
  `@openfeature/server-sdk@1.23.0` and `@openfeature/ofrep-provider@0.2.5`. Use
  `await flag('editor.preview', false)`. Only the runtime needs the two environment variables.
  Warm processes reuse the last decision. No background polling or sidecar is required.
- **Cloudflare Workers / Vercel Edge** — import [createFlags](sdk/edge.mjs). Use
  `createFlags(env.OFREP_ENDPOINT, env.VERTILE_FLAGS_KEY)` once per environment and reuse the
  returned function across requests within the isolate. Its cache is memory-only. A cold isolate
  needs the relay for a fresh value. Keep secrets in server bindings.
- **Go, Rust, Java** — runnable OpenFeature examples in [Go](sdk/go/main.go),
  [Rust](sdk/rust/src/main.rs) and [Java](sdk/java/src/main/java/Example.java). Use the template
  development credentials for these examples. They print the `notes.create` decision. Run
  `go run .`, `cargo run --locked` or
  `mvn compile org.codehaus.mojo:exec-maven-plugin:3.5.0:java -Dexec.mainClass=Example`
  in the corresponding directory. The examples use direct evaluation without a stale cache.
- **C++17** — [flags.hpp](sdk/cpp/flags.hpp) uses libcurl and json-c. Link with
  `-lcurl -ljson-c`, initialise libcurl once, then call `vertile::flag("editor.preview", false)`
  outside render loops. It returns the fallback on errors.
- **Other runtimes** — POST `/ofrep/v1/evaluate/flags/<key>` with Bearer authentication,
  `Content-Type: application/json` and `{"context":{"targetingKey":"service"}}`. Accept only
  HTTP 200 with a boolean `value`. Bound the request time and keep redirects disabled.

## Deploy on Vercel with Postgres

The Vercel project serves the console and the same authenticated single-flag OFREP
endpoint using Functions. A Postgres schema stores flag sets, boolean defaults and console
sessions. No scheduled jobs, background polling or object storage are required.

1. Apply `schema.sql` to the target database and run `node ops/import-flags.mjs <existing-service-directory>`
   with a direct `DATABASE_URL`. Use a fresh schema. The import hashes the existing keys
   and preserves the current flag values. It accepts global on/off flags.
2. Deploy the Flags-specific Vertile Auth instance separately, using its dedicated database
   and the existing issuer origin, client registration, Google callback and owner subject.
   Route only the issuer's discovery, login and OAuth endpoints and assets.
3. Set the five owner-only environment variables above and a pooled `DATABASE_URL` in
   the Flags project. Point the existing console domain at that project. Both Vercel
   projects can use the same Neon project with separate logical databases and credentials.
4. Check the public API with the existing credentials against the migrated values, test the
   console login and verify a separate product's key cannot evaluate the selected flag.
