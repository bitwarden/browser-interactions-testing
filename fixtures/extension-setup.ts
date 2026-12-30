import fs from "fs";
import path from "path";
import { type BrowserContext, type Page, type Worker } from "@playwright/test";

import { defaultGotoOptions, defaultWaitForOptions } from "../constants";

export type FeatureFlags = { [key: string]: boolean };

export async function closeWelcomePage(
  context: BrowserContext,
  // Wait for the extension to open the welcome page before continuing
  // (only relevant when using prod or build artifacts in CI)
  shouldWaitForWelcomePopup: boolean,
): Promise<Page> {
  if (shouldWaitForWelcomePopup) {
    await context.waitForEvent("page");
  }

  const contextPages = await context.pages();

  // close all but the first tab
  await Promise.all(
    contextPages.slice(1).map((contextPage) => contextPage.close()),
  );

  return contextPages[0];
}

export async function dismissDefaultPasswordManagerPrompt(
  testPage: Page,
): Promise<void> {
  await testPage.waitForURL(/#\/(default-password-manager-prompt|login)/, {
    ...defaultGotoOptions,
    timeout: defaultWaitForOptions.timeout,
  });

  if (!testPage.url().includes("default-password-manager-prompt")) {
    return;
  }

  const skipButton = testPage
    .locator("autofill-default-password-manager-prompt")
    .getByRole("button", { name: "Skip" });

  await skipButton.waitFor(defaultWaitForOptions);
  await skipButton.click();
  await testPage.waitForURL(
    (url) => !url.href.includes("default-password-manager-prompt"),
    defaultGotoOptions,
  );
}

export async function prepareEnvironment(
  testPage: Page,
  extensionId: string,
  vaultHostURL: string,
): Promise<void> {
  // Dismiss the welcome carousel
  const introCarouselURL = `chrome-extension://${extensionId}/popup/index.html#/intro-carousel`;
  await testPage.goto(introCarouselURL, defaultGotoOptions);
  const welcomeCarouselDismissButton = await testPage.getByRole("button", {
    name: "Log in",
  });
  await welcomeCarouselDismissButton.click();
  await dismissDefaultPasswordManagerPrompt(testPage);

  const extensionURL = `chrome-extension://${extensionId}/popup/index.html#/login`;
  await testPage.goto(extensionURL, defaultGotoOptions);

  const environmentSelectorMenuButton = await testPage
    .locator("environment-selector")
    .getByRole("button");

  await environmentSelectorMenuButton.waitFor(defaultWaitForOptions);
  await environmentSelectorMenuButton.click();

  const environmentSelectorMenu = await testPage.getByRole("menuitem", {
    name: "self-hosted",
  });

  await environmentSelectorMenu.waitFor(defaultWaitForOptions);
  await environmentSelectorMenu.click();

  const baseUrlInput = await testPage.locator(
    "input#self_hosted_env_settings_form_input_base_url",
  );
  await baseUrlInput.waitFor(defaultWaitForOptions);

  await baseUrlInput.fill(vaultHostURL);
}

export async function submitEnvironment(testPage: Page): Promise<void> {
  await testPage.click("[bit-dialog] button[type='submit']");
  // The dialog closes once the environment is saved.
  await testPage
    .locator("[bit-dialog]")
    .waitFor({ ...defaultWaitForOptions, state: "hidden" });
}

export async function loginToVault(
  testPage: Page,
  extensionId: string,
  vaultEmail: string,
  vaultPassword: string,
): Promise<void> {
  const emailInput = await testPage.getByLabel("Email address");
  await emailInput.waitFor(defaultWaitForOptions);
  await emailInput.fill(vaultEmail);
  const emailSubmitInput = await testPage.getByRole("button", {
    name: "Continue",
  });
  await emailSubmitInput.click();

  const masterPasswordInput = await testPage.getByLabel("Master password");
  await masterPasswordInput.waitFor(defaultWaitForOptions);
  await masterPasswordInput.fill(vaultPassword);

  const loginButton = await testPage.getByRole("button", {
    name: "Log in",
    exact: true, // the screen can also offer "Log in with device"
  });
  await loginButton.waitFor(defaultWaitForOptions);
  await loginButton.click();

  const extensionURL = `chrome-extension://${extensionId}/popup/index.html#/tabs/vault`;
  await testPage.waitForURL(extensionURL, defaultGotoOptions);

  // The list table mounts before its rows load (and when the vault is empty),
  // so wait for a rendered row to confirm the seeded ciphers are present.
  const vaultListItem = testPage
    .locator("app-vault-popup-list-table [data-testid='item-name']")
    .first();

  await vaultListItem.waitFor(defaultWaitForOptions);
}

export async function getBackgroundPage(
  context: BrowserContext,
  manifestVersion: number,
): Promise<Page | Worker> {
  if (manifestVersion === 3) {
    const existing = context.serviceWorkers()[0];
    return existing ?? (await context.waitForEvent("serviceworker"));
  }

  const existing = context.backgroundPages()[0];
  return existing ?? (await context.waitForEvent("backgroundpage"));
}

export function readManifestVersion(pathToExtension: string): number {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(pathToExtension, "manifest.json"), "utf8"),
  );

  return manifest?.manifest_version;
}

/**
 * We deliberately fetch the configuration from the vault server instead of
 * just pulling in the local `flags.env` because the server may or may not
 * support (and therefore return) the flags in the `flags.env` file.
 */
export async function fetchFeatureFlags(
  vaultHostURL: string,
): Promise<FeatureFlags> {
  try {
    const configUrl = `${vaultHostURL}/api/config`;
    const response = await fetch(configUrl, {
      method: "GET",
      headers: {
        "device-type": "2",
        "bitwarden-client-name": "browser",
      },
    });
    const data = await response.json();
    return data?.featureStates ?? {};
  } catch {
    console.warn(
      "\x1b[1m\x1b[33m%s\x1b[0m",
      "\tCould not fetch feature flags from server config",
    );
    return {};
  }
}
