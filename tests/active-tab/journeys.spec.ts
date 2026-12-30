import { defaultGotoOptions, testSiteHost } from "../../constants";
import { test, expect } from "../fixtures.browser";
import { enableAutofillOnPageLoad, expectInputsAutofilled } from "../utils";
import {
  getTestPage,
  indexUrl,
  openCurrentTab,
  pageLoadFillDelay,
  visitTab,
} from "./harness";

/*
  Tasks that take the user through several pages and tabs.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. The id in a title names its scenario in the test plan.
*/

const simple = getTestPage("/forms/login/simple");

/** Asks for a verification code. The test vault has no login for it. */
const codeUrl = `${testSiteHost}/forms/login/security-code/`;
const codeSelector = "#input-3";

test.use({ slowMo: 0 });

test.describe.configure({ timeout: 90000 });

// Overwrites the system clipboard, because a headed browser uses the real one.
test("E1: a verification code copied in another tab survives the return", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  // Random, because the clipboard can still hold the code of an earlier run.
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await enableAutofillOnPageLoad(await extensionSetup, extensionId);
  const tab = await openCurrentTab(context, background, simple.url);
  await tab.page.waitForTimeout(pageLoadFillDelay);
  await expectInputsAutofilled(tab.page, simple.inputs);
  await tab.page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(tab.page).toHaveURL(/\/forms\/response\/login-success/);
  await tab.page.goto(codeUrl, defaultGotoOptions);

  const index = await openCurrentTab(context, background, indexUrl);
  await index.page.evaluate((code) => {
    const text = document.createElement("textarea");
    text.id = "code-to-copy";
    text.value = code;
    document.body.prepend(text);
  }, code);
  await index.page.locator("#code-to-copy").selectText();
  await index.page.keyboard.press("ControlOrMeta+C");

  await visitTab(background, tab);
  const codeInput = tab.page.locator(codeSelector);
  await codeInput.click();
  await tab.page.keyboard.press("ControlOrMeta+V");
  await expect(codeInput).toHaveValue(code);

  // Neither the page nor the clipboard should change once the extension has reacted to the return.
  await tab.page.waitForTimeout(pageLoadFillDelay);
  await expect(codeInput).toHaveValue(code);
  await codeInput.fill("");
  await tab.page.keyboard.press("ControlOrMeta+V");
  await expect(codeInput).toHaveValue(code);
});
