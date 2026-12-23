# Fill assist broken-rule fixtures

Shared fixtures for the fill assist M3.5 rule fallback ([PM-44988](https://bitwarden.atlassian.net/browse/PM-44988), epic PM-40090). When a targeting rule matches a URL but fails qualification, the extension should fall back to heuristic autofill. These fixtures reproduce each known failure mode against local [test-the-web](https://github.com/bitwarden/test-the-web) pages, plus controls where the rule should still qualify.

The automated suite runs these fixtures on demand and in CI. Manual QA uses the same fixtures before each release (see [Manual release checks](#manual-release-checks)).

## Layout

| File | Purpose |
| --- | --- |
| `test-pages.ts` | One `FillAssistPageTest` per case: URL, inputs, the rule served for that URL, its source, and the expected result with the fallback flag on and off |
| `rules.ts` | Builds the Forms Map (`forms.v1.json`) and release manifest (`manifest.json`) from the cases |
| `vault-ciphers.ts` | Vault items for fixture pages not already covered by the local `pageCiphers` |
| `../../scripts/serve-fill-assist-rules.ts` | Serves the generated feed on port 8000 (`pnpm run start:fill-assist-rules`) |
| `../../tests/fill-assist/rule-fallback.spec.ts` | Automated suite |

### How rules are keyed

Each case's URL is a test-the-web page plus a fragment, for example `/forms/login/simple/#b1`. The rules server turns that into `hosts["<test-site host:port>"].pathnames["/forms/login/simple"].fragments["#b1"]`. This lets several cases share one page with different rules. The host key comes from `PAGES_HOST` and `PAGES_HOST_PORT`, so it always matches the local test site.

The plain page URL (no fragment) has no rule, so the static suites are unaffected even with fill assist turned on.

The generated Forms Map follows map-the-web's `forms.v1.schema.json` at schema version `1.1.0` (release `v20261110.1`). To inspect it, run `pnpm run start:fill-assist-rules --print`.

## Cases

**B** = the rule misses and the heuristic fallback fills. **Q** = the rule qualifies and no fallback runs. **G** = behavior guard. "Flag off" is the pre-M3.5 behavior with `fill-assist-rule-fallback=false`. With the flag off, no qualification runs, so no qualification log or event appears.

| ID | Case | Page | Flag on | Flag off |
| --- | --- | --- | --- | --- |
| B1 | Selector matches nothing (site redesign) | `/forms/login/simple` | Fallback fill, `structural` | Username empty |
| B2 | Selector resolves to `<input type="hidden">` | `/forms/login/hidden-type-input-login` (pending) | Fallback fill, `structural` | Password empty |
| B3 | Selector resolves to a CSS-hidden honeypot | `/forms/login/login-honeypot` | Fallback fill, honeypot empty, `structural` | Real password empty |
| B4 | Every selector alternative fails | `/forms/login/simple` | Fallback fill, `structural` | Username empty |
| B5 | Multi-element selector partly missing | `/forms/login/simple` | Fallback fill, `structural` | Username not asserted |
| B6 | Shadow DOM `>>>` selector fails | `/forms/login/shadow-root-inputs` | Fallback fill, `structural` | Username empty |
| B7 | Google Identity Services-shaped shadow DOM, one segment missing | `/forms/login/gis-shadow-login` (pending) | Fallback fill, `structural` | Username empty |
| B8 | Rule omits a fillable field in the same form | `/forms/login/simple` | Fallback fill, `in_scope_extras` | Username empty |
| B9 | First-hop iframe missing | `/forms/login/iframe-login` | Iframe filled, `structural` | Iframe filled by its own heuristics |
| B10 | Parent miss dispatches the fallback to the iframe | `/forms/login/iframe-login` | Iframe filled, `structural` | Iframe filled by its own heuristics |
| Q1 | Valid rule | `/forms/login/simple` | Targeted fill | Targeted fill |
| Q2 | Unrelated newsletter form on the page | `/forms/subscribe/newsletter-alongside-login` | Targeted fill, newsletter empty | Same |
| Q3 | Only undeclared fields are CSS-hidden honeypots | `/forms/login/login-honeypot` | Targeted fill, honeypot empty | Same |
| Q4 | Inputs outside any `<form>` | `/forms/login/bare-inputs-login` | Targeted fill | Same |
| Q4b | Formless page with an undeclared input still qualifies (known limitation, measured) | `/forms/login/bare-inputs-login` | Targeted fill, username empty | Same |
| Q5 | Google Identity Services-shaped shadow DOM, every segment resolves | `/forms/login/gis-shadow-login` (pending) | Targeted fill | Same |
| Q6 | Cross-frame rule qualifies | `/forms/login/iframe-login` | Targeted fill in the iframe | Same |
| G1 | `null` rule (intentional ignore) is honored | `/forms/login/simple` | No fill, no qualification | Same |
| G2 | Kill switch | Every case | — | The "Flag off" column |
| G3 | Form rendered after a miss without navigation | `/forms/login/hidden-login` | Heuristic fill, one `structural` miss, targeted fill doesn't return | Targeted fill |

For every B case with the flag on, the suite also expects exactly one `fill_assist_rule_qualification_failed` event with the page's `domain`, the case's `missReason`, and `ruleId: "0"`. The rule ID is hardcoded during M3.5. The event is matched with `toMatchObject` because the logged message also carries the transport field `command: "fillAssistEmit"`; this becomes an exact match once the receiver's event type is reconciled in M6. Exact field values also show there was no double fill.

### Pending test-the-web pages

B2, B7 and Q5 carry `skipTests` until these pages exist in test-the-web. Once a page lands, remove its `skipTests` entry.

- **`/forms/login/hidden-type-input-login`**: a login form (`#username`, `#password`) that also contains `<input type="hidden" id="legacy-password">`.
- **`/forms/login/gis-shadow-login`**: open-shadow custom elements built from scratch with the same structure as Google Identity Services: `gi-login.hydrated >>> gi-sign-in-combo.hydrated >>> gi-form.hydrated form.form`, holding `input#identifier` and `input#password`. Don't copy Google's code or branding.

## Inclusion criteria

The volume target is one case per distinct failure mode or guard, not one case per site. Many CS tickets turn out to be the same failure. The current set has 19 cases: 10 B, 7 Q, and 2 G, plus G2, which reruns every case with the flag off.

A candidate rule qualifies for this set if:

- it matches a host and path in the current map-the-web `forms.v1.json`, or it is a failure mode named in the tech breakdown (PM-42378)
- it fails qualification reproducibly (B), or it is a control that must keep qualifying (Q)
- it is a login, payment card, or identity form
- it adds a failure mode not already covered

Exclude:

- forms behind authentication, CAPTCHA, or geo-blocking
- anything that can't be rebuilt locally without copying customer or site content

Fixtures never point at live sites. Each case rebuilds only the DOM pattern that breaks the rule. Record where a case came from in its `source` field: a CS ticket key, a map-the-web host and commit, or a tech breakdown reference. Never record a URL to visit.

**Current sources:** all 19 cases come from the failure modes in the PM-44988 plan and the PM-42378 tech breakdown's Coverage and gaps section. None come directly from CS tickets or map-the-web yet. When adding a case from one of those, update these counts and note any duplicates you merged.

## How to run

### Prerequisites

1. Build the extension from a `clients` checkout that includes PM-44984 through PM-44987 (merged to `main`). Use `pnpm run build:extension`. It's a dev build, so `debug` logs are on, and the suite needs them.
2. In `.env`, set `globalSettings__baseServiceUri__fillAssistRules="http://localhost:8000/"` (already in `.env.example`).
3. In `flags.env`, set the flag state to test, then restart the server (`docker compose up -d`):
   ```
   Features__FlagValues__fill-assist-rule-fallback=true
   ```
4. Re-seed the vault so the fixture vault items exist: `pnpm run seed:vault:ciphers`.

### Automated

```bash
pnpm run start:fill-assist-rules   # in a separate terminal; serves the rules feed on port 8000
pnpm run test:fill-assist          # headed
pnpm run test:fill-assist:debug    # with the Playwright inspector; honors `onlyTest` on a case
```

The suite reads the server's `fill-assist-rule-fallback` value and checks the matching column. To cover G2, run it once with the flag on and once with it off. In CI, the `fill-assist-fallback-off` job in `test-all-custom-flags.yml` runs the flag-off pass. That job is experimental and doesn't fail the workflow.

The suite turns on **Fill Assist** in the extension's autofill settings, then waits for the service worker to log `[TargetingRulesDataService] Stored <n> domain rule sets` with `n > 0`. It then runs each case on a fresh document (`about:blank` first), because rule state is cached per page load.

### Manual

1. Start the rules feed and the test site, and log in to the extension.
2. In the extension, go to **Settings > Autofill** and turn on **Fill Assist**. The client caches rules for 6 hours and skips the download when the manifest `cid` is unchanged. The `cid` is a hash of the served rules, so a fixture change always forces a download. To force a check sooner, run a vault sync.
3. For each case, open its URL (including the fragment) in a fresh tab and trigger autofill. Compare the result with the case table.
4. Check the logs at **Verbose** level:
   - Page console: `[RuleQualificationService] proceedTargeted`, `structural miss`, or `in_scope_extras miss`
   - Extension service worker console (`chrome://extensions` > Bitwarden > service worker): `[FillAssistEventReceiver:Noop]` with `domain` and `missReason` matching the case and `ruleId: "0"`

## Manual release checks

These stay manual. Run them before each release that touches fill assist.

### Latency benchmark

For each Q case, load the page about 20 times. Record the median and p95 of `durationMs` from the `[RuleQualificationService] proceedTargeted` debug log.

With the flag off, that log doesn't exist. So the baseline instead compares overall page-details collection time, flag on vs. off, using the benchmark harness (`pnpm run benchmark:*`; see [`docs/performance.md`](../../docs/performance.md)). Run the baseline (previous release) and candidate on the same machine in the same session. Only the before/after difference matters.

### Live-site spot checks

Keep a list of 5–10 real sites here. Map each to a B case and check it against the production map-the-web rules, using fake credentials and without submitting forms. No spec ever loads these sites. Review the list every release, and drop sites whose rule has been fixed or whose page has changed.

| Site | B case | Last checked | Notes |
| --- | --- | --- | --- |
| _(to be added by QA)_ | | | |
