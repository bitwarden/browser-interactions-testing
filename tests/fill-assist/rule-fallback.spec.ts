import path from "path";
import { ConsoleMessage, Worker } from "@playwright/test";
import {
  debugIsActive,
  defaultGotoOptions,
  defaultWaitForOptions,
  screenshotsOutput,
  TestNames,
} from "../../constants";
import {
  fillAssistRuleFallbackFlag,
  fillAssistTestPages,
} from "../../constants/fill-assist";
import { FillAssistPageTest } from "../../abstractions";
import { AutofillCommand } from "../../enums";
import { test, expect } from "../fixtures.browser";
import {
  autofillCommandSender,
  doAutofill,
  formatUrlToFilename,
  resolveInputLocator,
  waitForInput,
} from "../utils";

/*
  Fill assist rule qualification and heuristic fallback (PM-44988, epic PM-40090).

  Each case in `fillAssistTestPages` serves a targeting rule for its URL through the local rules
  feed (`pnpm run start:fill-assist-rules`). The spec verifies three observable results per case:

    1. Field values after a message autofill (an exact match also proves there was no double fill)
    2. The content script's `[RuleQualificationService]` debug line: `proceedTargeted`,
       `structural miss`, or `in_scope_extras miss`
    3. The `fill_assist_rule_qualification_failed` event, read from the service worker's
       `[FillAssistEventReceiver:Noop]` debug log

  The same spec covers both states of the `fill-assist-rule-fallback` flag. It reads the flag from
  the server and checks each case's `fallbackOn` or `fallbackOff` expectation. With the flag off
  no qualification runs, so no qualification line or event is expected.
*/

const testOutputPath = "fill-assist-rule-fallback";
const settingPropagationDelay = 1500;
const autofillSettleDelay = 800;
const rulesStoredTimeout = 60000;

const qualificationLogPrefix = "[RuleQualificationService]";
const qualificationEventLogPrefix = "[FillAssistEventReceiver:Noop]";
const qualificationFailedEventName = "fill_assist_rule_qualification_failed";
const rulesStoredLogPattern =
  /\[TargetingRulesDataService\] Stored (\d+) domain rule sets/;

type QualificationLog = {
  result: string;
  details: { domain?: string; durationMs?: number; inScopeForms?: number };
};

type QualificationEvent = {
  name?: string;
  payload?: { domain?: string; missReason?: string; ruleId?: string };
};

/** When debug is active, only run `onlyTest` cases if any are specified */
function getFillAssistPagesToTest(): FillAssistPageTest[] {
  if (debugIsActive) {
    const onlyTestPages = fillAssistTestPages.filter(
      ({ onlyTest }) => onlyTest,
    );

    if (onlyTestPages.length) {
      return onlyTestPages;
    }
  }

  return fillAssistTestPages;
}

test.describe("Fill assist falls back to heuristics when a targeting rule misses", () => {
  test.use({
    recordVideoConfig: process.env.DISABLE_VIDEO !== "true" && {
      dir: `tests-out/videos/${testOutputPath}`,
    },
    testOutputPath,
  });

  test("Enable fill assist, load fixture rules, and run fill assist cases", async ({
    background,
    extensionId,
    extensionSetup,
    featureFlags,
  }) => {
    const fallbackEnabled = featureFlags[fillAssistRuleFallbackFlag] === true;
    console.log(
      "\x1b[1m\x1b[36m%s\x1b[0m", // cyan foreground
      `\t${fillAssistRuleFallbackFlag} is ${fallbackEnabled ? "on" : "off"}`,
    );

    // Service worker console: rule storage and qualification-failed events.
    // Parsing is queued so handle reads finish before assertions read the results.
    let storedRuleSetCount = 0;
    const qualificationEvents: QualificationEvent[] = [];
    const pendingConsoleReads: Promise<void>[] = [];

    // `background` is a `Worker` for MV3 builds; `Page` exposes the same console event
    (background as Worker).on("console", (message: ConsoleMessage) => {
      const text = message.text();

      const rulesStoredMatch = text.match(rulesStoredLogPattern);
      if (rulesStoredMatch) {
        storedRuleSetCount = Number(rulesStoredMatch[1]);
        return;
      }

      if (text.startsWith(qualificationEventLogPrefix)) {
        pendingConsoleReads.push(
          message
            .args()[1]
            ?.jsonValue()
            .then((event: QualificationEvent) => {
              qualificationEvents.push(event);
            })
            .catch(() => {}),
        );
      }
    });

    const testPage = await extensionSetup;

    // Content-script console: rule qualification results
    const qualificationLogs: QualificationLog[] = [];
    testPage.on("console", (message: ConsoleMessage) => {
      const text = message.text();
      if (!text.startsWith(qualificationLogPrefix)) {
        return;
      }

      const [labelArgument, detailsArgument] = message.args();
      pendingConsoleReads.push(
        Promise.all([labelArgument?.jsonValue(), detailsArgument?.jsonValue()])
          .then(([label, details]) => {
            qualificationLogs.push({
              result: String(label).replace(qualificationLogPrefix, "").trim(),
              details: details ?? {},
            });
          })
          .catch(() => {}),
      );
    });

    await test.step("Enable fill assist and wait for the fixture rules to load", async () => {
      await testPage.goto(
        `chrome-extension://${extensionId}/popup/index.html#/autofill`,
        defaultGotoOptions,
      );
      const fillAssistToggle = testPage.locator("#fill-assist");
      await fillAssistToggle.waitFor(defaultWaitForOptions);
      await fillAssistToggle.check();
      await expect(fillAssistToggle).toBeChecked();

      // Let the setting write reach the service worker before the next page load reads it
      await testPage.waitForTimeout(settingPropagationDelay);

      // Enabling fill assist triggers the rules fetch. A stored count of `0` comes from the
      // fetch-failure branch clearing rules, so wait for a non-zero count.
      await expect
        .poll(() => storedRuleSetCount, {
          message:
            "Fill assist rules never loaded. Is `pnpm run start:fill-assist-rules` running, and is `globalSettings__baseServiceUri__fillAssistRules` set for the server?",
          timeout: rulesStoredTimeout,
        })
        .toBeGreaterThan(0);
    });

    for (const pageTest of getFillAssistPagesToTest()) {
      const {
        autofillCommand,
        caseId,
        description,
        fallbackOff,
        fallbackOn,
        inputs,
        skipTests,
        triggerAutofillBeforePreFill,
        url,
      } = pageTest;
      const sender =
        autofillCommandSender[autofillCommand ?? AutofillCommand.Login];

      await test.step(`${caseId}: ${description} (${url})`, async () => {
        if (skipTests?.includes(TestNames.FillAssistRuleFallback)) {
          console.log(
            "\x1b[1m\x1b[33m%s\x1b[0m", // bold, yellow foreground
            `\tSkipping ${caseId} at ${url}`,
          );

          return;
        }

        // Rule state is cached per document, and fragment-only navigation keeps the document,
        // so start every case from a fresh one
        await testPage.goto("about:blank");
        await Promise.all(pendingConsoleReads.splice(0));
        qualificationLogs.length = 0;
        qualificationEvents.length = 0;

        await testPage.goto(url, defaultGotoOptions);

        const inputKeys = Object.keys(inputs);
        const firstInput = inputs[inputKeys[0]];

        if (triggerAutofillBeforePreFill) {
          await doAutofill(background, sender);
          await testPage.waitForTimeout(autofillSettleDelay);
        }

        await firstInput.preFillActions?.(testPage);
        await waitForInput(testPage, firstInput);
        await doAutofill(background, sender);

        // Pause before reading values so an expected-empty input can't pass before the fill lands
        await testPage.waitForTimeout(autofillSettleDelay);

        const unfilledInputs: string[] =
          (fallbackEnabled ? fallbackOn : fallbackOff).unfilledInputs ?? [];
        const unverifiedInputs: string[] = fallbackEnabled
          ? []
          : (fallbackOff.unverifiedInputs ?? []);

        for (const inputKey of inputKeys) {
          if (unverifiedInputs.includes(inputKey)) {
            continue;
          }

          const input = inputs[inputKey];
          const element = await resolveInputLocator(testPage, input);
          const expectedValue = unfilledInputs.includes(inputKey)
            ? ""
            : input.value;

          await expect(element, `${caseId} ${inputKey} value`).toHaveValue(
            expectedValue,
          );
        }

        await testPage.screenshot({
          fullPage: true,
          path: path.join(
            screenshotsOutput,
            testOutputPath,
            `${caseId}-${formatUrlToFilename(url)}.png`,
          ),
        });

        await Promise.all(pendingConsoleReads.splice(0));

        const expectedOutcome = fallbackEnabled ? fallbackOn.outcome : null;

        if (expectedOutcome === "targeted") {
          await expect
            .poll(() => qualificationLogs.map(({ result }) => result), {
              message: `${caseId} qualification result`,
            })
            .toEqual(["proceedTargeted"]);
        } else if (expectedOutcome === "fallback") {
          const domain = new URL(url).hostname;

          await expect
            .poll(() => qualificationLogs.map(({ result }) => result), {
              message: `${caseId} qualification result`,
            })
            .toEqual([`${fallbackOn.missReason} miss`]);
          expect(qualificationLogs[0].details.domain).toBe(domain);

          await expect
            .poll(() => qualificationEvents.length, {
              message: `${caseId} qualification-failed event count`,
            })
            .toBe(1);
          // `toMatchObject` because the receiver gets the full runtime message, so the logged event
          // also carries the transport `command` field. Switch back to `toEqual` once the receiver's
          // `FillAssistEvent` type and its actual input are reconciled (planned for fill assist M6).
          expect(qualificationEvents[0]).toMatchObject({
            name: qualificationFailedEventName,
            payload: {
              domain,
              missReason: fallbackOn.missReason,
              // Hardcoded during M3.5; see the FIXME in the extension's event emitter
              ruleId: "0",
            },
          });
        } else {
          // Intentional ignore, or the fallback flag is off: qualification never runs
          expect(
            qualificationLogs.map(({ result }) => result),
            `${caseId} qualification result`,
          ).toEqual([]);
        }

        if (expectedOutcome !== "fallback") {
          expect(
            qualificationEvents,
            `${caseId} qualification-failed events`,
          ).toEqual([]);
        }

        if (debugIsActive) {
          await testPage.pause();
        }
      });
    }

    // Hold the window open (don't automatically close out) when debugging
    if (debugIsActive) {
      await testPage.pause();
    }
  });
});
