import { createHash } from "crypto";
import {
  FillAssistFormsMap,
  FillAssistManifest,
  FillAssistPageTest,
} from "../../abstractions";

/** Feature flag gating the M3.5 rule qualification and heuristic fallback */
export const fillAssistRuleFallbackFlag = "fill-assist-rule-fallback";

/** Port for the local rules feed; must match `globalSettings__baseServiceUri__fillAssistRules` in `.env` */
export const fillAssistRulesPort = Number(
  process.env.FILL_ASSIST_RULES_PORT || 8000,
);

/** Forms Map schema version of the map-the-web release the fixtures were authored against */
export const fillAssistFormsSchemaVersion = "1.1.0";

export const fillAssistFormsFilename = "forms.v1.json";

/**
 * Builds the Forms Map served to the extension. Each case's URL contributes one
 * `hosts[host].pathnames[pathname].fragments[hash]` entry holding its rule.
 */
export function buildFillAssistFormsMap(
  pageTests: FillAssistPageTest[],
): FillAssistFormsMap {
  const formsMap: FillAssistFormsMap = {
    schemaVersion: fillAssistFormsSchemaVersion,
    hosts: {},
  };

  for (const { caseId, url, rule } of pageTests) {
    const { host, pathname, hash } = new URL(url);
    if (!hash) {
      throw new Error(
        `Fill assist case ${caseId} needs a URL fragment to key its rule (${url}).`,
      );
    }

    // The Forms Map forbids trailing slashes on pathname keys; the extension strips them before matching
    const pathnameKey = pathname.replace(/\/+$/, "") || "/";
    const hostEntry = (formsMap.hosts[host] ??= { pathnames: {} });
    const pathnameEntry = (hostEntry.pathnames[pathnameKey] ??= {
      fragments: {},
    });

    if (hash in pathnameEntry.fragments) {
      throw new Error(
        `Fill assist case ${caseId} reuses the rule key ${host}${pathnameKey}${hash}.`,
      );
    }

    pathnameEntry.fragments[hash] = rule === null ? null : { forms: rule };
  }

  return formsMap;
}

/**
 * Builds the release manifest the extension reads first. The `cid` is the
 * SHA-256 of the served Forms Map, so any fixture change forces a re-download.
 */
export function buildFillAssistManifest(
  formsMapContent: string,
): FillAssistManifest {
  const cid = `sha256:${createHash("sha256").update(formsMapContent).digest("hex")}`;

  return {
    buildId: "bit-fill-assist-fixtures",
    timestamp: new Date().toISOString(),
    gitSha: "local",
    maps: {
      forms: {
        v1: {
          filename: fillAssistFormsFilename,
          cid,
          schema: "forms.v1.schema.json",
        },
      },
    },
  };
}
