// Renders harness results into a test page and sets body[data-status] for automation.

import { runSuites } from "./harness.js";

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const renderSuites = async (suites, root = document.getElementById("results")) => {
  const { results, passed, failed } = await runSuites(suites);

  const summary = el("p", `summary ${failed === 0 ? "pass" : "fail"}`, `${passed} passed, ${failed} failed`);
  summary.setAttribute("role", "status");
  root.append(summary);

  const list = el("ol", "results");
  results.forEach((r) => {
    const item = el("li", r.pass ? "pass" : "fail");
    item.append(el("span", "mark", r.pass ? "PASS" : "FAIL"), el("span", "suite", `[${r.suite}]`), el("span", "title", r.title));
    if (!r.pass) item.append(el("pre", "message", r.message));
    list.append(item);
  });
  root.append(list);

  document.body.dataset.status = failed === 0 ? "pass" : "fail";
  document.body.dataset.passed = String(passed);
  document.body.dataset.failed = String(failed);
  return { passed, failed };
};
