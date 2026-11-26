// Tiny assertion harness. Runs the same case files in Node and in the browser.

export class AssertionError extends Error {}

const fail = (message) => {
  throw new AssertionError(message);
};

const show = (v) => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

export const assert = Object.freeze({
  ok: (value, message = "expected a truthy value") => value || fail(message),
  equal: (actual, expected, label = "") =>
    Object.is(actual, expected) || fail(`${label} expected ${show(expected)}, got ${show(actual)}`),
  approx: (actual, expected, tolerance, label = "") =>
    (typeof actual === "number" && Math.abs(actual - expected) <= tolerance) ||
    fail(`${label} expected ${expected} ± ${tolerance}, got ${show(actual)}`),
  deepEqual: (actual, expected, label = "") =>
    show(actual) === show(expected) || fail(`${label} expected ${show(expected)}, got ${show(actual)}`),
  throws: (fn, label = "") => {
    try {
      fn();
    } catch {
      return true;
    }
    return fail(`${label} expected a throw`);
  },
});

const runCase = async ({ title, fn }) => {
  try {
    await fn(assert);
    return { title, pass: true };
  } catch (error) {
    return { title, pass: false, message: error?.message ?? String(error) };
  }
};

// suites: [{ name, register: (test) => void }]
export const runSuites = async (suites) => {
  const results = [];
  for (const suite of suites) {
    const cases = [];
    suite.register((title, fn) => cases.push({ title, fn }));
    for (const c of cases) {
      results.push({ suite: suite.name, ...(await runCase(c)) });
    }
  }
  return {
    results,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).length,
  };
};
