import { PageTest } from "./test-pages";

/*
  Shapes mirrored from the map-the-web Forms Map (`forms.v1.schema.json`, schemaVersion 1.1.0)
  and the extension's `FormContent` type. Only the subset the fill assist fixtures use is typed.
*/

type FillAssistFormCategory =
  | "account-creation"
  | "account-login"
  | "account-recovery"
  | "account-update"
  | "address"
  | "identity"
  | "payment-card"
  | "search"
  | "signup";

/** A CSS selector, optionally using `>>>` to pierce shadow DOM or iframe boundaries. */
type FillAssistDeepSelector = string;

/** Multiple elements that together compose one value (e.g. a split OTP input). */
type FillAssistDeepSelectorSequence = FillAssistDeepSelector[];

type FillAssistFormContent = {
  category: FillAssistFormCategory;
  container?: FillAssistDeepSelector[];
  fields: {
    [fieldKey: string]: (
      FillAssistDeepSelector | FillAssistDeepSelectorSequence
    )[];
  };
};

type FillAssistFragmentRules = {
  [fragment: string]: { forms: FillAssistFormContent[] } | null;
};

type FillAssistFormsMap = {
  schemaVersion: string;
  hosts: {
    [host: string]: {
      pathnames: {
        [pathname: string]: { fragments: FillAssistFragmentRules };
      };
    };
  };
};

type FillAssistManifest = {
  buildId: string;
  timestamp: string;
  gitSha: string;
  maps: {
    forms: {
      v1: { filename: string; cid: string; schema: string };
    };
  };
};

/** Matches the extension's `FillAssistMissReason` values. */
type FillAssistMissReason = "structural" | "in_scope_extras";

type FillAssistInputKey = keyof PageTest["inputs"];

type FillAssistFallbackOnExpectation = {
  /**
   * - `targeted`: the rule qualifies (`proceedTargeted`), no qualification-failed event
   * - `fallback`: the rule misses and heuristics run; one qualification-failed event with `missReason`
   * - `ignored`: the rule is an intentional "don't fill" (`null`); qualification never runs
   */
  outcome: "targeted" | "fallback" | "ignored";
  missReason?: FillAssistMissReason;
  /** Inputs expected to stay empty; every other input is expected to hold its `value` */
  unfilledInputs?: FillAssistInputKey[];
};

type FillAssistFallbackOffExpectation = {
  /** Inputs expected to stay empty; every other input is expected to hold its `value` */
  unfilledInputs?: FillAssistInputKey[];
  /** Inputs whose pre-M3.5 fill result is not asserted, because it depends on fill-engine details out of scope for this suite */
  unverifiedInputs?: FillAssistInputKey[];
};

type FillAssistPageTest = PageTest & {
  /** Case ID used in the README and the PM-44988 plan (e.g. `B1`, `Q2`, `G3`) */
  caseId: string;
  /** Short description of the failure mode or guard */
  description: string;
  /** Where the case came from (CS ticket key, map-the-web host and commit, or tech breakdown reference) */
  source: string;
  /** Rule served for this case's URL (pathname + fragment); `null` is an intentional "don't fill" */
  rule: FillAssistFormContent[] | null;
  /** Expected behavior when `fill-assist-rule-fallback` is on */
  fallbackOn: FillAssistFallbackOnExpectation;
  /** Expected (pre-M3.5) behavior when `fill-assist-rule-fallback` is off */
  fallbackOff: FillAssistFallbackOffExpectation;
  /**
   * Trigger an autofill before running the first input's `preFillActions`, so the rule is
   * qualified (and misses) before the form renders. Used to exercise forms rendered after
   * page load without navigation.
   */
  triggerAutofillBeforePreFill?: boolean;
};

export {
  FillAssistFormContent,
  FillAssistFormsMap,
  FillAssistManifest,
  FillAssistMissReason,
  FillAssistPageTest,
};
