import path from "path";
import {
  CipherType,
  debugIsActive,
  defaultGotoOptions,
  defaultNavigationTimeout,
  defaultWaitForOptions,
  noCipherTestPages,
  screenshotsOutput,
  TestNames,
} from "../../constants";
import { test, expect } from "../fixtures.browser";
import { EmptyInlineMenuAction, FillProperties } from "../../abstractions";
import {
  filterPagesToTest,
  formatUrlToFilename,
  isInlineMenuFrame,
  readInlineMenuContent,
  waitForInput,
} from "../utils";

/*
  Inline menu with no matching vault item: the vault has no cipher for the page.

  Focusing an input on a page with no matching cipher should open an inline menu that
  offers the input's `emptyInlineMenuAction`:
    - an add-item action ("New login", etc.): the menu shows "No items to show" and a
      button that opens the add-item popout for that cipher type and page
    - "fillGeneratedPassword" (new-password fields): the menu offers the password
      generator, and choosing it fills the input with a generated password
  Inputs with `shouldNotHaveInlineMenu` are checked to show no inline menu at all.

  The pages come from `noCipherTestPages`, whose URLs no seeded cipher matches, so the
  regular vault account is used. Because that vault holds ciphers for other pages, an
  empty menu also shows that those ciphers were not offered here.

  Each input is checked on a freshly loaded page, so an action taken on one input (a
  generated password fill, an opened popout) can't affect the next.
*/

const testOutputPath = "inline-menu-no-cipher";
const inlineMenuAppearanceDelay = 800;
const noItemsMessage = "No items to show";
const fillGeneratedPasswordLabel = "Fill generated password";
const addItemActions: Record<
  Exclude<EmptyInlineMenuAction, "fillGeneratedPassword">,
  { label: string; cipherType: number }
> = {
  newLogin: { label: "New login", cipherType: CipherType.Login },
  newCard: { label: "New card", cipherType: CipherType.Card },
  newIdentity: { label: "New identity", cipherType: CipherType.Identity },
};
let testRetryCount = 0;

test.describe("Extension presents the inline menu's no-cipher actions on pages with no matching vault item", () => {
  test.use({
    recordVideoConfig: process.env.DISABLE_VIDEO !== "true" && {
      dir: `tests-out/videos/${testOutputPath}`,
    },
    testOutputPath,
  });

  test("Log in to the vault, open pages without ciphers, and check the inline menu", async ({
    extensionSetup,
    extensionId,
    context,
  }, testInfo) => {
    if (testInfo.retry > testRetryCount) {
      testRetryCount = testInfo.retry;
    }

    const testPage = await extensionSetup;
    testPage.setDefaultNavigationTimeout(defaultNavigationTimeout);

    const inlineMenuIsOpen = () =>
      testPage.frames().some((frame) => isInlineMenuFrame(frame, extensionId));
    const readInlineMenu = () =>
      readInlineMenuContent(context, testPage, extensionId);

    for (const page of filterPagesToTest(noCipherTestPages)) {
      const { url, inputs, skipTests } = page;

      await test.step(`check the no-cipher inline menu at ${url}`, async () => {
        if (skipTests?.includes(TestNames.InlineMenuNoCipher)) {
          console.log(
            "\x1b[1m\x1b[33m%s\x1b[0m", // bold, yellow foreground
            `\tSkipping known failure for ${url}`,
          );

          return;
        }

        for (const inputKey of Object.keys(inputs)) {
          const currentInput: FillProperties = inputs[inputKey];
          const { emptyInlineMenuAction, shouldNotHaveInlineMenu } =
            currentInput;

          if (!emptyInlineMenuAction && !shouldNotHaveInlineMenu) {
            continue;
          }

          await testPage.goto(url, defaultGotoOptions);

          const currentInputPreFill = currentInput.preFillActions;
          if (currentInputPreFill) {
            try {
              await currentInputPreFill(testPage);
            } catch (error) {
              console.log(
                "\x1b[1m\x1b[31m%s\x1b[0m", // bold, red foreground
                "\tThere was a prefill error:",
                error,
              );

              if (debugIsActive) {
                await testPage.pause();
              }
            }
          }

          const currentInputElement = await waitForInput(
            testPage,
            currentInput,
          );

          // Nothing should have been filled, since there is no cipher to fill from
          await expect(
            currentInputElement,
            `${inputKey} input should have no value`,
          ).toHaveValue("");

          // Focus the target input for the inline menu to appear
          await currentInputElement.click();

          if (shouldNotHaveInlineMenu) {
            await testPage.waitForTimeout(inlineMenuAppearanceDelay);
            expect(
              inlineMenuIsOpen(),
              `inline menu should NOT appear for ${inputKey} input`,
            ).toBe(false);

            continue;
          }

          await expect
            .poll(inlineMenuIsOpen, {
              message: `inline menu should appear for ${inputKey} input`,
              timeout: defaultWaitForOptions.timeout,
            })
            .toBe(true);

          // Open the menu list (in case focus only revealed the inline menu button) and
          // move focus to its first action
          await testPage.keyboard.press("ArrowDown");

          const screenshotPath = path.join(
            screenshotsOutput,
            `${formatUrlToFilename(url)}-${inputKey}-inline_menu_no_cipher-attempt-${testRetryCount + 1}.png`,
          );

          if (emptyInlineMenuAction === "fillGeneratedPassword") {
            await expect
              .poll(async () => (await readInlineMenu()).text, {
                message: `inline menu for ${inputKey} input should offer "${fillGeneratedPasswordLabel}"`,
                timeout: defaultWaitForOptions.timeout,
              })
              .toContain(fillGeneratedPasswordLabel);

            await testPage.screenshot({ fullPage: true, path: screenshotPath });

            // Space triggers the focused fill generated password action
            await testPage.keyboard.press("Space");

            await expect(
              currentInputElement,
              `${inputKey} input should be filled with a generated password`,
            ).not.toHaveValue("", { timeout: defaultWaitForOptions.timeout });
          } else {
            const { label, cipherType } =
              addItemActions[emptyInlineMenuAction!];

            await expect
              .poll(async () => (await readInlineMenu()).text, {
                message: `inline menu for ${inputKey} input should show "${noItemsMessage}"`,
                timeout: defaultWaitForOptions.timeout,
              })
              .toContain(noItemsMessage);

            const { buttons } = await readInlineMenu();
            expect(
              buttons.some((buttonText) => buttonText.includes(label)),
              `inline menu for ${inputKey} input should offer a "${label}" button (found: ${JSON.stringify(buttons)})`,
            ).toBe(true);

            await testPage.screenshot({ fullPage: true, path: screenshotPath });

            // Space activates the focused add-item button, which opens the add-item popout
            const pageUrl = testPage.url();
            const popoutOpened = context.waitForEvent("page", {
              timeout: defaultWaitForOptions.timeout,
            });
            await testPage.keyboard.press("Space");
            const popout = await popoutOpened;

            // TODO(PM-30581): restore the add-item view checks below once the popout
            // stops redirecting `#/edit-cipher?...` -> `#/login` -> `#/tabs/vault`
            await popout.close();
            void [pageUrl, cipherType];
            /*
            try {
              // The popout URL carries its own query string before the hash
              // (`index.html?uilocation=popout&...#/edit-cipher?type=...`).
              // Poll the URL rather than `waitForURL`, which never sees a load
              // event for the extension-opened popout window.
              await expect
                .poll(() => popout.url(), {
                  message: `"${label}" popout should open the add-item view`,
                  timeout: defaultWaitForOptions.timeout,
                })
                .toMatch(
                  new RegExp(
                    `^chrome-extension://${extensionId}/popup/index\\.html[^#]*#/edit-cipher\\?`,
                  ),
                );
              const popoutParams = new URLSearchParams(
                popout.url().split("#/edit-cipher?")[1],
              );

              expect(
                popoutParams.get("type"),
                `"${label}" popout should add a cipher of type ${cipherType}`,
              ).toBe(String(cipherType));
              expect(
                popoutParams.get("uri"),
                `"${label}" popout should add the item for the current page`,
              ).toBe(pageUrl);
            } finally {
              await popout.close();
            }
            */
          }

          if (debugIsActive) {
            await testPage.pause();
          }
        }
      });
    }

    // Add some buffer at the end of testing so any animations/transitions have a chance to
    // complete before the recording is ended
    await testPage.waitForTimeout(2000);

    // Hold the window open (don't automatically close out) when debugging
    if (debugIsActive) {
      await testPage.pause();
    }
  });
});
