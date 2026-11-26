import sizing from "./cases/sizing.cases.js";
import content from "./cases/content.cases.js";

export const SIZING_SUITES = [{ name: "sizing", register: sizing }];

export const LOGIC_SUITES = [{ name: "content", register: content }];

export const SUITES = [...SIZING_SUITES, ...LOGIC_SUITES];
