import { type BrowserContext, Frame, Page, Worker } from "@playwright/test";

import { type FillProperties, type PageTest } from "../../abstractions";
import {
  defaultGotoOptions,
  defaultWaitForOptions,
  testPages,
  testSiteHost,
} from "../../constants";
import { AutofillCommand } from "../../enums";
import { expect } from "../fixtures.browser";
import {
  autofillCommandSender,
  expectInputsAutofilled,
  resolveInputLocator,
  waitForInput,
} from "../utils";

/*
  Helpers for the active-tab suite.

  Playwright opens every page as the current tab, and does not say which window has focus. The tab
  helpers ask the extension's service worker instead, where `chrome.tabs` and `chrome.windows` report
  the facts that the extension itself acts on.
*/

/** A page with no form and no saved login. */
export const indexUrl = `${testSiteHost}/category/login/`;

/** How long to give a page-load fill before checking whether it happened. */
export const pageLoadFillDelay = 5000;

/** A login that the test vault does not have. */
export const newLogin = {
  username: "new+bwplaywright",
  password: "fakeNewPassword",
};

/** A page, and the id the browser gives its tab. */
export type BrowserTab = Readonly<{ page: Page; tabId: number }>;

/** Finds the `testPages` entry for a path on the test site, such as `/forms/login/simple`. */
export function getTestPage(path: string): PageTest {
  const url = `${testSiteHost}${path}`;
  const testPage = testPages.find((page) => page.url === url);
  if (!testPage) {
    throw new Error(`Expected ${url} in \`testPages\`.`);
  }
  return testPage;
}

/**
 * Finds a `testPages` entry, and addresses it so that the extension may offer to save its login.
 *
 * The extension offers nothing on its own server's web vault, which it recognizes by origin. The
 * server's `BW_DOMAIN` sets that origin, and in `.env.example` it is the origin of the test site,
 * `https://127.0.0.1`. The test site also answers to `localhost`. No login in the test vault matches
 * that address, so every login there is a new one.
 */
export function getSavePromptTestPage(path: string): PageTest {
  const testPage = getTestPage(path);
  const url = new URL(testPage.url);
  url.hostname = "localhost";
  return { ...testPage, url: url.href };
}

/**
 * Types into an input, slowly enough for the extension to record every key.
 *
 * When keys come less than 100 ms apart, the extension records the first, and then nothing until 100 ms
 * after the last. A form submitted before then loses what was typed after the first key.
 */
export async function typeInto(
  page: Page,
  input: FillProperties,
  text: string,
) {
  const element = await waitForInput(page, input);
  await element.pressSequentially(text, { delay: 150 });
  await expect(element).toHaveValue(text);
}

/** Opens a URL in a tab that is not the current one, and waits for its document to load. */
export async function openBackgroundTab(
  context: BrowserContext,
  background: Page | Worker,
  url: string,
): Promise<BrowserTab> {
  const [page, tabId] = await Promise.all([
    context.waitForEvent("page"),
    background.evaluate(
      async (url) => (await chrome.tabs.create({ url, active: false })).id,
      url,
    ),
  ]);
  await page.waitForLoadState("load");
  return await pairTab(background, page, tabId);
}

/** Opens a URL in the only tab of a new window, and waits for its document to load. */
export async function openWindow(
  context: BrowserContext,
  background: Page | Worker,
  url: string,
  { focused = true, type = "normal" }: WindowOptions = {},
): Promise<BrowserTab> {
  const [page, tabId] = await Promise.all([
    context.waitForEvent("page"),
    background.evaluate(
      async (options) => (await chrome.windows.create(options)).tabs[0].id,
      { url, focused, type },
    ),
  ]);
  await page.waitForLoadState("load");
  return await pairTab(background, page, tabId);
}

type WindowOptions = { focused?: boolean; type?: "normal" | "popup" };

/** Pairs a page with its tab's id, and fails when the tab shows another page. */
async function pairTab(
  background: Page | Worker,
  page: Page,
  tabId: number,
): Promise<BrowserTab> {
  const tabUrl = await background.evaluate(
    async (tabId) => (await chrome.tabs.get(tabId)).url,
    tabId,
  );
  expect(tabUrl, "the tab id should belong to the page").toBe(page.url());
  return { page, tabId };
}

/** Makes a tab the current tab of the focused window, as a user does by clicking it. */
export async function visitTab(
  background: Page | Worker,
  { tabId }: BrowserTab,
) {
  await background.evaluate(async (tabId) => {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }, tabId);
  await expectCurrentTab(background, tabId);
}

/**
 * Waits for the browser to report a tab as the current tab of the focused window, and fails if it
 * does not. It fails when another application has focus, because fill results mean nothing then.
 */
export async function expectCurrentTab(
  background: Page | Worker,
  tabId: number,
) {
  await expect
    .poll(
      () =>
        background.evaluate(async (tabId) => {
          const tab = await chrome.tabs.get(tabId);
          const window = await chrome.windows.get(tab.windowId);
          return { active: tab.active, focused: window.focused };
        }, tabId),
      { message: "the tab should be current, in the focused window" },
    )
    .toEqual({ active: true, focused: true });
}

/** Resolves the id of the tab that is current in the window the user used last. */
export async function currentTabId(background: Page | Worker): Promise<number> {
  return await background.evaluate(async () => {
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    return tab.id;
  });
}

/** Opens a URL in a new current tab. */
export async function openCurrentTab(
  context: BrowserContext,
  background: Page | Worker,
  url: string,
): Promise<BrowserTab> {
  const page = await context.newPage();
  await page.goto(url, defaultGotoOptions);
  const tabId = await currentTabId(background);
  await expectCurrentTab(background, tabId);
  return await pairTab(background, page, tabId);
}

/**
 * Checks that a page's inputs are still empty once a page-load fill has had time to happen. The checks
 * are soft, so that a control after them runs even when they fail.
 */
export async function expectStaysEmpty(
  { page }: BrowserTab,
  { inputs }: PageTest,
  when: string,
) {
  await page.waitForTimeout(pageLoadFillDelay);
  for (const [name, input] of Object.entries(inputs)) {
    await expect
      .soft(
        await resolveInputLocator(page, input),
        `${name} should be empty ${when}`,
      )
      .toHaveValue("");
  }
}

/**
 * Checks that the inline menu's first login fills a page, whatever the page holds before.
 *
 * Returns once the extension has finished the fill. A page that unloads in the 250 ms after a fill
 * never reports the end of it, and the extension then shows no inline menu in any tab.
 */
export async function expectMenuFills(
  page: Page,
  extensionId: string,
  testPage: PageTest,
) {
  // Clear the inputs, so that only the inline menu can satisfy the check. Leave empty ones alone:
  // clearing moves the focus, and the menu can miss a click that follows within milliseconds.
  for (const input of Object.values(testPage.inputs)) {
    const element = await resolveInputLocator(page, input);
    if (!input.shouldNotAutofill && (await element.inputValue()) !== "") {
      await element.fill("");
      await page.waitForTimeout(500);
    }
  }
  await openInlineMenu(page, extensionId, testPage);
  await chooseFirstMenuItem(page, testPage);
  await expectInputsAutofilled(page, testPage.inputs);
  await page.waitForTimeout(1000);
}

/** Clicks a page's first input, and waits for the inline menu to show. */
export async function openInlineMenu(
  page: Page,
  extensionId: string,
  { inputs }: PageTest,
) {
  await (await firstInputOf(page, inputs)).click();
  await expectInlineMenu(page, extensionId);
}

export async function expectInlineMenu(page: Page, extensionId: string) {
  await expect
    .poll(() => inlineMenuIsVisible(page, extensionId), {
      message: "the inline menu should be on show",
      timeout: defaultWaitForOptions.timeout,
    })
    .toBe(true);
}

/** Checks that clicking a page's first input shows no inline menu, not even for a moment. */
export async function expectNoInlineMenu(
  page: Page,
  extensionId: string,
  { inputs }: PageTest,
) {
  const firstInput = await firstInputOf(page, inputs);
  await firstInput.click();
  let isShown = false;
  for (const end = Date.now() + 3000; Date.now() < end && !isShown;) {
    const opacities = await inlineMenuOpacities(page, extensionId);
    isShown = opacities.some((opacity) => opacity !== "0");
    await page.waitForTimeout(100);
  }
  expect.soft(isShown, "the inline menu should stay closed").toBe(false);
  // An input that keeps the focus opens the menu by itself when the user returns to the window, and
  // the menu then gets in the way of the caller's next click.
  await firstInput.blur();
}

/** Checks that the open inline menu offers to unlock the vault. */
export async function expectUnlockMenu(page: Page, extensionId: string) {
  // The menu's frame can detach while it is read, which throws. Unlike `expect.poll`, `toPass` then
  // tries again.
  await expect(async () => {
    expect(await inlineMenuOffersUnlock(page, extensionId)).toBe(true);
  }, "the inline menu should offer to unlock the vault").toPass({
    timeout: defaultWaitForOptions.timeout,
  });
}

/**
 * Looks for the unlock button in the inline menu. The menu draws its content in a closed shadow root,
 * which locators cannot see into, so this reads the DOM through the DevTools protocol. The list is in
 * a sandboxed frame, which has a session of its own.
 */
async function inlineMenuOffersUnlock(
  page: Page,
  extensionId: string,
): Promise<boolean> {
  const listUrl = `chrome-extension://${extensionId}/overlay/menu-list.html`;
  const frame = page.frames().find((frame) => frame.url().startsWith(listUrl));
  if (!frame) {
    return false;
  }
  const session = await page.context().newCDPSession(frame);
  try {
    const { root } = await session.send("DOM.getDocument", {
      depth: -1,
      pierce: true,
    });
    // The button's test id when the menu renders with Lit components, and its `id` when it does not.
    return /"(inline-menu-)?unlock-button"/.test(JSON.stringify(root));
  } finally {
    // The frame may be gone already, and the session with it.
    await session.detach().catch(() => {});
  }
}

/** Checks that autofill on page load is on, and fills a tab's page when the page is loaded again. */
export async function expectReloadFills(
  background: Page | Worker,
  { page, tabId }: BrowserTab,
  { inputs }: PageTest,
) {
  await page.reload(defaultGotoOptions);
  await page.waitForTimeout(pageLoadFillDelay);
  await expectCurrentTab(background, tabId);
  await expectInputsAutofilled(page, inputs);
}

/** Asks the extension to fill a tab, as its keyboard shortcut does. */
export async function sendFillCommand(
  background: Page | Worker,
  { tabId }: BrowserTab,
) {
  await background.evaluate(
    async ({ tabId, sender }) => {
      const tab = await chrome.tabs.get(tabId);
      const command = "collectPageDetails";
      await chrome.tabs.sendMessage(tabId, { command, tab, sender });
    },
    { tabId, sender: autofillCommandSender[AutofillCommand.Login] },
  );
}

/**
 * Chooses the first item in the open inline menu, which is a login, or the button that unlocks the
 * vault. Does not wait for the result.
 */
export async function chooseFirstMenuItem(page: Page, { inputs }: PageTest) {
  const firstInput = await firstInputOf(page, inputs);
  // A key pressed before the menu accepts it goes to the input, where a space becomes text. So
  // choose an item only once the focus has moved into the menu. Each attempt waits well past the time
  // the focus takes to move, because a second arrow key inside the menu would skip an item.
  await expect(async () => {
    await page.keyboard.press("ArrowDown");
    await expect(firstInput).not.toBeFocused({ timeout: 2000 });
  }, "the arrow key should move the focus into the inline menu").toPass({
    timeout: defaultWaitForOptions.timeout,
  });
  await page.keyboard.press("Space");
}

async function firstInputOf(page: Page, inputs: PageTest["inputs"]) {
  return await waitForInput(page, inputs[Object.keys(inputs)[0]]);
}

/** A value that a `#password` input held, and the path of the page that the input belongs to. */
export type PasswordSighting = Readonly<{ path: string; value: string }>;

/**
 * Records every value that `#password` holds, in each document that the page loads from now on. Reads
 * the input every 10 ms, so a value that is soon replaced is recorded too.
 *
 * A link on the test site changes the path first and the form later. So an input belongs to the path
 * where it was first seen, not to the path where its value was read.
 */
export async function recordPasswords(page: Page) {
  await page.addInitScript(() => {
    const sightings: { path: string; value: string }[] = [];
    const pathOf = new WeakMap<HTMLInputElement, string>();
    Object.assign(window, { passwordSightings: sightings });
    setInterval(() => {
      const input = document.querySelector<HTMLInputElement>("#password");
      if (!input) {
        return;
      }
      if (!pathOf.has(input)) {
        pathOf.set(input, location.pathname);
      }
      const path = pathOf.get(input);
      const { value } = input;
      const last = sightings[sightings.length - 1];
      if (value && (last?.value !== value || last.path !== path)) {
        sightings.push({ path, value });
      }
    }, 10);
  });
}

/** The values recorded in the page's current document. */
export async function recordedPasswords(
  page: Page,
): Promise<PasswordSighting[]> {
  return await page.evaluate(
    () =>
      (window as unknown as { passwordSightings: PasswordSighting[] })
        .passwordSightings,
  );
}

/** Whether the inline menu is on show, and has finished fading in. */
async function inlineMenuIsVisible(page: Page, extensionId: string) {
  const opacities = await inlineMenuOpacities(page, extensionId);
  return opacities.length > 0 && opacities.every((opacity) => opacity === "1");
}

/**
 * Reads the opacity of each frame that holds the inline menu. A frame is no proof that the menu shows,
 * because it is attached before the menu fades in.
 */
async function inlineMenuOpacities(
  page: Page,
  extensionId: string,
): Promise<string[]> {
  const menuUrl = `chrome-extension://${extensionId}/overlay/menu.html`;
  const opacities = await Promise.all(
    page
      .frames()
      .filter((frame) => frame.url().startsWith(menuUrl))
      .map(async (frame) => {
        try {
          const element = await frame.frameElement();
          return await element.evaluate(
            (element) => getComputedStyle(element as Element).opacity,
          );
        } catch {
          // The frame detached while it was read, so it shows nothing.
          return undefined;
        }
      }),
  );
  return opacities.filter((opacity) => opacity !== undefined);
}

/**
 * Waits for the prompt to save a new login, and checks the username and password it would save.
 *
 * The prompt shows no password, so this chooses the prompt's "Edit before saving" button and reads
 * the form that opens. That closes the prompt and leaves the vault as it was. The checks on the two
 * values are soft, so a failure tells whether the prompt lost one value or both.
 */
export async function expectSavePromptHolds(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  { username, password }: Readonly<{ username: string; password: string }>,
) {
  const prompt = await waitForSavePrompt(page, extensionId);

  const [form] = await Promise.all([
    context.waitForEvent("page"),
    prompt.getByRole("button", { name: "Edit before saving" }).click(),
  ]);
  const usernameInput = form.locator('input[formcontrolname="username"]');
  await expect(
    usernameInput,
    "the form to edit the new login should open",
  ).toBeVisible({ timeout: defaultWaitForOptions.timeout });

  await expect
    .soft(usernameInput, "the prompt should hold the typed username")
    .toHaveValue(username, { timeout: defaultWaitForOptions.timeout });
  await expect
    .soft(
      form.locator('input[formcontrolname="password"]'),
      "the prompt should hold the typed password",
    )
    .toHaveValue(password, { timeout: defaultWaitForOptions.timeout });
}

/** Waits for the prompt to save a new login to show, and resolves its frame. */
export async function waitForSavePrompt(
  page: Page,
  extensionId: string,
): Promise<Frame> {
  let prompt: Frame | undefined;
  await expect
    .poll(
      async () => {
        [prompt] = notificationFrames(page, extensionId);
        try {
          return await prompt?.getByTestId("save-notification-bar").isVisible();
        } catch {
          // The frame can detach while it is read. Let the poll retry.
          return false;
        }
      },
      {
        message: "the prompt to save a new login should appear",
        timeout: defaultWaitForOptions.timeout,
      },
    )
    .toBe(true);
  return prompt;
}

/** The notifications that the extension shows in a page. The save prompt is one kind. */
export function notificationFrames(page: Page, extensionId: string): Frame[] {
  const url = `chrome-extension://${extensionId}/notification/bar.html`;
  return page.frames().filter((frame) => frame.url().startsWith(url));
}
