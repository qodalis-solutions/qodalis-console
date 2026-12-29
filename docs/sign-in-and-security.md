# Sign-in and security

How people sign in to the Console, the host-app handoff, and the security model.

## Sign-in

| Server setup | How you sign in |
| --- | --- |
| With the users plugin (protected server) | A server account with the `admin:access` permission. Members of `admin` have it; grant it to another group with `groupmod ops --grant=admin:access`. |
| Without the users plugin | The admin plugin's own credentials, set in code or through the variables below. |
| Users plugin with an external auth adapter (`UseExternalAuth`) | The host application's own sign-in, see [Sign in with the host app's session](#sign-in-with-the-host-apps-session). The password form is not shown. |

| Variable | Default | Purpose |
| --- | --- | --- |
| `QCLI_ADMIN_USERNAME` | `admin` | Admin user name |
| `QCLI_ADMIN_PASSWORD` | `admin` | Admin password |
| `QCLI_ADMIN_JWT_SECRET` | random per start | Secret that signs Console tokens |

The servers log a warning at startup while the default credentials are in use. Change them for anything that is not a
local test.

On startup the Console asks `GET /api/v1/qcli/auth/mode` which sign-in to show. Servers without that endpoint
(404) or that can't be reached are treated as `password`.

## Sign in with the host app's session

When the server's users plugin delegates authentication to your application, `/auth/mode` answers
`{ "mode": "external", "signInUrl": "…" }` and the Console:

- shows **Sign in at `<signInUrl>`** with a **Retry** button instead of the username/password form (or, without a
  `signInUrl`, tells users to sign in through the host application);
- goes to that screen on any 401 (an expired host token, for example);
- never sends or advertises the static `QCLI_ADMIN_USERNAME`/`QCLI_ADMIN_PASSWORD`: the server answers its login
  endpoint with 501 in this mode.

**Handoff.** The host opens the Console with its bearer token in the URL fragment:

```ts
// In the host app, for a signed-in admin
window.location.href = `/qcli/admin/#token=${encodeURIComponent(accessToken)}`;
```

A fragment is never sent to servers or written to their logs. On startup the Console reads `#token=`, stores it as
its admin token (`localStorage['qcli_admin_token']`), removes it from the address bar with `history.replaceState`
(other fragment parameters are kept) and sends it as `Authorization: Bearer …` on every API call. The server's
external auth adapter validates it like any other request from the host. If the host's adapter authenticates with
its own cookie instead, the Console needs no handoff: **Retry** checks the session again.

Anyone can craft a link with their own session token, so the Console stores a `#token=` silently only when it was
expected:

- **The sign-in it started.** When the person clicks a provider button or the link to your `SignInUrl`, the Console
  stores a random single-use nonce (10 minutes) and puts it in the URL it asks to come back to
  (`…/qcli/admin/?handoff=<nonce>`; your sign-in page returns to that `returnTo` as it is, with `#token=`). The token is
  accepted only when the returning URL carries the same `handoff`. Any Console load without a token, a failed sign-in
  and a page restored from the back/forward cache forget the nonce.
- **A full page load opened from your own pages.** `document.referrer` on the Console's own origin or on the origin of
  the `SignInUrl` is trusted too, so a host application can open `/qcli/admin/#token=…` itself. This trusts **every
  page of those origins**: do not show outsiders' links to the Console there without `rel="noreferrer"`. A change of
  the fragment of an open page never trusts the referrer.

Anything else (a pasted link, an unknown site) stores nothing: the Console asks once ("Sign in from a link? … Continue
as <name>") and continues only when the person agrees. So **open the Console from your own origin without
`noreferrer`** (no `rel="noreferrer"`, no `window.open(url, '_blank', 'noreferrer')`, no `Referrer-Policy: no-referrer`
on the page), or the visitor confirms once.

Server side, set the sign-in page with the admin plugin's `SignInUrl` option (.NET:
`AddAdmin(o => o.SignInUrl = "https://app.example.com/sign-in")`): an absolute http(s) URL or a root-relative path.

## Security

- On protected servers the Console token is a server session: **Sign out** ends it
  (`DELETE /api/v1/qcli/sessions/current`), and revoking the session elsewhere (`session-kick`, disabling the user)
  signs the Console out on its next request.
- WebSocket connections (events, terminal) on protected servers never put the token in the URL. Each connection
  first gets a single-use ticket from `POST /api/v1/qcli/sessions/ws-ticket`. Servers without the users plugin still
  accept `?token=`.
- The Console is served from the server's own origin, so no CORS configuration is needed.
- `ssh` from the embedded terminal follows the server's remote shell policy; see the server READMEs.
- **Content-Security-Policy.** The built `index.html` carries a strict policy as a `<meta http-equiv>` tag
  (`csp.ts`, added by `vite build` only, so `npm run dev` and HMR are unaffected):

  ```
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://unpkg.com https://cdn.jsdelivr.net;
  style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.jsdelivr.net; font-src 'self';
  connect-src 'self' https://plugins.qodalis.com https://registry.npmjs.org https://unpkg.com https://cdn.jsdelivr.net;
  worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'
  ```

  Plugins' pages run inside the Console with the signed-in admin's token, so every request stays on the server's
  origin, apart from the read-only package hosts the embedded terminal's `pkg add` uses (the plugin store, the npm
  registry, unpkg and jsDelivr): `fetch`, WebSockets (same-host `ws:`/`wss:` are covered by `'self'`), images,
  beacons, forms, frames and scripts to or from any other origin are blocked. `'wasm-unsafe-eval'` lets the terminal run the CLI's WebAssembly;
  `'unsafe-eval'` is not allowed. Consequence: images (branding icon) must be served by the server itself, be
  `data:` URLs or come from jsDelivr (others fall back to the default icon). `frame-ancestors` has no effect in a meta tag: a server that wants to forbid framing
  sends it as a response header.
- **Installing a Console plugin (`console:install`, or `dashboard:install` as servers before the rename call it) amounts to full admin**: its code runs in the Console page
  with the signed-in admin's session, and can call every API that admin may. The policy above stops it from sending
  data elsewhere, not from using the session. Install only from publishers you trust.
