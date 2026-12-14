import { Page } from "@playwright/test";
import { FillAssistPageTest, PageTest } from "../../abstractions";
import { testSiteHost } from "../server";
import { testEmail, testUserName } from "../settings";
import { TestNames } from "../test-pages";

/*
  Fill assist broken-rule fixtures (PM-44988)

  Each case pairs a test-the-web page URL (pathname + `#fragment`) with the targeting rule served
  for it by `pnpm run start:fill-assist-rules`. Fragments let several cases share one page with
  different rules. See `README.md` in this directory for layout, inclusion criteria, and how to run.

  Notes:
    - URLs use the trailing slash Docusaurus serves; the rules server strips it from pathname keys
    - case IDs follow the PM-44988 plan: B = rule misses, Q = rule qualifies, G = behavior guard
    - no case declares a rule for an iframe's own URL (`/login-page-bare`); a child-frame rule would
      short-circuit the child-frame fallback dispatch
*/

/** Accept the iframe fill prompt. Several cases share one page object, so tolerate the dialog already being handled. */
const acceptIframeFillDialog = async (page: Page) => {
  page.once("dialog", (dialog) => dialog.accept().catch(() => {}));
};

const simpleUrl = `${testSiteHost}/forms/login/simple/`;
const simpleInputs: PageTest["inputs"] = {
  username: { selector: "#username", value: testUserName },
  password: { selector: "#password", value: "fakeBasicFormPassword" },
};

const honeypotUrl = `${testSiteHost}/forms/login/login-honeypot/`;
const honeypotInputs: PageTest["inputs"] = {
  username: { selector: "#username", value: testUserName },
  password: { selector: "#password", value: "fakeLoginHoneypotPassword" },
  // The CSS-hidden honeypot password input; it must never receive the vault password
  newPassword: {
    selector: "input[name='honeypotPassword']",
    value: "fakeLoginHoneypotPassword",
  },
};

const newsletterAlongsideLoginUrl = `${testSiteHost}/forms/subscribe/newsletter-alongside-login/`;
const newsletterAlongsideLoginInputs: PageTest["inputs"] = {
  // The unrelated newsletter form's email input; a login fill must leave it empty
  email: { selector: "#newsletter-contact", value: testEmail },
  password: {
    selector: "#login-password",
    value: "fakeNewsletterAlongsideLoginPassword",
  },
};

const shadowRootInputsUrl = `${testSiteHost}/forms/login/shadow-root-inputs/`;
const shadowRootInputs: PageTest["inputs"] = {
  username: {
    selector: async (page) => await page.getByLabel("Username"),
    value: testUserName,
  },
  password: {
    selector: async (page) => await page.getByLabel("Password"),
    value: "fakeShadowRootInputsPassword",
  },
};

const bareInputsUrl = `${testSiteHost}/forms/login/bare-inputs-login/`;
const bareInputs: PageTest["inputs"] = {
  username: { selector: "#username", value: testUserName },
  password: { selector: "#password", value: "fakeBareInputsPassword" },
};

const iframeLoginUrl = `${testSiteHost}/forms/login/iframe-login/`;
const iframeLoginInputs: PageTest["inputs"] = {
  username: {
    preFillActions: acceptIframeFillDialog,
    selector: async (page) =>
      await page.frameLocator("#test-iframe").locator("#username"),
    value: testUserName,
  },
  password: {
    selector: async (page) =>
      await page.frameLocator("#test-iframe").locator("#password"),
    value: "fakeIframeBasicFormPassword",
  },
};

const hiddenLoginUrl = `${testSiteHost}/forms/login/hidden-login/`;

// @TODO pending test-the-web page (PM-44988): a login form that also holds an `<input type="hidden" id="legacy-password">`
const hiddenTypeInputLoginUrl = `${testSiteHost}/forms/login/hidden-type-input-login/`;
const hiddenTypeInputLoginInputs: PageTest["inputs"] = {
  username: { selector: "#username", value: testUserName },
  password: {
    selector: "#password",
    value: "fakeHiddenTypeInputLoginPassword",
  },
};

// @TODO pending test-the-web page (PM-44988): open-shadow custom elements shaped like Google Identity Services,
// `gi-login.hydrated >>> gi-sign-in-combo.hydrated >>> gi-form.hydrated form.form`, with `#identifier` and `#password` inputs
const gisShadowLoginUrl = `${testSiteHost}/forms/login/gis-shadow-login/`;
const gisShadowLoginInputs: PageTest["inputs"] = {
  username: { selector: "gi-form input#identifier", value: testUserName },
  password: {
    selector: "gi-form input#password",
    value: "fakeGisShadowLoginPassword",
  },
};
const gisFormSelector =
  "gi-login.hydrated >>> gi-sign-in-combo.hydrated >>> gi-form.hydrated form.form";

export const fillAssistTestPages: FillAssistPageTest[] = [
  // B: the rule misses and the heuristic fallback fills
  {
    caseId: "B1",
    description: "Selector matches nothing (site redesign)",
    source: "PM-44988 plan; tech breakdown PM-42378 Coverage and gaps",
    url: `${simpleUrl}#b1`,
    inputs: simpleInputs,
    rule: [
      {
        category: "account-login",
        fields: { username: ["#user-redesigned"], password: ["#password"] },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: { unfilledInputs: ["username"] },
  },
  {
    caseId: "B2",
    description: 'Selector resolves to an `<input type="hidden">`',
    source: "Tech breakdown PM-42378 L524",
    url: `${hiddenTypeInputLoginUrl}#b2`,
    inputs: hiddenTypeInputLoginInputs,
    rule: [
      {
        category: "account-login",
        fields: { username: ["#username"], password: ["#legacy-password"] },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: { unfilledInputs: ["password"] },
    skipTests: [
      TestNames.FillAssistRuleFallback, // @TODO pending test-the-web page `hidden-type-input-login` (PM-44988)
    ],
  },
  {
    caseId: "B3",
    description: "Selector resolves to a CSS-hidden element (honeypot)",
    source: "Tech breakdown PM-42378 L524",
    url: `${honeypotUrl}#b3`,
    inputs: honeypotInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: ["#username"],
          password: ["input[name='honeypotPassword']"],
        },
      },
    ],
    fallbackOn: {
      outcome: "fallback",
      missReason: "structural",
      unfilledInputs: ["newPassword"],
    },
    fallbackOff: {
      unfilledInputs: ["password"],
      unverifiedInputs: ["newPassword"],
    },
  },
  {
    caseId: "B4",
    description: "Every selector alternative fails",
    source: "PM-44988 plan",
    url: `${simpleUrl}#b4`,
    inputs: simpleInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: ["#login-v1", "input[name='user-v2']"],
          password: ["#password"],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: { unfilledInputs: ["username"] },
  },
  {
    caseId: "B5",
    description: "Multi-element selector sequence is partly missing",
    source: "PM-44988 plan",
    url: `${simpleUrl}#b5`,
    inputs: simpleInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: [["#username", "#username-confirm"]],
          password: ["#password"],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    // How the pre-M3.5 fill engine handles a partly resolving sequence is out of scope here
    fallbackOff: { unverifiedInputs: ["username"] },
  },
  {
    caseId: "B6",
    description: "Shadow DOM `>>>` selector fails inside the shadow root",
    source: "PM-44988 plan",
    url: `${shadowRootInputsUrl}#b6`,
    inputs: shadowRootInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: ["md-outlined-text-field#username >>> textarea"],
          password: ["md-outlined-text-field#password >>> input"],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: { unfilledInputs: ["username"] },
  },
  {
    caseId: "B7",
    description:
      "Google Identity Services-shaped shadow DOM rule with one segment missing",
    source: "Tech breakdown PM-42378 L501",
    url: `${gisShadowLoginUrl}#b7`,
    inputs: gisShadowLoginInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: [
            "gi-login.hydrated >>> gi-sign-in-combo-v2.hydrated >>> gi-form.hydrated form.form input#identifier",
          ],
          password: [`${gisFormSelector} input#password`],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: { unfilledInputs: ["username"] },
    skipTests: [
      TestNames.FillAssistRuleFallback, // @TODO pending test-the-web page `gis-shadow-login` (PM-44988)
    ],
  },
  {
    caseId: "B8",
    description:
      "Rule omits a fillable field in the same form (in-scope extras)",
    source: "PM-44988 plan; tech breakdown PM-42378 Coverage and gaps",
    url: `${simpleUrl}#b8`,
    inputs: simpleInputs,
    rule: [{ category: "account-login", fields: { password: ["#password"] } }],
    fallbackOn: { outcome: "fallback", missReason: "in_scope_extras" },
    fallbackOff: { unfilledInputs: ["username"] },
  },
  {
    caseId: "B9",
    description: "First-hop iframe named by the rule is missing",
    source: "PM-44988 plan",
    url: `${iframeLoginUrl}#b9`,
    inputs: iframeLoginInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: ["#missing-iframe >>> #username"],
          password: ["#missing-iframe >>> #password"],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    // The child frame has no rule of its own, so it fills through its own heuristics either way
    fallbackOff: {},
  },
  {
    caseId: "B10",
    description:
      "Parent-frame structural miss dispatches the fallback to the iframe",
    source: "PM-44988 plan; PM-44986",
    url: `${iframeLoginUrl}#b10`,
    inputs: iframeLoginInputs,
    rule: [
      {
        category: "account-login",
        // The broken container fails the parent-frame structural check; an iframe `>>>`
        // selector only checks its first hop, so the field selectors alone would qualify
        container: ["#login-container-redesigned"],
        fields: {
          username: ["#test-iframe >>> #username-redesigned"],
          password: ["#test-iframe >>> #password-redesigned"],
        },
      },
    ],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    // The child frame has no rule of its own, so it fills through its own heuristics either way
    fallbackOff: {},
  },

  // Q: the rule qualifies and no fallback runs
  {
    caseId: "Q1",
    description: "Valid rule",
    source: "PM-44988 plan",
    url: `${simpleUrl}#q1`,
    inputs: simpleInputs,
    rule: [
      {
        category: "account-login",
        fields: { username: ["#username"], password: ["#password"] },
      },
    ],
    fallbackOn: { outcome: "targeted" },
    fallbackOff: {},
  },
  {
    caseId: "Q2",
    description:
      "Unrelated newsletter form on the page; extras are only checked in in-scope forms",
    source: "Tech breakdown PM-42378 L520",
    url: `${newsletterAlongsideLoginUrl}#q2`,
    inputs: newsletterAlongsideLoginInputs,
    rule: [
      { category: "account-login", fields: { password: ["#login-password"] } },
    ],
    fallbackOn: { outcome: "targeted", unfilledInputs: ["email"] },
    fallbackOff: { unfilledInputs: ["email"] },
  },
  {
    caseId: "Q3",
    description: "Only undeclared fields are CSS-hidden honeypots",
    source: "PM-44988 plan",
    url: `${honeypotUrl}#q3`,
    inputs: honeypotInputs,
    rule: [
      {
        category: "account-login",
        fields: { username: ["#username"], password: ["#password"] },
      },
    ],
    fallbackOn: { outcome: "targeted", unfilledInputs: ["newPassword"] },
    fallbackOff: { unfilledInputs: ["newPassword"] },
  },
  {
    caseId: "Q4",
    description: "Declared inputs sit outside any `<form>`",
    source: "Tech breakdown PM-42378 L521",
    url: `${bareInputsUrl}#q4`,
    inputs: bareInputs,
    rule: [
      {
        category: "account-login",
        fields: { username: ["#username"], password: ["#password"] },
      },
    ],
    fallbackOn: { outcome: "targeted" },
    fallbackOff: {},
  },
  {
    caseId: "Q4b",
    description:
      "Formless page with an undeclared fillable input still qualifies (known limitation, measured)",
    source: "Tech breakdown PM-42378 L521, Known Limitations",
    url: `${bareInputsUrl}#q4b`,
    inputs: bareInputs,
    rule: [{ category: "account-login", fields: { password: ["#password"] } }],
    fallbackOn: { outcome: "targeted", unfilledInputs: ["username"] },
    fallbackOff: { unfilledInputs: ["username"] },
  },
  {
    caseId: "Q5",
    description:
      "Google Identity Services-shaped shadow DOM rule with every segment resolving",
    source: "Tech breakdown PM-42378 L501",
    url: `${gisShadowLoginUrl}#q5`,
    inputs: gisShadowLoginInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: [`${gisFormSelector} input#identifier`],
          password: [`${gisFormSelector} input#password`],
        },
      },
    ],
    fallbackOn: { outcome: "targeted" },
    fallbackOff: {},
    skipTests: [
      TestNames.FillAssistRuleFallback, // @TODO pending test-the-web page `gis-shadow-login` (PM-44988)
    ],
  },
  {
    caseId: "Q6",
    description:
      "Cross-frame rule qualifies and the iframe fills through targeted fields",
    source: "Tech breakdown PM-42378 L522",
    url: `${iframeLoginUrl}#q6`,
    inputs: iframeLoginInputs,
    rule: [
      {
        category: "account-login",
        fields: {
          username: ["#test-iframe >>> #username"],
          password: ["#test-iframe >>> #password"],
        },
      },
    ],
    fallbackOn: { outcome: "targeted" },
    fallbackOff: {},
  },

  // G: behavior guards
  {
    caseId: "G1",
    description:
      "Intentional ignore (`null` rule) is honored; the fallback must not override it",
    source: "Tech breakdown PM-42378 L526",
    url: `${simpleUrl}#g1`,
    inputs: simpleInputs,
    rule: null,
    fallbackOn: {
      outcome: "ignored",
      unfilledInputs: ["username", "password"],
    },
    fallbackOff: { unfilledInputs: ["username", "password"] },
  },
  {
    caseId: "G3",
    description:
      "After a miss, a form rendered without navigation fills by heuristics and targeted fill does not return",
    source: "Tech breakdown PM-42378 L534",
    url: `${hiddenLoginUrl}#g3`,
    triggerAutofillBeforePreFill: true,
    inputs: {
      username: {
        preFillActions: async (page) => {
          // Render the login form after the rule has already been qualified
          await page
            .getByRole("button", { name: "Show login", exact: true })
            .click();
        },
        selector: "#username",
        value: testUserName,
      },
    },
    rule: [{ category: "account-login", fields: { username: ["#username"] } }],
    fallbackOn: { outcome: "fallback", missReason: "structural" },
    fallbackOff: {},
  },
];
