import { PageCipher } from "../../abstractions";
import { testSiteHost } from "../server";
import { testEmail, testUserName } from "../settings";
import { CipherType, UriMatchType } from "../vault-ciphers";

/*
  Ciphers for fill assist fixture pages that have no entry in the local `pageCiphers`

  Notes:
    - fixture pages already covered by `pageCiphers` (e.g. `/forms/login/simple`) reuse those items;
      their `StartsWith` URIs match the fixture `#fragment` URLs
*/
export const fillAssistPageCiphers: PageCipher[] = [
  {
    cipherType: CipherType.Login,
    url: `${testSiteHost}/forms/subscribe/newsletter-alongside-login`,
    uriMatchType: UriMatchType.StartsWith,
    fields: {
      username: { value: testEmail },
      password: { value: "fakeNewsletterAlongsideLoginPassword" },
    },
  },
  {
    cipherType: CipherType.Login,
    url: `${testSiteHost}/forms/login/hidden-type-input-login`,
    uriMatchType: UriMatchType.StartsWith,
    fields: {
      username: { value: testUserName },
      password: { value: "fakeHiddenTypeInputLoginPassword" },
    },
  },
  {
    cipherType: CipherType.Login,
    url: `${testSiteHost}/forms/login/gis-shadow-login`,
    uriMatchType: UriMatchType.StartsWith,
    fields: {
      username: { value: testUserName },
      password: { value: "fakeGisShadowLoginPassword" },
    },
  },
];
