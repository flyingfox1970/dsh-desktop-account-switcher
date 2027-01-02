# dsh-desktop-account-switcher

Multi-account switcher for the DeepSeek Harness desktop app. Keep several DeepSeek accounts as encrypted snapshots and switch with one click — no browser sign-in round-trip every time.

[中文说明](README.zh.md)

- Snapshots live in `~/.dsh/account-switcher/accounts.json`, encrypted with AES-256-GCM; the key is kept in DSH's own credential store (no second plaintext copy)
- Switching rewrites the `deepseek-account-platform/default` grant record; the account service watches `credentials/record-updated`, so the signed-in account changes **immediately**
- **Every account keeps its own interface**: workspaces, the session list and the conversations themselves (`storages/workspace.json`, `storages/session_projcache/`, `sessions/`) are stored per account and moved in place on a switch. DSH holds those records in memory for the life of the process, so the switch closes the app and reopens it on the target account's data
- The account list lives inside the official sidebar account menu: one extra "Accounts" block on top, each row with the account's avatar and display name, the signed-in account ticked
- Avatars and names are copied from the profile the official account page already loaded at save time (the active row also follows the live profile); the plugin issues no request for them
- The renderer only ever sees name / avatar URL / active flag — never the token
- Chinese and English copy, following the DSH language setting

## Install

From the plugin market: search for `account switcher`.

Local development (link):

```jsonc
// ~/.dsh/profiles/desktop/package.json
{
  "dependencies": { "dsh-desktop-account-switcher": "link:D:/path/to/dsh-desktop-account-switcher" },
  "dsh": { "profile": { "bundles": ["…existing bundles", "dsh-desktop-account-switcher"] } }
}
```

Run `pnpm install` in the profile directory and restart DSH. The plugin registers an **Account switcher** page under Settings and adds an "Accounts" block to the official sidebar account menu.

## Use

### The account menu (recommended)

Click the account avatar at the bottom-left of the sidebar; the official menu gains an "Accounts" block on top:

| Row | Effect |
| --- | --- |
| Account list | Avatar + display name, the active account carries a ✓; clicking another switches, and the app restarts with that account's workspaces and sessions |
| Save this sign-in | Shown while the current sign-in is not saved yet; the name defaults to the profile's display name. New sign-ins are usually **saved automatically** (when the menu or settings page opens) — this row is just the fallback |
| More accounts… | Expands a management view inside the menu: rename / delete, `‹` goes back |
| Settings / Feedback / Sign out | The official rows, untouched |

Rename and delete live under Settings → **Account switcher** (reachable through the menu's own Settings row).

The signed-in account's display name in the menu **follows the official profile nickname** (matching the sidebar's sign-in area at the bottom; official wins). Other rows show the name saved with the snapshot. A hand-typed name gets refreshed by the official nickname whenever that account is the signed-in one.

### Settings page

1. Sign in to an account in DSH as usual
2. Open Settings → **Account switcher**, name it, press **Save account**
3. For a second account: **Sign out** → sign in with the other account → save again
4. Press **Switch** on any row; the app restarts and opens that account's interface

The first time this version runs it binds the sessions already on disk to the account signed in at that moment, so nothing existing is lost: other accounts start from an empty workspace.

## Data & privacy

| Item | Location |
| --- | --- |
| Account snapshots (with tokens) | `~/.dsh/account-switcher/accounts.json` (AES-256-GCM) |
| Snapshot key | credential record `dsh-account-switcher/vault-key` (kept from before the rename; historical keys unaffected); falls back to `vault.key` (0600) in the same directory |
| Per-account interface data | `~/.dsh/account-switcher/interface/<accountId>/` — that account's `workspace.json`, `session_projcache/` and `sessions/` while another account is active |
| Which account owns the live data | `~/.dsh/account-switcher/interface.json` (account id only) |
| Active sign-in | `deepseek-account-platform/default`, owned by `@deepseek-ai/dsh-deepseek-account` |

The per-account entries stay plain, exactly as DSH itself stores them — the plugin only decides which set is mounted under `~/.dsh`. Settings, installed plugins, model configuration, attachments and schedules remain shared across accounts.

All routes are same-origin (`/__dsh-desktop-account-switcher/*`) and only answer the local renderer; the plugin makes no outbound network calls.

## Options

| Field | Default | Meaning |
| --- | --- | --- |
| `dataDir` | `~/.dsh/account-switcher` | snapshot directory, overridable via `config` in `cordis.patch.yml` |

## Limitations

- **The account block is injected at runtime**: the official `settings.launcher` is a single-occupant slot whose rows are hard-coded in the official package, so no plugin extension point exists. The block is mounted into the official popup when it opens; if a future build changes the trigger/popup markers the injection backs off and a standalone "Switch account" row returns at the sidebar foot.
- **A switch restarts the app** (a few seconds): DSH keeps the workspace registry and session list in memory and offers no hot reload, so the interface data can only be exchanged while the process is down. A detached worker waits for the app to exit (force-ending it by image name if it ignores the request for a minute), swaps the three entries, and starts DSH again. Force-ending may drop unsaved input; stop what you are doing before switching, and do not open a second DSH window meanwhile.
- One account is signed in at a time: a switch replaces credentials, it does not multiplex sessions
- A running agent task is interrupted by the restart — switch between long tasks
- If the server invalidates a token, that snapshot lands signed-out — sign in again and re-save it
- The device identity record (`deepseek-account-platform/device`) is shared on purpose and never swapped
- Deleting an account also deletes its interface data; that account's sessions are gone with it
- Deleting the **currently signed-in** account is special: its interface data is the live set mounted under `~/.dsh` right now, and deleting the snapshot does not touch it. On the next switch it is archived — together with the live set — into an unclaimed `who-…/` directory: not lost, but no longer owned by any account
- Interface archives identify people by issuer + **official profile nickname**: two accounts with the same nickname under the same issuer are treated as one person and share one archive. To keep them apart, use accounts from different sites, or change one of the official nicknames
- Non-default install path: set the `DSH_APP_EXE` environment variable to the app binary (`.exe`); it is used to relaunch after a switch
- Snapshot self-heal: when the page reports `snapshot-unreadable` (the snapshot cannot be decrypted — key mismatch or corrupted file), back up `~/.dsh/account-switcher/accounts.json`, delete it and restart DSH to start over; existing interface data is unaffected
- **Verified on Windows only**: stopping the app (ending the Electron main process) and starting it again follow Windows behaviour, and the `taskkill` fallback is Windows-specific; the same path should work on macOS / Linux but has not been tested there

## Upgrading (1.6.4+)

- Identity claim now uses the **official profile nickname** only: if you typed a custom name in the save dialog before, re-save the account once after upgrading to align (same snapshot entry, token and interface data unchanged)
- If two accounts used to be merged into one identity because of hand-typed names (sharing one archive), the old archive is still under `~/.dsh/account-switcher/interface/who-…/`; after re-saving, rename that directory manually to the new identity's `who-…`

## Publish

Published on npm as [`dsh-desktop-account-switcher`](https://www.npmjs.com/package/dsh-desktop-account-switcher); source lives on [GitHub](https://github.com/flyingfox1970/dsh-desktop-account-switcher), mirrored on [Gitee](https://gitee.com/flyingfox1970/dsh-desktop-account-switcher). The shorter `dsh-account-switcher` is taken by another package.

```bash
npm install dsh-desktop-account-switcher
```

To publish a new version — one command bumps the version, commits, pushes to Gitee, publishes and verifies:

```bash
npm run release                # patch by default; add minor / major
npm run release -- --dry-run   # print the plan, change nothing
```

The manual equivalent, if you prefer:

```bash
npm version patch                                     # same version can never be published twice
git push
npm publish --registry=https://registry.npmjs.org --otp=<6-digit code>   # mirrors are read-only; the account has 2FA
```

Full walkthrough — Gitee 2FA and personal access tokens, npm 2FA, and an error lookup table — is in [PUBLISHING.zh.md](./PUBLISHING.zh.md) (Chinese).

## License

MIT
