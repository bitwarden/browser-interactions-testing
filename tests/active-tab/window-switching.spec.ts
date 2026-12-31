import { defaultGotoOptions } from "../../constants";
import { test } from "../fixtures.browser";
import { enableAutofillOnPageLoad } from "../utils";
import {
  expectCurrentTab,
  expectMenuFills,
  expectReloadFills,
  expectStaysEmpty,
  getTestPage,
  indexUrl,
  openCurrentTab,
  openWindow,
  visitTab,
} from "./harness";

/*
  Autofill, as the user moves between windows.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. The id in a title names its scenario in the test plan.

  Each check is followed by one that the expected window still has the focus. The operating system can
  give the focus to another window, and the check above then means nothing.

  A test tagged `@decision` covers behavior that the branch changes on purpose, so it fails there. Its
  failure confirms the change only at the step that gives the window the focus, and when the failed
  check reports Simple's saved login.
*/

const simple = getTestPage("/forms/login/simple");
const bare = getTestPage("/forms/login/bare-inputs-login");

// A build that follows the active tab acts 500 ms after the focus moves, so do not add the `slowMo`
// fixture's pause of 600 ms.
test.use({ slowMo: 0 });

test.describe.configure({ timeout: 90000 });

test("C1: the inline menu fills each window's own login", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  await extensionSetup;
  const first = await openCurrentTab(context, background, simple.url);
  const second = await openWindow(context, background, bare.url);

  for (const visit of ["first", "second"]) {
    for (const { tab, testPage } of [
      { tab: first, testPage: simple },
      { tab: second, testPage: bare },
    ]) {
      await test.step(`${visit} visit to ${testPage.url}`, async () => {
        await visitTab(background, tab);
        await tab.page.reload(defaultGotoOptions);
        await expectMenuFills(tab.page, extensionId, testPage);
        await expectCurrentTab(background, tab.tabId);
      });
    }
  }
});

test.describe("Autofill on page load ignores a window without focus", () => {
  test.beforeEach(async ({ extensionId, extensionSetup }) => {
    await enableAutofillOnPageLoad(await extensionSetup, extensionId);
  });

  test(
    "C2: a page loaded in another window does not fill",
    { tag: "@decision" },
    async ({ background, context, extensionId }) => {
      const focused = await openCurrentTab(context, background, indexUrl);
      const other = await openWindow(context, background, indexUrl);
      await visitTab(background, focused);

      await test.step("the page stays empty without the focus", async () => {
        // A window settles 500 ms after its tab becomes active. A page that loads sooner is dropped, so
        // the test would pass for that reason and not because the window has no focus.
        await other.page.waitForTimeout(2000);
        await other.page.goto(simple.url, defaultGotoOptions);
        await expectStaysEmpty(other, simple, "without the focus");
        await expectCurrentTab(background, focused.tabId);
      });

      await test.step("the page stays empty with the focus", async () => {
        await visitTab(background, other);
        await expectStaysEmpty(other, simple, "with the focus");
        await expectCurrentTab(background, other.tabId);
      });

      await test.step("control: the inline menu fills the same tab", async () => {
        await expectMenuFills(other.page, extensionId, simple);
      });

      await test.step("control: a page loaded with the focus fills", async () => {
        await expectReloadFills(background, other, simple);
      });
    },
  );

  test("C7: a popup window that opens without the focus does not fill", async ({
    background,
    context,
    extensionId,
  }) => {
    const focused = await openCurrentTab(context, background, indexUrl);
    const popup = await openWindow(context, background, simple.url, {
      focused: false,
      type: "popup",
    });

    await test.step("the page stays empty without the focus", async () => {
      await expectStaysEmpty(popup, simple, "without the focus");
      await expectCurrentTab(background, focused.tabId);
    });

    await test.step("the page stays empty with the focus", async () => {
      await visitTab(background, popup);
      await expectStaysEmpty(popup, simple, "with the focus");
      await expectCurrentTab(background, popup.tabId);
    });

    await test.step("control: the inline menu fills the popup window", async () => {
      await expectMenuFills(popup.page, extensionId, simple);
    });

    await test.step("control: a page loaded with the focus fills", async () => {
      await expectReloadFills(background, popup, simple);
    });
  });
});
