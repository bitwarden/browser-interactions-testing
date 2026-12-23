# Bitwarden BIT (Browser Interactions Testing)

This project leverages [Playwright](https://playwright.dev/) to run automated form-fill tests against real builds of the Bitwarden browser extension.

- [Bitwarden BIT (Browser Interactions Testing)](#bitwarden-bit-browser-interactions-testing)
  - [Goals and Intent](#goals-and-intent)
    - [Testing Philosophy](#testing-philosophy)
  - [Limitations](#limitations)
    - [Live tests](#live-tests)
  - [Requirements](#requirements)
  - [Quick start](#quick-start)
  - [Returning Workflow](#returning-workflow)
  - [Setup](#setup)
    - [Using Docker Compose](#using-docker-compose)
    - [Seeding Your Vault](#seeding-your-vault)
      - [Importing vault items (optional)](#importing-vault-items-optional)
  - [Running Tests](#running-tests)
  - [Feature flags](#feature-flags)
  - [Debugging and Updating Tests](#debugging-and-updating-tests)
    - [Debug Mode](#debug-mode)
    - [Headless Mode](#headless-mode)
    - [Execute only selected page tests](#execute-only-selected-page-tests)
    - [Start tests from a specific point](#start-tests-from-a-specific-point)
    - [Adding new tests](#adding-new-tests)
      - [Known failures](#known-failures)
  - [CI / CD](#ci--cd)
    - [Running actions](#running-actions)
    - [Actions Setup](#actions-setup)
    - [Using Github Secrets](#using-github-secrets)

## Goals and Intent

This project primarily serves to identify potential regressions of Bitwarden browser extension features that interact with a user's visited pages (e.g. injected content scripts). It achieves this by simulating common user journeys in controlled, static test scenarios (collected in our [pattern library](https://github.com/bitwarden/test-the-web)).

As a secondary concern, BIT aspires to track and anticipate feature compatibility breakage in popular live scenarios. To that end, BIT provides a "test bench" for debugging and developing improvements in the extension injected experiences.

### Testing Philosophy

- use the same login portals and experiences that users would
- test the duration of likely login experiences
- enable regular reporting and early notifications on experience breakages with the Bitwarden extension injected experiences
- in the case of live site tests, incur requests against live sites as little as possible:
  - no signing in
  - avoid traversing deeply into the site experience
  - any automation should be scheduled infrequently

## Limitations

- Extension builds can only be tested with Chromium clients at present.
- BIT can test the browser client builds against active feature flags, but only those supported by the server utilized by the [Bitwarden Lite image](https://github.com/bitwarden/self-host/pkgs/container/lite) (see [Install and deploy Lite](https://bitwarden.com/help/install-and-deploy-lite/)) found in the [Docker compose configuration](./docker-compose.yml). Because of release timings, this can mean some feature-flagged experiences available in the server will not immediately be available for testing in BIT (until the updated image is released and updated in the Docker compose configuration).
  - Similarly the Bitwarden web client served and used with BIT is pinned to the image version.

### Live tests

- Some live tests can be inconsistently flaky due to factors such as live experiments changing the received experience, external dependencies taking too long to load, ads/trackers, and general network instability.
  - Consequently, due to these factors, live site tests require more upkeep and may fall out of date more frequently.
- Some website prequalify emails/usernames before allowing password entry and/or use captchas in multi-step login flows. In these cases, we're typically only testing that the username/email was filled out properly.

## Requirements

- [git](https://git-scm.com/downloads)
- [node](https://nodejs.org/en)
- [Bitwarden CLI](https://bitwarden.com/help/cli/)
- [OpenSSL](https://www.openssl.org/)
- [NVM](https://github.com/nvm-sh/nvm#installing-and-updating) (optional, if not using nvm; manually manage your node version to `.nvmrc`)

## Quick start

> Note: Docker is required and must be running for quick start

- Install the requirements listed above
- Clone the project repo and `cd` into the root directory
- If NVM is installed, run `nvm install`.
- (Optional, unless you don't want to use the default configuration) From the project root, run `cp .env.example .env` and update the `.env` values per the commented notes in the file.
- Next run `pnpm run setup:all`, entering your system password when prompted.
- Run static tests with `pnpm run test:static`.

## Returning Workflow

Run `pnpm run flightcheck` to check which prerequisites are satisfied and get specific commands for anything that needs attention. Typically you only need to do the initial set up once; after that all that's needed is:

```bash
docker compose up -d --wait   # start the vault server
pnpm run test:static:debug
```

## Setup

- Create an `.env` file in the root directory with values pointing to the vault you want to test against (use `.env.example` as guidance) and populate it with your desired values

> Important! Once you've generated installation and crypto values for your `.env` file, DO NOT CHANGE the seeding values (`VAULT_EMAIL`, `VAULT_PASSWORD`, `KDF_ITERATIONS`). Doing so requires regenerating your installation and crypto secret values and rebuilding/updating server.

> If you do need to change `VAULT_EMAIL` or `VAULT_PASSWORD`, manually remove the generated crypto vars (`KDF_ITERATIONS`, `MASTER_PASSWORD_HASH`, `PROTECTED_SYMMETRIC_KEY`, `GENERATED_RSA_KEY_PAIR_PUBLIC_KEY`, `GENERATED_RSA_KEY_PAIR_PROTECTED_PRIVATE_KEY`) from your `.env`, run `pnpm run setup:crypto`, then `pnpm run setup:vault`. Note that changing `VAULT_EMAIL` may also require regenerating install keys (`pnpm run setup:install`) and rebuilding the vault, depending on what you're trying to do.

- Run `pnpm run setup:install` to generate and add installation values to your dotfile
  - Alternatively, you can generate them at `https://bitwarden.com/host` and add them to your dotfile manually as `BW_INSTALLATION_ID` and `BW_INSTALLATION_KEY`
- Run `pnpm run setup:crypto` to generate and add crypto values to your dotfile
  - Alternatively, you can create the required values manually with guidance from `https://bitwarden.com/help/bitwarden-security-white-paper/#hashing-key-derivation-and-encryption` and add them to your dotfile as `KDF_ITERATIONS`, `MASTER_PASSWORD_HASH`, `PROTECTED_SYMMETRIC_KEY`, `GENERATED_RSA_KEY_PAIR_PUBLIC_KEY`, and `GENERATED_RSA_KEY_PAIR_PROTECTED_PRIVATE_KEY`
- Install node (with `nvm install` if `nvm` is installed)
- Enable pnpm with `corepack enable` (Corepack ships with the Node version in `.nvmrc`). Corepack activates the pnpm version and integrity hash pinned by `packageManager` in `package.json`; don't install pnpm globally
- Install Bitwarden CLI (with npm: `npm install -g @bitwarden/cli`)
- Do a clean-install with `pnpm install --frozen-lockfile`
  - If prompted, run `pnpm exec playwright install` as well
- Clone the clients repo and install its dependencies with `pnpm run setup:extension` (the `clients` and `test-the-web` repositories are still npm-based, so those setup scripts use npm internally)
  - (Optional) Checkout the local `clients` to the branch with the version of the extension you want to test with (`main` by default)
- Build the extension to test against with `pnpm run build:extension` or build the production version of the extension with `pnpm run build:extension:prod`.
- For the targeted environment, configure the vault with the credentials you put in `.env`
- (Only once) Generate SSL certificates with `pnpm run setup:ssl`. These will be used by the web client, Bitwarden CLI, and Docker Compose
  - You should have two files in the root project folder: `ssl.crt` and `ssl.key` (or otherwise named in your `.env`)
- Add the Certificate Authority to your system's secure store:

  **Mac OS**

  ```shell
  sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ssl.crt
  ```

  **Linux**

  ```shell
  sudo cp ssl.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates
  ```

### Using Docker Compose

Using Docker Compose will set up all the services required by the extension for testing. In order to use Docker Compose, you'll need to first:

Create and start the containers and volumes with `docker compose up -d --build --remove-orphans --force-recreate`, and teardown with `docker compose down -v`

> If the image pull fails with a network error (e.g. `unexpected EOF`), re-run `docker compose pull` and then retry. If it continues to fail, try increasing the timeout: `COMPOSE_HTTP_TIMEOUT=120 docker compose pull`. A common underlying cause is endpoint protection or firewall rules blocking the pull.

> If startup fails with `port is already allocated`, a previous container session is holding the port — often a prior BIT stack (e.g. after updating the image version). Run `pnpm run flightcheck` to identify which project owns the port and get the exact teardown command.

> Each compose project uses its own database volume. Switching to a different vault image version means a fresh database — re-run `pnpm run setup:vault` after bringing the new stack up. Old project volumes are not removed automatically. If `pnpm run flightcheck` detects a wrong-version or missing stack, it will list any BIT volumes from other projects and show the `docker volume rm` commands to clean them up.

> If you have previously seeded a vault, you don't need to run setup again — just start it. This is especially relevant when switching between several environments (for example, different server images or feature flag configurations): each has its own volume, so bringing one back up restores its prior state as-is.

### Seeding Your Vault

> If using Docker Compose to host the server environment (as described in the previous section), you may need to wait for the services within the `bitwarden` container to enter a running state before running any seeding scripts.

- Ensure that the [Bitwarden CLI](https://bitwarden.com/help/cli/) is installed and configured on your host machine.
  - Use `pnpm run setup:vault` to set up your running, targeted vault (e.g. Docker container)
    - This command will handle creating a test account, logging in, setting up the CLI, running the Vault Management Server, seeding the vault with any new test credentials, and updating values that have changed. It will place those test credentials within a folder named `AutofillPlaywrightTestItems` in your vault.
  - If you have already created the test account in the vault, use `pnpm run seed:vault:ciphers` to only seed the vault with the test credentials.
  - If you need to completely delete/refresh any previously loaded test credentials run the command `pnpm run seed:vault:ciphers:refresh`

#### Importing vault items (optional)

You may import a vault in the form of a [Bitwarden-formatted JSON file](https://bitwarden.com/help/condition-bitwarden-import/). Place the file in the root of the project with the filename `vault.json` and run the command `pnpm run seed:vault:import`.

## Running Tests

- If targeting a local environment (not using the self-host image):
  - Ensure your targeted `API` and `Identity` services are configured and running (either [locally](https://contributing.bitwarden.com/getting-started/server/guide) or via Docker)
  - Ensure the Web Vault client is running (either with `pnpm run test:webserve` locally or via Docker)
    - Don't forget to [include your SSL key and cert file](https://contributing.bitwarden.com/getting-started/clients/web-vault/) in the `clients/apps/web` folder
- Run headless testing with `pnpm run test:static:headless`
- Run headed tests in debug mode with `pnpm run test:static:debug`
- Run only the public pages testing with `pnpm run test:public:debug`
- Test builds use the Manifest v3 version of the browser client by default; the v2 version can be built with `pnpm run build:extension:v2`
- Run accessibility (a11y) tests with `test:a11y:browser` or `test:a11y:web`. An a11y report will be generated for those respective clients.

## Feature flags

The Bitwarden documentation [describes how to make use of implemented feature flags](https://contributing.bitwarden.com/contributing/feature-flags/#flag-data-sources). Here, your flag key-value pairs can be added to the `flags.env` file using the `Features__FlagValues__<flag-key>=<value>` format. Note, changes to this file will require rebuilding the Docker image (e.g. `docker compose up -d --build --remove-orphans --force-recreate`).

## Debugging and Updating Tests

Several features are available for ease of testing/debugging

### Debug Mode

Pass the playwright flag `--debug` or use the provided package scripts to run your tests in Debug Mode. While Debug Mode is active, additional information will be returned to console, tests will pause at various points until [the user selects the play button to continue](https://playwright.dev/docs/debug#stepping-through-your-tests).

### Headless Mode

> Note: headless testing is currently broken with MV3

Pass the environment variable `HEADLESS=true` or use the provided package scripts to run your tests in headless mode. Note, Debug Mode can be used with Headless Mode to debug behaviour differences between headed and headless tests.

### Execute only selected page tests

Each test page entry in the `testPages` constant of `constants/test-pages.ts` can take the optional property `onlyTest`. If debug mode is active and one or more pages has a truthy `onlyTest` value, only those pages will be tested.

If debug mode is not active, `onlyTest` values will be ignored.

### Start tests from a specific point

Passing the environment variable `START_FROM_TEST_URL` with the url of the test you wish to start with can help avoid re-running "known good" tests, when using `onlyTest` is impractical (e.g. `START_FROM_TEST_URL=https://www.pinterest.com/login/ pnpm run test:static:debug`)

### Adding new tests

Test scenarios are collected and defined at [`/tests`](./tests/). These scenarios (autofilling inputs, inline menu functions, etc) will run against the pages defined in `testPages` at [constants/test-pages.ts](./constants/test-pages.ts). Add scenarios by creating a new `.spec.ts` file in the appropriate `/tests` location. New cases/scenarios can be added by creating a new entry in the `testPages` const at [constants/test-pages.ts](./constants/test-pages.ts). Keep in mind this will only tell playwright where to look for the test page. To create the new pages/patterns themselves, see the [test-the-web](https://github.com/bitwarden/test-the-web) project.

> Important! Do not create/modify scenarios and/or tests to pass where a user case wouldn't.

#### Known failures

User scenarios that are known to fail testing in specific cases are added to the `skipTests` property of [`testPages`](./constants/test-pages.ts) (the listed tests will skip the owning test page). New failures added to this property should include a brief description of the kind of failure experienced, along with a ticket number tracking the issue.

## CI / CD

### Running actions

Github Action workflows have been created to make running BIT easy for those who do not wish to set up and run the test suite locally. For properly permissioned individuals, this can be achieved with the following steps:

- Navigate to `https://github.com/bitwarden/browser-interactions-testing/actions` (or the equivalent for your forked project)
- Pick and click on the workflow you'd like to run in the left column under "Actions" (**Run all tests with `Test-all`**)
  - By default, `Test-all` will run all the static tests with the same feature flag configuration as the Bitwarden US Production environment.
    - You may alternatively provide the URL of a public vault configuration (e.g. `https://<your hosted vault domain>/api/config`)
  - By default, `Test-all-custom-flags` will run all the static tests with no feature flags active.
    - You may alternatively provide a JSON object of your desired feature flag configuration.
  - Both `Test-all` and `Test-all-custom-flags` workflows will run automatically on changes to the repo or when triggered manually
  - If you are testing against a particular branch of the browser client, replace the value of "main" in the proper input with the desired branch name. Keep in mind the action requires a build artifact to exist, so the branch must first be pushed up to the `clients` repo with a PR (draft mode is fine) that has successfully built.
- Click the "Run workflow" button dropdown near the top right of the section.
- If desired, make your input modifications for the workflow, otherwise the default configurations will be used
- Click "Run workflow" to use the default options.
- After a moment or two, your workflow run should appear in the workflow runs list. Click it to view progress or summarized results.

> Note: The workflows typically require a few minutes (~5-7) to complete.

![action-workflow-run-menuing](docs/assets/action-workflow-run-menuing.gif)

> Important! BIT can fail a workflow run prematurely if there is no artifact built for the target branch/PR. In these cases, re-running BIT after a artifact build is successful will allow the testing to proceed.

![missing-clients-artifact-failure](docs/assets/missing-clients-artifact-failure.png)

### Actions Setup

In order to leverage the provided Github Actions testing workflows, you'll need to create actions secrets and variables for building the `.env` file which will be used to set up the ephemeral test environment (you can find the key names for these in [.github/actions/setup-env-file/action.yml](.github/actions/setup-env-file/action.yml)). The secrets will need to be configured in your project's Azure secrets store, while the variables can be configured in your project's Github Actions Repository variables page (`https://github.com/<your fork owner>/browser-interactions-testing/settings/variables/actions`).

### Using Github Secrets

Prior to migrating to Azure, BIT has previously used Github secrets. You can find an example of what those look like for your workflow in tracked [workflow file history](https://github.com/bitwarden/browser-interactions-testing/commit/0dee61dc59836c4cb1a86693c1d3411e8d42e257#diff-12d2c3c126fcc84106dce4b6d2be2220f018661b111a5382ad6effc1047f66ae) and you can configure them for your project at `https://github.com/<your fork owner>/browser-interactions-testing/settings/secrets/actions`.
