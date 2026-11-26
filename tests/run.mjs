// Node runner for the same cases the browser test pages run: `npm test`.

import { runSuites } from "./harness.js";
import { SUITES } from "./suites.js";

const { results, passed, failed } = await runSuites(SUITES);

results.forEach((r) => {
  const mark = r.pass ? "PASS" : "FAIL";
  console.log(`${mark}  [${r.suite}] ${r.title}${r.pass ? "" : `\n      ${r.message}`}`);
});
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
