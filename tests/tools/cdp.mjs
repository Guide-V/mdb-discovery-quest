// Drives headless Chrome or Edge over the DevTools Protocol with Node built-ins only.

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BROWSERS = Object.freeze({
  chrome: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  edge: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const waitForPort = async (dir, deadline = Date.now() + 15000) => {
  while (Date.now() < deadline) {
    try {
      const [port] = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split("\n");
      if (port) return Number(port);
    } catch {
      // not written yet
    }
    await sleep(100);
  }
  throw new Error("browser did not expose a DevTools port");
};

const connect = (url) =>
  new Promise((resolveConnect, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    const listeners = [];
    let nextId = 1;
    ws.addEventListener("message", ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.id && pending.has(msg.id)) {
        const { resolveCall, rejectCall } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rejectCall(new Error(msg.error.message)) : resolveCall(msg.result);
      } else if (msg.method) {
        listeners.forEach((fn) => fn(msg.method, msg.params));
      }
    });
    ws.addEventListener("error", reject);
    ws.addEventListener("open", () =>
      resolveConnect({
        send: (method, params = {}) =>
          new Promise((resolveCall, rejectCall) => {
            const id = nextId++;
            pending.set(id, { resolveCall, rejectCall });
            ws.send(JSON.stringify({ id, method, params }));
          }),
        on: (fn) => listeners.push(fn),
        close: () => ws.close(),
      }),
    );
  });

export const launch = async (browser = "chrome") => {
  const dir = await mkdtemp(join(tmpdir(), "sdq-cdp-"));
  const proc = spawn(
    BROWSERS[browser],
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${dir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-component-update",
      "--disable-background-networking",
      "--window-size=1366,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const port = await waitForPort(dir);
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const page = await connect(target.webSocketDebuggerUrl);

  const problems = [];
  const requests = [];
  const loads = [];
  page.on((method, params) => {
    if (method === "Runtime.exceptionThrown") problems.push(`exception: ${params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text}`);
    if (method === "Runtime.consoleAPICalled" && ["error", "warning", "assert"].includes(params.type)) {
      problems.push(`console.${params.type}: ${params.args.map((a) => a.value ?? a.description).join(" ")}`);
    }
    if (method === "Log.entryAdded" && ["error", "warning"].includes(params.entry.level)) problems.push(`log.${params.entry.level}: ${params.entry.text} ${params.entry.url ?? ""}`);
    if (method === "Network.requestWillBeSent") requests.push(params.request.url);
    if (method === "Page.loadEventFired") loads.splice(0).forEach((fn) => fn());
  });
  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map((m) => page.send(m)));

  const waitForLoad = () => new Promise((r) => loads.push(r));

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };

  return {
    page,
    problems,
    requests,
    evaluate,
    goto: async (url) => {
      const loaded = waitForLoad();
      await page.send("Page.navigate", { url });
      await loaded;
    },
    reload: async () => {
      const loaded = waitForLoad();
      await page.send("Page.reload", {});
      await loaded;
    },
    waitFor: async (expression, timeout = 5000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await evaluate(expression)) return true;
        await sleep(50);
      }
      throw new Error(`timed out waiting for: ${expression}`);
    },
    key: async (key, code = key, extra = {}) => {
      const text = key.length === 1 ? key : key === "Enter" ? "\r" : undefined;
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, text, windowsVirtualKeyCode: extra.keyCode, ...extra });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: extra.keyCode });
    },
    close: async () => {
      page.close();
      proc.kill();
      await sleep(200);
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    },
  };
};
