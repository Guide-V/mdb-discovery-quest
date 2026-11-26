// Browser checks: `npm run e2e` (Chrome and Edge) or `node tests/e2e.mjs chrome`.
// Runs the test pages, then drives the app and checks for console errors and outside requests.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSERS, launch } from "./tools/cdp.mjs";
import { startStaticServer } from "./tools/static-server.mjs";
import { APP_CHECKS } from "./e2e.app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wanted = process.argv.slice(2);
const browsers = Object.keys(BROWSERS).filter((b) => (wanted.length === 0 || wanted.includes(b)) && existsSync(BROWSERS[b]));

const PAGE_CHECKS = [
  ["tests/sizing.test.html passes", "/tests/sizing.test.html"],
  ["tests/logic.test.html passes", "/tests/logic.test.html"],
].map(([name, path]) => ({
  name,
  run: async (b, origin) => {
    await b.goto(`${origin}${path}`);
    await b.waitFor("document.body.dataset.status !== undefined");
    const status = await b.evaluate("({ status: document.body.dataset.status, passed: document.body.dataset.passed, failed: document.body.dataset.failed })");
    if (status.status !== "pass") throw new Error(`${status.failed} failed, ${status.passed} passed`);
    return `${status.passed} passed`;
  },
}));

const server = await startStaticServer(root);
let failures = 0;

for (const browser of browsers) {
  console.log(`\n== ${browser} ==`);
  for (const check of [...PAGE_CHECKS, ...APP_CHECKS]) {
    const b = await launch(browser);
    try {
      const note = await check.run(b, server.origin);
      const outside = b.requests.filter((url) => !url.startsWith(server.origin) && !url.startsWith("data:") && !url.startsWith("blob:"));
      if (outside.length) throw new Error(`outside requests: ${outside.join(", ")}`);
      if (b.problems.length) throw new Error(`console problems:\n      ${b.problems.join("\n      ")}`);
      console.log(`PASS  ${check.name}${note ? ` (${note})` : ""}`);
    } catch (error) {
      failures += 1;
      console.log(`FAIL  ${check.name}\n      ${error.message}`);
    } finally {
      await b.close();
    }
  }
}

server.close();
console.log(failures === 0 ? "\nall browser checks passed" : `\n${failures} browser check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
