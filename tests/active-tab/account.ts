import {
  type BrowserContext,
  type Locator,
  type Page,
  type Worker,
} from "@playwright/test";

import {
  defaultGotoOptions,
  defaultWaitForOptions,
  vaultEmail,
  vaultPassword,
} from "../../constants";
import { loginToVault } from "../../fixtures/extension-setup";
import { expect } from "../fixtures.browser";
import { indexUrl, openWindow } from "./harness";

/*
  Helpers that sign the test account in and out, and lock and unlock it, through the extension's own
  pages. Each works in a window of its own, which is closed when the helper returns. The caller then
  chooses the current tab with `visitTab`.

  Signing out or locking the last unlocked account reloads the extension. That closes the extension's
  pages and replaces its service worker, so `signOut` and `lock` resolve the new worker. Use it in
  place of the `background` fixture from then on.
*/

export async function signOut(
  context: BrowserContext,
  background: Page | Worker,
  extensionId: string,
): Promise<Worker> {
  const page = await openPopupWindow(
    context,
    background,
    extensionId,
    "account-switcher",
  );
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  return await clickAndAwaitReload(
    context,
    page.getByRole("button", { name: "Yes", exact: true }),
  );
}

export async function lock(
  context: BrowserContext,
  background: Page | Worker,
  extensionId: string,
): Promise<Worker> {
  const page = await openPopupWindow(
    context,
    background,
    extensionId,
    "account-switcher",
  );
  return await clickAndAwaitReload(
    context,
    page.getByTestId("account-switcher-lock-now-button"),
  );
}

export async function signIn(
  context: BrowserContext,
  background: Page | Worker,
  extensionId: string,
) {
  const page = await openPopupWindow(context, background, extensionId, "login");
  await loginToVault(page, extensionId, vaultEmail, vaultPassword);
  await page.close();
}

export async function unlock(
  context: BrowserContext,
  background: Page | Worker,
  extensionId: string,
) {
  const page = await openPopupWindow(context, background, extensionId, "lock");
  await submitMasterPassword(page);
  await page.waitForURL(/#\/tabs\//, defaultGotoOptions);
  await page.close();
}

/** Unlocks the account in a page that shows the lock screen. */
export async function submitMasterPassword(page: Page) {
  await page.getByLabel("Master password").fill(vaultPassword);
  await page.getByTestId("lock-master-password-unlock-button").click();
}

async function openPopupWindow(
  context: BrowserContext,
  background: Page | Worker,
  extensionId: string,
  route: string,
): Promise<Page> {
  const { page } = await openWindow(context, background, indexUrl);
  await page.goto(
    `chrome-extension://${extensionId}/popup/index.html#/${route}`,
    defaultGotoOptions,
  );
  return page;
}

/** Clicks a button that reloads the extension, and resolves the new service worker. */
async function clickAndAwaitReload(
  context: BrowserContext,
  button: Locator,
): Promise<Worker> {
  await allowReload(context);
  const [worker] = await Promise.all([
    context.waitForEvent("serviceworker", {
      timeout: defaultWaitForOptions.timeout,
    }),
    button.click(),
  ]);
  // The worker answers before it has loaded the account.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return worker;
}

/**
 * Turns on the browser's developer mode. Without it, Chromium blocks an unpacked extension that
 * reloads itself.
 */
async function allowReload(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto("chrome://extensions", defaultGotoOptions);
  await page.evaluate(async () => {
    // An API that only the browser's own page has, so its type is not in `@types/chrome`.
    const { developerPrivate } = chrome as unknown as {
      developerPrivate: {
        updateProfileConfiguration(update: {
          inDeveloperMode: boolean;
        }): Promise<void>;
      };
    };
    await developerPrivate.updateProfileConfiguration({
      inDeveloperMode: true,
    });
  });
  await page.close();
}
