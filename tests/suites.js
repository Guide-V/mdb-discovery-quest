import sizing from "./cases/sizing.cases.js";
import content from "./cases/content.cases.js";
import session from "./cases/session.cases.js";
import scoring from "./cases/scoring.cases.js";
import explain from "./cases/explain.cases.js";
import exportCases from "./cases/export.cases.js";
import architecture from "./cases/architecture.cases.js";
import diagram from "./cases/diagram.cases.js";

export const SIZING_SUITES = [
  { name: "sizing", register: sizing },
  { name: "explain", register: explain },
];

export const LOGIC_SUITES = [
  { name: "content", register: content },
  { name: "session", register: session },
  { name: "scoring", register: scoring },
  { name: "export", register: exportCases },
  { name: "architecture", register: architecture },
  { name: "diagram", register: diagram },
];

export const SUITES = [...SIZING_SUITES, ...LOGIC_SUITES];
