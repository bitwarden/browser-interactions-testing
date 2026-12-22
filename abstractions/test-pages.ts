import { Page, Locator } from "@playwright/test";
import { TestNames } from "../constants";
import { AutofillCommand } from "../enums";

/** The action the inline menu offers when the vault has no cipher for the page: an
    add-item button, or (on password fields not marked `current-password`) the password
    generator. */
type EmptyInlineMenuAction =
  "newLogin" | "newCard" | "newIdentity" | "fillGeneratedPassword";

type FillProperties = {
  multiStepNextInputKey?: string;
  preFillActions?: (page: Page) => void;
  selector: string | ((page: Page) => Promise<Locator>);
  /** How autofill verification reads the filled value. "value" (default): `toHaveValue`. "text": `toHaveText` — for non-input mirrors used as side channels (e.g. inputs inside closed shadow roots that Playwright can't reach directly). */
  verifyAccessor?: "value" | "text";
  /** The action the inline menu should offer on this input when the vault has no cipher for the page. The no-cipher inline menu suite checks only inputs with this or `shouldNotHaveInlineMenu`. */
  emptyInlineMenuAction?: EmptyInlineMenuAction;
  /** Represents the expectation that the inline menu should not appear on the input */
  shouldNotHaveInlineMenu?: boolean;
  /** Represents the expectation that the input should not be autofilled */
  shouldNotAutofill?: boolean;
  /** Skip the (Playwright) action of manually filling an input as a simulated user entry  */
  skipSimulatedUserValueEntry?: boolean;
  /** Used by autofill tests to represent expected values, and by other tests as values to be entered ( @TODO separate these concerns ) */
  value: string;
};

type PageTest = {
  url: string;
  inputs: {
    // Login fields
    username?: FillProperties;
    password?: FillProperties;
    newPassword?: FillProperties;
    newPasswordRetype?: FillProperties;
    totp?: FillProperties;

    // Card fields
    cardholderName?: FillProperties;
    brand?: FillProperties;
    number?: FillProperties;
    expMonth?: FillProperties;
    expYear?: FillProperties;
    code?: FillProperties;

    // Identity fields
    title?: FillProperties;
    firstName?: FillProperties;
    middleName?: FillProperties;
    lastName?: FillProperties;
    address1?: FillProperties;
    address2?: FillProperties;
    address3?: FillProperties;
    city?: FillProperties;
    state?: FillProperties;
    postalCode?: FillProperties;
    country?: FillProperties;
    company?: FillProperties;
    email?: FillProperties;
    phone?: FillProperties;
    ssn?: FillProperties;
    passportNumber?: FillProperties;
    licenseNumber?: FillProperties;
  };
  onlyTest?: boolean;
  /**
   * Which autofill command the message ("blind") autofill should send for this page;
   * defaults to `AutofillCommand.Login`.
   */
  autofillCommand?: AutofillCommand;
  /** Tests that should not be run against the page pattern because they are known failures or are not applicable */
  skipTests?: TestNameKeys[];
  actions?: {
    submit?: (page: Page) => void;
  };
  /** Represents the expectation that the new item notification should not appear upon form submission */
  shouldNotTriggerNewNotification?: boolean;
  /** Represents the expectation that the update item notification should not appear upon form submission */
  shouldNotTriggerUpdateNotification?: boolean;
};

type TestNameKeys = (typeof TestNames)[keyof typeof TestNames];

type LocatorWaitForOptions = {
  state?: "visible" | "attached" | "detached" | "hidden";
  timeout?: number;
};

type PageGoToOptions = {
  waitUntil: "domcontentloaded" | "load" | "networkidle" | "commit";
  timeout?: number;
  referer?: string;
};

export {
  EmptyInlineMenuAction,
  FillProperties,
  LocatorWaitForOptions,
  PageGoToOptions,
  PageTest,
};
