import { defaultGotoOptions } from "../../constants";
import { test } from "../fixtures.browser";
import {
  expectMenuFills,
  getTestPage,
  indexUrl,
  openCurrentTab,
  visitTab,
} from "./harness";

/*
  The inline menu, when the user returns to a tab. Autofill on page load is off.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. The id in a title names its scenario in the test plan.
*/

const simple = getTestPage("/forms/login/simple");

// The user returns and clicks at once, so do not add the `slowMo` fixture's pause of 600 ms.
test.use({ slowMo: 0 });

test.describe.configure({ timeout: 90000 });

test.beforeEach(async ({ extensionSetup }) => {
  await extensionSetup;
});

// A build that follows the active tab stops monitoring a tab 15 s after the user leaves it.
for (const { id, absence, seconds } of [
  { id: "A1", absence: "short", seconds: 5 },
  { id: "A2", absence: "long", seconds: 20 },
]) {
  test(`${id}: the inline menu fills a reloaded page after a ${absence} absence`, async ({
    background,
    context,
    extensionId,
  }) => {
    const tab = await openCurrentTab(context, background, simple.url);
    await expectMenuFills(tab.page, extensionId, simple);
    await tab.page.reload(defaultGotoOptions);

    await openCurrentTab(context, background, indexUrl);
    await tab.page.waitForTimeout(seconds * 1000);
    await visitTab(background, tab);

    await expectMenuFills(tab.page, extensionId, simple);
  });
}
