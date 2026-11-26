import { computeSizing } from "../js/sizing.js";
import { formatNumber } from "../js/format.js";
import { REFERENCE_ASSUMPTIONS, REFERENCE_INPUTS } from "./cases/sizing.cases.js";
import { renderSuites } from "./render.js";
import { SIZING_SUITES } from "./suites.js";

const { day1, binding } = computeSizing(REFERENCE_INPUTS, REFERENCE_ASSUMPTIONS);

const rows = [
  ["Documents", formatNumber(day1.docs, "en", 0), "about 1 billion"],
  ["Indexes", `${formatNumber(day1.indexTB, "en", 3)} TB`, "0.84 TB"],
  ["Oplog", `${formatNumber(day1.oplogTB, "en", 3)} TB`, "about 1.9 TB"],
  ["Used disk", `${formatNumber(day1.usedDiskTB, "en", 2)} TB`, "about 27.7 TB"],
  ["Provisioned disk", `${formatNumber(day1.provisionedDiskTB, "en", 2)} TB`, "about 39.6 TB"],
  ["Shards by disk", String(day1.shardsByDisk), "10"],
  ["Shards by RAM", `${day1.shardsByRam} (${formatNumber(day1.workingSetTB * 1000, "en", 0)} GB ÷ ${day1.cachePerNodeGB} GB)`, "15 (1,840 GB ÷ 127.5 GB)"],
  ["Binding", binding, "memory"],
];

const table = document.getElementById("reference");
const header = document.createElement("tr");
["Metric", "Computed", "Expected"].forEach((label) => {
  const th = document.createElement("th");
  th.textContent = label;
  header.append(th);
});
table.append(header);
rows.forEach((cells) => {
  const tr = document.createElement("tr");
  cells.forEach((text) => {
    const td = document.createElement("td");
    td.textContent = text;
    tr.append(td);
  });
  table.append(tr);
});

renderSuites(SIZING_SUITES);
