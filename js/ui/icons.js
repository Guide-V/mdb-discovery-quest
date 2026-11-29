// Inline 24×24 stroke icons. Original shapes, no external assets.

import { s } from "./dom.js";

const PATHS = Object.freeze({
  database: ["M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z", "M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6", "M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"],
  pulse: ["M3 12h4l2-6 4 12 2-6h6"],
  growth: ["M4 19h16", "M5 15l4-4 3 3 7-7", "M15 7h4v4"],
  shield: ["M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3Z", "M9 12l2 2 4-4"],
  route: ["M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z", "M18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z", "M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"],
  flame: ["M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.2-4 2.5-5 0 2 .8 3.2 2 3.5C11 9 10.5 6 12 3Z"],
  peak: ["M3 19l6-10 4 6 3-4 5 8Z"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 7v5l3 2"],
  doc: ["M7 3h7l5 5v13H7Z", "M14 3v5h5", "M10 13h6", "M10 17h6"],
  flag: ["M5 21V4", "M5 4h11l-2 4 2 4H5"],
  lock: ["M7 11V8a5 5 0 0 1 10 0v3", "M5 11h14v10H5Z"],
  check: ["M5 12l5 5 9-10"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"],
  play: ["M8 5l11 7-11 7Z"],
  pause: ["M8 5v14", "M16 5v14"],
  reset: ["M4 4v6h6", "M4.6 15a8 8 0 1 0 1.9-8.3L4 10"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  upload: ["M12 20V9", "M7 14l5-5 5 5", "M5 4h14"],
  print: ["M7 9V3h10v6", "M7 17H4v-7h16v7h-3", "M7 14h10v7H7Z"],
  plus: ["M12 5v14", "M5 12h14"],
  x: ["M6 6l12 12", "M18 6L6 18"],
  arrowLeft: ["M19 12H5", "M11 6l-6 6 6 6"],
  arrowRight: ["M5 12h14", "M13 6l6 6-6 6"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"],
  map: ["M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z", "M9 4v14", "M15 6v14"],
  sliders: ["M4 6h9", "M17 6h3", "M4 12h3", "M11 12h9", "M4 18h11", "M19 18h1", "M15 4v4", "M9 10v4", "M17 16v4"],
  compass: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M15.5 8.5l-2 5-5 2 2-5 5-2Z"],
  topology: ["M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z", "M5 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z", "M19 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z", "M12 7v4", "M12 11H5v6", "M12 11h7v6"],
  globe: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M3 12h18", "M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"],
});

export const icon = (name, className = "icon") =>
  s(
    "svg",
    { class: className, viewBox: "0 0 24 24", width: 24, height: 24, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" },
    (PATHS[name] ?? PATHS.compass).map((d) => s("path", { d })),
  );
