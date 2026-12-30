import { defaultGotoOptions } from "../../constants";
import { test, expect } from "../fixtures.browser";
import {
  enableAutofillOnPageLoad,
  expectInputsAutofilled,
  expectInputsEmpty,
  resolveInputLocator,
} from "../utils";
import {
  expectCurrentTab,
  expectMenuFills,
  expectReloadFills,
  expectStaysEmpty,
  getTestPage,
  indexUrl,
  openBackgroundTab,
  openCurrentTab,
  openWindow,
  pageLoadFillDelay,
  recordedPasswords,
  recordPasswords,
  typeInto,
  visitTab,
} from "./harness";

/*
  Autofill on page load, as the user moves between tabs.

  Every test asserts what the extension does on the `main` branch of `clients`. Run the suite against
  a build of `main`, and then against a build of the branch under test. `EXTENSION_BUILD_PATH` selects
  the build. The id in a title names its scenario in the test plan.

  A test tagged `@decision` covers behavior that the branch changes on purpose, so it fails there. Its
  failure confirms the change only when a check that the page is empty reports the page's saved
  password, and every other step passes.
*/

const simple = getTestPage("/forms/login/simple");
const bare = getTestPage("/forms/login/bare-inputs-login");

// The `slowMo` fixture's default pause of 600 ms outlasts the 500 ms that a build which follows the
// active tab waits for a tab to settle, so it would hide what happens during that wait.
test.use({ slowMo: 0 });

// A key press has no timeout of its own, so a stuck page would hold the test for the default 8 minutes.
test.describe.configure({ timeout: 90000 });

test.describe("Autofill on page load follows the user", () => {
  test.beforeEach(async ({ extensionId, extensionSetup }) => {
    await enableAutofillOnPageLoad(await extensionSetup, extensionId);
  });

  test("B1: a page loaded in the current tab fills", async ({
    background,
    context,
  }) => {
    const { page, tabId } = await openCurrentTab(context, background, indexUrl);

    await page.goto(simple.url, defaultGotoOptions);

    await test.step("the page fills", async () => {
      await page.waitForTimeout(pageLoadFillDelay);
      await expectCurrentTab(background, tabId);
      await expectInputsAutofilled(page, simple.inputs);
    });
  });

  test(
    "B2: a page loaded in the background does not fill when visited",
    { tag: "@decision" },
    async ({ background, context, extensionId }) => {
      await openCurrentTab(context, background, indexUrl);
      const tab = await openBackgroundTab(context, background, simple.url);

      await test.step("the page stays empty in the background", async () => {
        // A build of `main` attempts a fill for about 2 seconds after the load, and refuses it unless
        // the tab is current. Wait that out, because a visit during it could fill.
        await tab.page.waitForTimeout(pageLoadFillDelay);
        await expectInputsEmpty(tab.page, simple.inputs);
      });

      await test.step("the page stays empty after the visit", async () => {
        await visitTab(background, tab);
        await expectStaysEmpty(tab, simple, "after the visit");
        // Nothing fills while another application has focus, so check that the tab is still current.
        await expectCurrentTab(background, tab.tabId);
      });

      await test.step("control: the inline menu fills the same tab", async () => {
        await expectMenuFills(tab.page, extensionId, simple);
      });
    },
  );

  test("B5: a page that replaced another in the background never holds the other's login", async ({
    background,
    context,
    extensionId,
  }) => {
    await openCurrentTab(context, background, indexUrl);
    const tab = await openBackgroundTab(context, background, simple.url);
    await recordPasswords(tab.page);
    await tab.page.goto(bare.url, defaultGotoOptions);
    await tab.page.waitForTimeout(pageLoadFillDelay);

    await visitTab(background, tab);
    await tab.page.waitForTimeout(pageLoadFillDelay);
    await expectCurrentTab(background, tab.tabId);

    // Proves that the recorder sees what fills the page.
    await expectMenuFills(tab.page, extensionId, bare);

    // Bare's own login may fill on the visit. B2 covers that.
    const values = (await recordedPasswords(tab.page)).map(
      ({ value }) => value,
    );
    expect(values).toContain(bare.inputs.password.value);
    expect(values).not.toContain(simple.inputs.password.value);
  });

  test("B6: text typed at once on a visit stays as typed", async ({
    background,
    context,
  }) => {
    const typed = "typed-by-user";
    await openCurrentTab(context, background, indexUrl);
    const tab = await openBackgroundTab(context, background, simple.url);
    await tab.page.waitForTimeout(pageLoadFillDelay);

    await visitTab(background, tab);
    await typeInto(tab.page, simple.inputs.username, typed);
    await tab.page.waitForTimeout(pageLoadFillDelay);
    await expectCurrentTab(background, tab.tabId);

    await expect(
      await resolveInputLocator(tab.page, simple.inputs.username),
    ).toHaveValue(typed);
  });
});

test(
  "B17: turning the setting on does not affect a document that is already open",
  { tag: "@decision" },
  async ({ background, context, extensionId, extensionSetup }) => {
    await extensionSetup;
    const tab = await openCurrentTab(context, background, indexUrl);
    const settings = await openWindow(context, background, indexUrl);
    await enableAutofillOnPageLoad(settings.page, extensionId);

    await test.step("a form that opens in the same document stays empty", async () => {
      await visitTab(background, tab);
      await tab.page.waitForTimeout(3000);
      await tab.page.getByRole("link", { name: "simple", exact: true }).click();
      await expect(tab.page).toHaveURL(/\/forms\/login\/simple/);
      await expectStaysEmpty(tab, simple, "in the same document");
      await expectCurrentTab(background, tab.tabId);
    });

    await test.step("control: a new document fills", async () => {
      await expectReloadFills(background, tab, simple);
    });
  },
);
