# BIT (Browser Interactions Testing)

Playwright-based end-to-end tests for the Bitwarden browser extension's content-script-injected experiences: autofill, inline menu, and notification bar. Tests run against real MV3 builds loaded as unpacked extensions in Chromium, using static HTML form patterns hosted by a local [test-the-web](https://github.com/bitwarden/test-the-web) site.

## Key Concepts

- **Test Pages** (`PageTest`) — Declarative objects in the `testPages` array defining a URL, input selectors, expected fill values, and skip/behavior flags. This array is the single source of truth for all static test scenarios.
- **Page Ciphers** (`PageCipher`) — Vault items seeded for each test page. Must stay **1:1** with `testPages`.
- **Inline Menu** — The extension's overlay UI (`button.html`/`menu.html`) injected into page iframes when an input is focused.
- **Notification Bar** — The extension's `notification/bar.html` iframe injected after form submission to prompt saving or updating credentials.
- **Message Autofill** — A "blind" autofill triggered via `chrome.tabs.sendMessage` without user interaction with the inline menu.
- **skipTests** — Per-page mechanism to mark known failures with a ticket number (e.g., `PM-8693`). **Never use `test.skip()` in spec files.**
- **onlyTest** — Debug flag on a `PageTest` entry; when set and debug mode is active, only that page runs.

## Architecture

- `pretest` compiles `tests/` (TS) into `tests-out/` (JS)
- Playwright launches Chromium with `--load-extension`
- `fixtures.browser.ts` logs into vault, exposes context
- All static specs loop over `testPages` via `getPagesToTest()`. They use the `test-the-web` static website, served locally.
- `doAutofill(background, sender)` triggers fill via `chrome.tabs.sendMessage`. `sender` selects the cipher type, set it via `PageTest.autofillCommand`.

## Key Principles

1. **Data-driven tests**: All test behavior is defined in the `testPages` and `pageCiphers` arrays. Spec files contain no page-specific logic.
2. **Single worker**: Tests run with `workers: 1` due to MV3 extension constraints (one extension instance per browser context).
3. **Chromium only**: No Firefox/WebKit support.
4. **pnpm for this repo, npm for the repos it clones**: Use `pnpm` (version and integrity hash pinned by `packageManager` in `package.json`; run `corepack enable` once so Corepack activates it) for BIT's own dependencies and scripts. The `clients` and `test-site` (test-the-web) checkouts, and the globally installed `@bitwarden/cli`, are still npm-based — keep `npm` for those. Dependency build scripts are blocked unless approved in `pnpm-workspace.yaml` (`allowBuilds`).

## Adding a New Test Page

1. Create the HTML page in [test-the-web](https://github.com/bitwarden/test-the-web)
2. Add a `testPages` entry in `constants/test-pages.ts` — see existing entries for shape
3. Add a matching `pageCiphers` entry in `constants/vault-ciphers.ts` — URLs and field values must match
4. Re-seed the vault: `pnpm run seed:vault:ciphers`
5. Run tests to verify: `pnpm run test:static` or `pnpm run test:static:experimental`

## Patterns

- **Iframe inputs**: Use an async `selector` function returning `page.frameLocator(...).locator(...)`. Add `preFillActions` for setup like dialog acceptance. See the `iframe-login` entry in `constants/test-pages.ts`.
- **Multi-step forms**: Link inputs with `multiStepNextInputKey` to press Enter between steps. See the `hidden-login` entry in `constants/test-pages.ts`.
- **Known failures**: Always use `skipTests` on the `PageTest` entry with a ticket number comment. Never use `test.skip()` in spec files.
- **Expected non-fill**: Use `shouldNotAutofill`, `shouldNotHaveInlineMenu`, `shouldNotTriggerNewNotification` flags to express **expected behavior**, not failures.
- **`defaultGotoOptions` and `defaultWaitForOptions`**: Always use these from `constants/settings.ts` instead of custom timeouts.
- **Non-login ciphers**: Set `autofillCommand` on the `PageTest` entry; it defaults to `Login`.
- **Established static test suite**: This suite runs autofill correctness tests during CI on the clients repository. These tests are located in `tests/static`.
- **Experimental test suites**: These suites are not reliable enough to execute during continuous integration. Experimental suites do not have a single location, and may consist solely of alternate configurations or environment variables. Use experimental test suites to develop new suites and harnesses.
- **Performance tests**: Consult [Benchmarking](../docs/benchmarking.md) when writing a performance test.

## Running Tests

```bash
# Established static test suite
pnpm run test:static           # headed
pnpm run test:static:debug     # with Playwright inspector

# Experimental test suites
pnpm run test:static:experimental        # headed
pnpm run test:static:experimental:debug  # with Playwright inspector
pnpm run test:static:headless            # headless tests are currently broken with MV3

# Fill assist rule fallback (experimental; needs `pnpm run start:fill-assist-rules` running — see ../constants/fill-assist/README.md)
pnpm run test:fill-assist
pnpm run test:fill-assist:debug

# Individual test suites
pnpm run test:static:autofill
pnpm run test:static:inline-menu
pnpm run test:static:notification
pnpm run test:static:triggers

# Single spec file
pnpm run pretest && NODE_EXTRA_CA_CERTS=ssl.crt pnpm exec playwright test tests/static/autofill-forms.spec.ts

# Public (live site) tests — NEVER run these; they hit real external sites
pnpm run test:public:debug

# Accessibility tests
pnpm run test:a11y:browser
pnpm run test:a11y:web

# Utilities
pnpm run flightcheck           # check environment prerequisites
pnpm run prettier:fix          # format all files
pnpm run typecheck             # typecheck scripts/ and tests/
pnpm run setup:install         # generate and write BW_INSTALLATION_ID / BW_INSTALLATION_KEY
pnpm run setup:crypto          # generate and write crypto values to .env
pnpm run setup:flags           # sync feature flags from REMOTE_VAULT_CONFIG_MATCH into flags.env
pnpm run setup:flags:ci        # write the explicit FEATURE_FLAGS JSON (set by CI workflow input) into flags.env
pnpm run setup:vault           # create account + seed vault
pnpm run seed:vault:ciphers    # seed vault only (account must exist)
pnpm run seed:vault:import     # import a vault JSON file (requires VAULT_IMPORT_FILE)
```

## Debug Helpers

- Set `onlyTest: true` on a `testPages` entry to run only that page (debug mode only)
- Set `START_FROM_TEST_URL=<url>` env var to skip pages before the specified URL

## Security Rules

1. **No real credentials in test data**: All vault passwords are fake (e.g., `"fakeBasicFormPassword"`). Prefix test credential values with `fake`.
2. **No secrets in source**: Crypto material, master password hashes, and API keys live only in `.env` (gitignored). Generated by `pnpm run setup:crypto` — never set manually.
    - `VAULT_EMAIL` is used as a PBKDF2 salt and as a seeding value for generating the install keys — changing it invalidates `MASTER_PASSWORD_HASH` and requires manually removing the generated crypto vars from `.env`, running `pnpm run setup:crypto`, and starting fresh with a new DB.
3. **Zero-knowledge invariant**: Account creation in `create-account.ts` sends a pre-hashed master password and encrypted key material — never the plaintext password — to the server API.
4. **Downloads disabled**: The browser fixture sets `acceptDownloads: false`.

## Do / Don't

- **DO** keep `testPages` and `pageCiphers` arrays in sync (1:1 correspondence)
- **DO** use `preFillActions` for setup steps needed before interacting with an input
- **DO** use async locator functions in `selector` for inputs inside iframes or shadow DOM
- **DON'T** add page-specific test logic in spec files — all behavior belongs in `testPages` data
- **DON'T** hardcode extension IDs or URLs — use `extensionId` from the fixture
- **DON'T** use parallel workers — MV3 requires `workers: 1`
- **DON'T** commit `.env` or crypto values
