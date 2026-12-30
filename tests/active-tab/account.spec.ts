import { type BrowserContext, type Page, type Worker } from "@playwright/test";

import { defaultGotoOptions } from "../../constants";
import { test, expect } from "../fixtures.browser";
import {
  enableAutofillOnPageLoad,
  expectInputsAutofilled,
  expectInputsEmpty,
} from "../utils";
import { lock, signIn, signOut, submitMasterPassword, unlock } from "./account";
import {
  chooseFirstMenuItem,
  expectCurrentTab,
  expectMenuFills,
  expectNoInlineMenu,
  expectReloadFills,
  expectSavePromptHolds,
  expectStaysEmpty,
  expectUnlockMenu,
  getSavePromptTestPage,
  getTestPage,
  indexUrl,
  newLogin,
  notificationFrames,
  openBackgroundTab,
  openCurrentTab,
  openInlineMenu,
  openWindow,
  pageLoadFillDelay,
  sendFillCommand,
  typeInto,
  visitTab,
  waitForSavePrompt,
} from "./harness";

/*
  Autofill, as the user signs out and in, and locks and unlocks. The user does this from a second
  window, so that the tabs under test stay as they are.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. The id in a title names its scenario in the test plan.

  A test tagged `@decision` covers behavior that the branch changes on purpose, so it fails there. Its
  failure confirms the change only when a check that the page is empty reports the page's saved
  password, and every other step passes.
*/

const simple = getTestPage("/forms/login/simple");
const bare = getTestPage("/forms/login/bare-inputs-login");
const constraints = getTestPage("/forms/login/input-constraints-login");
const honeypot = getTestPage("/forms/login/login-honeypot");
const saveable = getSavePromptTestPage("/forms/login/simple");

test.use({ slowMo: 0 });

// The longest test signs in twice and leaves a tab for 20 seconds.
test.describe.configure({ timeout: 180000 });

test("D1: pages loaded while signed out fill only from the inline menu after the sign-in", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  await enableAutofillOnPageLoad(await extensionSetup, extensionId);
  const worker = await signOut(context, background, extensionId);
  const first = await openWindow(context, worker, simple.url);
  const second = await openBackgroundTab(context, worker, bare.url);
  await first.page.waitForTimeout(pageLoadFillDelay);

  await signIn(context, worker, extensionId);

  for (const { tab, testPage } of [
    { tab: first, testPage: simple },
    { tab: second, testPage: bare },
  ]) {
    await test.step(`${testPage.url} waits for the inline menu`, async () => {
      await visitTab(worker, tab);
      await expectStaysEmpty(tab, testPage, "after the sign-in");
      await expectCurrentTab(worker, tab.tabId);
      await expectMenuFills(tab.page, extensionId, testPage);
    });
  }

  await test.step("control: a page loaded after the sign-in fills", async () => {
    await expectReloadFills(worker, second, bare);
  });
});

test.describe("Tabs left at different times", () => {
  test("D2: no tab offers or fills anything after a sign-out", async ({
    background,
    context,
    extensionId,
    extensionSetup,
  }) => {
    await extensionSetup;
    const { loginTabs, saveableTab } = await openTabs(context, background);

    await test.step("control: the fill command fills while signed in", async () => {
      const [{ tab, testPage }] = loginTabs;
      await sendFillCommand(background, tab);
      await expectInputsAutofilled(tab.page, testPage.inputs);
      // See `expectMenuFills` for what a reload does in the 250 ms after a fill.
      await tab.page.waitForTimeout(1000);
      await tab.page.reload(defaultGotoOptions);
    });

    const worker = await signOut(context, background, extensionId);

    for (const { tab, testPage } of loginTabs) {
      await test.step(`${testPage.url} offers nothing`, async () => {
        await visitTab(worker, tab);
        await expectNoInlineMenu(tab.page, extensionId, testPage);
        await sendFillCommand(worker, tab);
        await tab.page.waitForTimeout(3000);
        await expectInputsEmpty(tab.page, testPage.inputs);
        await expectCurrentTab(worker, tab.tabId);
      });
    }

    await test.step("a new login gets no save prompt", async () => {
      await visitTab(worker, saveableTab);
      await submitNewLogin(saveableTab.page, newLogin);
      await saveableTab.page.waitForTimeout(5000);
      expect(notificationFrames(saveableTab.page, extensionId)).toHaveLength(0);
    });
  });

  test("D3: every tab works again after signing back in", async ({
    background,
    context,
    extensionId,
    extensionSetup,
  }) => {
    await extensionSetup;
    const { loginTabs, saveableTab } = await openTabs(context, background);
    const worker = await signOut(context, background, extensionId);
    await visitTab(worker, saveableTab);
    await submitNewLogin(saveableTab.page, {
      ...newLogin,
      username: "signed+out",
    });
    await saveableTab.page.goto(saveable.url, defaultGotoOptions);

    await signIn(context, worker, extensionId);

    for (const { tab, testPage } of loginTabs) {
      await test.step(`the inline menu fills ${testPage.url}`, async () => {
        await visitTab(worker, tab);
        await expectMenuFills(tab.page, extensionId, testPage);
      });
    }

    await test.step("a new login gets one save prompt", async () => {
      await visitTab(worker, saveableTab);
      expect(notificationFrames(saveableTab.page, extensionId)).toHaveLength(0);
      await submitNewLogin(saveableTab.page, newLogin);
      await waitForSavePrompt(saveableTab.page, extensionId);
      await saveableTab.page.waitForTimeout(3000);
      expect(notificationFrames(saveableTab.page, extensionId)).toHaveLength(1);
      await expectSavePromptHolds(
        context,
        saveableTab.page,
        extensionId,
        newLogin,
      );
    });
  });
});

test("D6: the inline menu unlocks the vault, and then fills", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  await extensionSetup;
  const tab = await openCurrentTab(context, background, simple.url);
  const worker = await lock(context, background, extensionId);
  await visitTab(worker, tab);

  await openInlineMenu(tab.page, extensionId, simple);
  await expectUnlockMenu(tab.page, extensionId);
  const [unlockPage] = await Promise.all([
    context.waitForEvent("page"),
    chooseFirstMenuItem(tab.page, simple),
  ]);
  await Promise.all([
    unlockPage.waitForEvent("close"),
    submitMasterPassword(unlockPage),
  ]);

  await visitTab(worker, tab);
  await expectMenuFills(tab.page, extensionId, simple);
});

test(
  "D8: a page loaded in the background while locked does not fill when visited",
  { tag: "@decision" },
  async ({ background, context, extensionId, extensionSetup }) => {
    await enableAutofillOnPageLoad(await extensionSetup, extensionId);
    const index = await openCurrentTab(context, background, indexUrl);
    const worker = await lock(context, background, extensionId);
    await visitTab(worker, index);
    const tab = await openBackgroundTab(context, worker, simple.url);
    await test.step("the page stays empty while locked", async () => {
      await tab.page.waitForTimeout(pageLoadFillDelay);
      await expectInputsEmpty(tab.page, simple.inputs);
    });
    await unlock(context, worker, extensionId);

    await test.step("the page stays empty after the visit", async () => {
      await visitTab(worker, tab);
      await expectStaysEmpty(tab, simple, "after the visit");
      await expectCurrentTab(worker, tab.tabId);
    });

    await test.step("control: the inline menu fills the same tab", async () => {
      await expectMenuFills(tab.page, extensionId, simple);
    });
  },
);

test("E4: signing out and in reaches the current tab of every window", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  await extensionSetup;
  const windows = [
    {
      tab: await openCurrentTab(context, background, simple.url),
      testPage: simple,
    },
    {
      tab: await openWindow(context, background, bare.url),
      testPage: bare,
    },
  ];
  const worker = await signOut(context, background, extensionId);
  for (const { tab, testPage } of windows) {
    await test.step(`${testPage.url} offers nothing`, async () => {
      await visitTab(worker, tab);
      await expectNoInlineMenu(tab.page, extensionId, testPage);
    });
  }

  await signIn(context, worker, extensionId);
  for (const { tab, testPage } of windows) {
    await test.step(`the inline menu fills ${testPage.url}`, async () => {
      await visitTab(worker, tab);
      await expectMenuFills(tab.page, extensionId, testPage);
    });
  }
});

/**
 * Opens tabs that a build which follows the active tab holds in different states: one is current, one
 * was left 5 s ago, two were left more than the 15 s cool-down ago, and one was never visited.
 */
async function openTabs(context: BrowserContext, background: Page | Worker) {
  const longAgo = await openCurrentTab(context, background, constraints.url);
  const neverVisited = await openBackgroundTab(
    context,
    background,
    honeypot.url,
  );
  const saveableTab = await openCurrentTab(context, background, saveable.url);
  await saveableTab.page.waitForTimeout(1000);
  const recent = await openCurrentTab(context, background, bare.url);
  await recent.page.waitForTimeout(15000);
  const current = await openCurrentTab(context, background, simple.url);
  await current.page.waitForTimeout(5000);
  return {
    loginTabs: [
      { tab: current, testPage: simple },
      { tab: recent, testPage: bare },
      { tab: longAgo, testPage: constraints },
      { tab: neverVisited, testPage: honeypot },
    ],
    saveableTab,
  };
}

async function submitNewLogin(
  page: Page,
  { username, password }: typeof newLogin,
) {
  // Gives the extension time to find the inputs.
  await page.waitForTimeout(3000);
  await typeInto(page, saveable.inputs.username, username);
  await typeInto(page, saveable.inputs.password, password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/forms\/response\/login-success/);
}
