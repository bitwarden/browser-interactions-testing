import http from "http";
import {
  buildFillAssistFormsMap,
  buildFillAssistManifest,
  fillAssistFormsFilename,
  fillAssistRulesPort,
  fillAssistTestPages,
} from "../constants/fill-assist";

/*
  Serves the fill assist broken-rule fixtures as a local rules feed (PM-44988).

  The extension reads `<rules base URL>/manifest.json`, then the Forms Map named at
  `maps.forms.v1.filename`. Point the server at this feed with
  `globalSettings__baseServiceUri__fillAssistRules="http://localhost:8000/"` in `.env`.

  Usage:
    npm run start:fill-assist-rules           # serve the feed
    npm run start:fill-assist-rules -- --print  # print the Forms Map and exit
*/

const formsMapContent = JSON.stringify(
  buildFillAssistFormsMap(fillAssistTestPages),
  null,
  2,
);

if (process.argv.includes("--print")) {
  console.log(formsMapContent);
  process.exit(0);
}

const manifestContent = JSON.stringify(
  buildFillAssistManifest(formsMapContent),
  null,
  2,
);

const routes: Record<string, string> = {
  "/manifest.json": manifestContent,
  [`/${fillAssistFormsFilename}`]: formsMapContent,
};

const server = http.createServer((request, response) => {
  // The extension appends a cache-busting query to the manifest request
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const body = request.method === "GET" ? routes[pathname] : undefined;

  console.log(`\t${request.method} ${request.url} ${body ? 200 : 404}`);

  if (!body) {
    response.writeHead(404, { "Access-Control-Allow-Origin": "*" });
    response.end();
    return;
  }

  response.writeHead(200, {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
  });
  response.end(body);
});

server.listen(fillAssistRulesPort, () => {
  console.log(
    "\x1b[1m\x1b[36m%s\x1b[0m", // cyan foreground
    `\tServing ${fillAssistTestPages.length} fill assist fixture rules at http://localhost:${fillAssistRulesPort}/manifest.json`,
  );
});
