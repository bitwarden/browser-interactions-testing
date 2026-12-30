import { test, expect } from "../fixtures.browser";
import { enableAutofillOnPageLoad } from "../utils";
import {
  chooseFirstMenuItem,
  expectCurrentTab,
  expectInlineMenu,
  expectMenuFills,
  expectStaysEmpty,
  getTestPage,
  openCurrentTab,
  openInlineMenu,
  type PasswordSighting,
  recordedPasswords,
  recordPasswords,
} from "./harness";

/*
  Which page a fill is for, when the page changes between the request and the fill.

  Run the suite against a build of the `main` branch of `clients`, and then against a build of the
  branch under test. The id in a title names its scenario in the test plan.

  A test tagged `@decision` covers behavior that the branch changes on purpose, so it fails there. Its
  failure confirms the change only when the failed check reports Simple's saved password, and every
  other step passes.

  A test tagged `@known-failure` fails on `main` too, at the check that Bare never holds Simple's
  password. That depends on timing, so a pass proves little. Any other failure is a different problem.
*/

const simple = getTestPage("/forms/login/simple");
const bare = getTestPage("/forms/login/bare-inputs-login");

// These tests act within the time that a fill takes, so do not add the `slowMo` fixture's pause.
test.use({ slowMo: 0 });

test.describe.configure({ timeout: 120000 });

test(
  "G1: a login chosen after the URL changes does not fill",
  { tag: "@decision" },
  async ({ background, context, extensionId, extensionSetup }) => {
    await extensionSetup;
    const tab = await openCurrentTab(context, background, simple.url);
    await openInlineMenu(tab.page, extensionId, simple);
    await tab.page.evaluate(() =>
      history.replaceState(history.state, "", "#changed"),
    );

    await test.step("the page stays empty", async () => {
      // With the menu closed, no login can be chosen, and the page would stay empty for that reason.
      await tab.page.waitForTimeout(500);
      await expectInlineMenu(tab.page, extensionId);
      await chooseFirstMenuItem(tab.page, simple);
      await expectStaysEmpty(tab, simple, "after the URL changes");
      await expectCurrentTab(background, tab.tabId);
      expect(new URL(tab.page.url()).hash).toBe("#changed");
    });
  },
);

// Shows that G1's page can be filled at the changed URL, so G1 means nothing while this fails.
test("G2: a login chosen from a menu opened after the URL changes fills", async ({
  background,
  context,
  extensionId,
  extensionSetup,
}) => {
  await extensionSetup;
  const { page } = await openCurrentTab(context, background, simple.url);
  await page.waitForTimeout(2000);
  await page.evaluate(() =>
    history.replaceState(history.state, "", "#changed"),
  );

  await expectMenuFills(page, extensionId, simple);

  expect(new URL(page.url()).hash).toBe("#changed");
});

test(
  "G3: a page-load fill for one form never reaches the form that replaces it",
  { tag: "@known-failure" },
  async ({ background, context, extensionId, extensionSetup }) => {
    await enableAutofillOnPageLoad(await extensionSetup, extensionId);
    const { page, tabId } = await openCurrentTab(context, background, bare.url);
    await recordPasswords(page);

    const recorded: PasswordSighting[] = [];
    const misplaced: (PasswordSighting & { delay: number })[] = [];
    // Builds fill at different times after the load, so the clicks cover the first second.
    for (let delay = 0; delay < 1000; delay += 50) {
      await page.goto(simple.url, { waitUntil: "load" });
      await page.waitForTimeout(delay);
      await page
        .getByRole("link", { name: "bare inputs", exact: true })
        .click();
      await expect(page).toHaveURL(/\/forms\/login\/bare-inputs-login/);
      // Longer than a fill that began before the click can take.
      await page.waitForTimeout(3000);

      const sightings = await recordedPasswords(page);
      recorded.push(...sightings);
      misplaced.push(
        ...sightings
          .filter(
            ({ path, value }) =>
              path.includes("bare-inputs-login") &&
              value === simple.inputs.password.value,
          )
          .map((sighting) => ({ ...sighting, delay })),
      );
    }

    await expectCurrentTab(background, tabId);
    expect(
      recorded.map(({ value }) => value),
      "at least one click should land after Simple's fill began",
    ).toContain(simple.inputs.password.value);
    expect(misplaced, "Bare should never hold Simple's password").toEqual([]);
  },
);
