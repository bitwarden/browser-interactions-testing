import { type BrowserContext, type Page, type Worker } from "@playwright/test";

import { defaultWaitForOptions } from "../../constants";
import { test, expect } from "../fixtures.browser";
import { waitForInput } from "../utils";
import {
  type BrowserTab,
  expectCurrentTab,
  expectSavePromptHolds,
  getSavePromptTestPage,
  indexUrl,
  newLogin,
  openCurrentTab,
  typeInto,
  visitTab,
} from "./harness";

/*
  The prompt to save a new login, when the user leaves the form for another tab before submitting it.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. A test that passes on `main` and fails on the branch points to a regression, if
  the form's control passes on both. The id in a title names its scenario in the test plan.

  Each form has a control, which submits the login without leaving. While a form's control fails, its
  other tests say nothing about the absence.

  A test tagged `@known-failure` fails on `main`, at the check that the prompt appears. Any other
  failure there is a different problem.
*/

const simple = getSavePromptTestPage("/forms/login/simple");
const hidden = getSavePromptTestPage("/forms/login/hidden-login");
const animated = getSavePromptTestPage(
  "/forms/multi-step/login-animated-password",
);

/** Hidden asks for a username and an email. The prompt offers the email as the username. */
const newEmailLogin = { ...newLogin, username: "new+bwplaywright@example.com" };

/** How long the user stays away. A build that follows the active tab stops monitoring after 15 s. */
const absence = 20000;

/** How long the extension has to find a page's inputs before the user acts on them. */
const monitoringDelay = 3000;

/** A build that follows the active tab waits this long after a visit before it acts on the tab. */
const settleDelay = 500;

// The `slowMo` fixture's default pause of 600 ms would delay the quick submission that A7 depends on.
test.use({ slowMo: 0 });

// The absence takes 20 seconds, and signing in takes about as long again.
test.describe.configure({ timeout: 120000 });

test.beforeEach(async ({ extensionSetup }) => {
  await extensionSetup;
});

test.describe("The save prompt holds a login typed in one step", () => {
  test("control: submitted without leaving", async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, simple.url);
    await typeLogin(tab.page);
    await expectCurrentTab(background, tab.tabId);

    await submitLogin(tab.page);

    await expectSavePromptHolds(context, tab.page, extensionId, newLogin);
  });

  test("A6: submitted a while after a long absence", async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, simple.url);
    await typeLogin(tab.page);
    await leaveAndReturn(context, background, tab);
    await waitForMonitoring(background, tab);

    await submitLogin(tab.page);

    await expectSavePromptHolds(context, tab.page, extensionId, newLogin);
  });

  test("A7: submitted at once on return from a long absence", async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, simple.url);
    await typeLogin(tab.page);
    await leave(context, background, tab);

    const returnedAt = Date.now();
    await visitTab(background, tab);
    await clickLogin(tab.page);
    expect(
      Date.now() - returnedAt,
      "the click should come too soon for the tab to settle, or the test proves nothing",
    ).toBeLessThan(settleDelay);

    await expectSubmitted(tab.page);
    await expectSavePromptHolds(context, tab.page, extensionId, newLogin);
  });
});

test.describe("The save prompt holds a login typed in several steps", () => {
  test("control: typed without leaving", async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, hidden.url);
    await submitEmail(tab.page);
    await waitForMonitoring(background, tab);

    await submitHiddenPassword(tab.page);

    await expectSavePromptHolds(context, tab.page, extensionId, newEmailLogin);
  });

  test("A8b: typed on both sides of a long absence", async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, hidden.url);
    await submitEmail(tab.page);
    await leaveAndReturn(context, background, tab);
    await waitForMonitoring(background, tab);

    await submitHiddenPassword(tab.page);

    await expectSavePromptHolds(context, tab.page, extensionId, newEmailLogin);
  });
});

test.describe(
  "The save prompt holds a login typed in two separate forms",
  { tag: "@known-failure" },
  () => {
    test("control: typed without leaving", async ({
      background,
      context,
      extensionId,
    }) => {
      const tab = await openCurrentTab(context, background, animated.url);
      await submitUsername(tab.page);
      await waitForMonitoring(background, tab);

      await submitAnimatedPassword(tab.page);

      await expectSavePromptHolds(context, tab.page, extensionId, newLogin);
    });

    test("A8: typed on both sides of a long absence", async ({
      background,
      context,
      extensionId,
    }) => {
      const tab = await openCurrentTab(context, background, animated.url);
      await submitUsername(tab.page);
      await leaveAndReturn(context, background, tab);
      await waitForMonitoring(background, tab);

      await submitAnimatedPassword(tab.page);

      await expectSavePromptHolds(context, tab.page, extensionId, newLogin);
    });
  },
);

async function typeLogin(page: Page) {
  await page.waitForTimeout(monitoringDelay);
  await typeInto(page, simple.inputs.username, newLogin.username);
  await typeInto(page, simple.inputs.password, newLogin.password);
}

async function clickLogin(page: Page) {
  // Do not wait for the navigation that the click starts, which would count towards the click's time.
  await page
    .getByRole("button", { name: "Login", exact: true })
    .click({ noWaitAfter: true });
}

async function submitLogin(page: Page) {
  await clickLogin(page);
  await expectSubmitted(page);
}

/** Completes the username and email steps of Hidden, and waits for its password step to show. */
async function submitEmail(page: Page) {
  const { username, email, password } = hidden.inputs;
  await page.waitForTimeout(monitoringDelay);
  await username.preFillActions(page);
  await typeInto(page, username, newLogin.username);
  await page.keyboard.press("Enter");
  await typeInto(page, email, newEmailLogin.username);
  await page.keyboard.press("Enter");
  await waitForInput(page, password);
}

async function submitHiddenPassword(page: Page) {
  await typeInto(page, hidden.inputs.password, newEmailLogin.password);
  await page.keyboard.press("Enter");
  await expectSubmitted(page);
}

/** Submits the username form of Animated, and waits for its password form to show. */
async function submitUsername(page: Page) {
  await page.waitForTimeout(monitoringDelay);
  await typeInto(page, animated.inputs.username, newLogin.username);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await waitForInput(page, animated.inputs.password);
}

async function submitAnimatedPassword(page: Page) {
  await typeInto(page, animated.inputs.password, newLogin.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectSubmitted(page);
}

/** Without this, a form that was never submitted would look like a missing prompt. */
async function expectSubmitted(page: Page) {
  await expect(page, "the form should submit").toHaveURL(
    /\/forms\/response\/login-success/,
    { timeout: defaultWaitForOptions.timeout },
  );
}

/** Gives the extension time to find the inputs, and checks that the tab is still current after it. */
async function waitForMonitoring(background: Page | Worker, tab: BrowserTab) {
  await tab.page.waitForTimeout(monitoringDelay);
  await expectCurrentTab(background, tab.tabId);
}

/** Spends the absence on a page in another tab. */
async function leave(
  context: BrowserContext,
  background: Page | Worker,
  tab: BrowserTab,
) {
  await openCurrentTab(context, background, indexUrl);
  await tab.page.waitForTimeout(absence);
}

async function leaveAndReturn(
  context: BrowserContext,
  background: Page | Worker,
  tab: BrowserTab,
) {
  await leave(context, background, tab);
  await visitTab(background, tab);
}
