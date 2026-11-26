// App-level browser checks, run by tests/e2e.mjs in each browser.

import { QUESTIONS, QUESTS } from "../js/questions.js";

const js = (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (i < values.length ? JSON.stringify(values[i]) : ""), "");

const click = (b, selector) => b.evaluate(js`(() => { const el = document.querySelector(${selector}); if (!el) throw new Error("missing " + ${selector}); el.click(); return true; })()`);
const type = (b, selector, value) =>
  b.evaluate(js`(() => { const el = document.querySelector(${selector}); if (!el) throw new Error("missing " + ${selector}); el.focus(); el.value = ${value}; el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
const text = (b, selector) => b.evaluate(js`document.querySelector(${selector})?.textContent ?? null`);
const stored = (b) => b.evaluate(`JSON.parse(localStorage.getItem("sdq.session.v1"))`);

const fresh = async (b, origin) => {
  await b.goto(`${origin}/index.html`);
  await b.evaluate(`localStorage.clear()`);
  await b.reload();
  await b.waitFor(`document.querySelector(".brand-name") !== null`);
};

const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};

export const APP_CHECKS = [
  {
    name: "app boots in Thai with no errors and removes the boot notice",
    run: async (b, origin) => {
      await fresh(b, origin);
      const state = await b.evaluate(`({ lang: document.documentElement.lang, theme: document.documentElement.dataset.theme, notice: !!document.getElementById("boot-notice"), h1: document.querySelector("main h1")?.textContent })`);
      expect(state.lang === "th", `lang ${state.lang}`);
      expect(state.theme === "dark", `theme ${state.theme}`);
      expect(!state.notice, "boot notice still present");
      expect(state.h1 === "Mission briefing", `h1 ${state.h1}`);
    },
  },
  {
    name: "briefing, quest answers, Enter for next, and refresh restores the exact screen",
    run: async (b, origin) => {
      await fresh(b, origin);
      await type(b, "#meta-customer", "ACME Bank");
      await type(b, "#meta-attendees", "Somchai, DBA\nNok, Architect");
      await click(b, "#start-mission");
      await b.waitFor(`document.querySelector(".quest-grid") !== null`);
      expect((await b.evaluate(`document.querySelectorAll(".quest-card").length`)) === 5, "five quest cards");
      await click(b, "#open-landscape");
      await b.waitFor(`document.getElementById("f-data_total-tb") !== null`);
      await type(b, "#f-data_total-tb", "80");
      await click(b, "#status-data_total-estimate");
      await b.evaluate(`document.querySelector("main h1").focus()`);
      await b.key("Enter", "Enter", { keyCode: 13 });
      await b.waitFor(`document.getElementById("f-hot_data-mode-0") !== null`);
      const before = await stored(b);
      expect(before.answers.data_total.status === "estimate", "estimate saved");
      expect(before.answers.data_total.value.tb === 80, "value saved");
      expect(before.screen.index === 1, `index ${before.screen.index}`);
      await b.reload();
      await b.waitFor(`document.querySelector(".question-screen") !== null`);
      const after = await b.evaluate(`({ title: document.querySelector(".q-title").textContent, customer: document.querySelector(".brand-customer")?.textContent })`);
      expect(after.title === QUESTIONS.find((q) => q.id === "hot_data").th, `restored title ${after.title}`);
      expect(after.customer === "ACME Bank", "customer restored");
      await click(b, "#q-back");
      await b.waitFor(`document.getElementById("f-data_total-tb") !== null`);
      expect((await b.evaluate(`document.getElementById("f-data_total-tb").value`)) === "80", "typed value restored");
      expect(await b.evaluate(`document.getElementById("status-data_total-estimate").checked`), "status restored");
    },
  },
  {
    name: "language toggle switches instantly and keeps answers",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      await click(b, "#open-workload");
      await b.waitFor(`document.getElementById("f-tps-ops-write-peak") !== null`);
      await type(b, "#f-tps-ops-write-peak", "12,000");
      await click(b, "#lang-toggle");
      const state = await b.evaluate(`({ lang: document.documentElement.lang, title: document.querySelector(".q-title").textContent, peak: document.getElementById("f-tps-ops-write-peak").value })`);
      expect(state.lang === "en", `lang ${state.lang}`);
      expect(state.title === QUESTIONS.find((q) => q.id === "tps").en, `title ${state.title}`);
      expect(state.peak === "12,000", `peak ${state.peak}`);
      expect((await stored(b)).answers.tps.value.ops.write.peak === 12000, "stored peak");
    },
  },
  {
    name: "all 20 questions render in Thai and English",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      let seen = 0;
      for (const lang of ["th", "en"]) {
        if (lang === "en") await click(b, "#lang-toggle");
        for (const quest of QUESTS) {
          await click(b, "#nav-map");
          await click(b, `#open-${quest.id}`);
          const questions = QUESTIONS.filter((q) => q.quest === quest.id);
          for (const [i, q] of questions.entries()) {
            await b.waitFor(js`document.querySelector(".q-title")?.textContent === ${q[lang]}`);
            const fields = await b.evaluate(`document.querySelectorAll(".fields .field").length`);
            expect(fields > 0, `${q.id} has no fields`);
            seen += 1;
            if (i < questions.length - 1) await click(b, "#q-next");
          }
        }
      }
      expect(seen === 40, `saw ${seen}`);
      return `${seen / 2} questions × 2 languages`;
    },
  },
  {
    name: "follow-up asks for an owner; tables add rows; reset clears after confirm",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      await click(b, "#open-growth");
      await click(b, "#q-next");
      await click(b, "#q-next");
      await b.waitFor(`document.getElementById("f-current_servers-servers-add") !== null`);
      await click(b, "#f-current_servers-servers-add");
      await b.waitFor(`document.querySelectorAll(".data-table.is-rows tbody tr").length === 3`);
      await click(b, "#status-current_servers-followup");
      await b.waitFor(`document.activeElement?.id === "owner-current_servers"`);
      await type(b, "#owner-current_servers", "Nok");
      const s = await stored(b);
      expect(s.answers.current_servers.owner === "Nok", "owner saved");
      expect(s.answers.current_servers.value.servers.length === 3, "row added");
      await click(b, "#reset-session");
      await b.waitFor(`document.getElementById("confirm-dialog").open`);
      await click(b, "#confirm-dialog [data-action=confirm]");
      await b.waitFor(`document.querySelector("main h1")?.textContent === "Mission briefing"`);
      expect(Object.keys((await stored(b)).answers).length === 0, "answers cleared");
    },
  },
];
