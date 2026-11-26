// Import control shared by the briefing and the export screen.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { t } from "../i18n.js";

export const importControl = (lang, actions, labelKey = "export.import") => {
  const id = `import-${labelKey.replace(/\W/g, "-")}`;
  const input = h("input", {
    id,
    type: "file",
    accept: "application/json,.json",
    class: "sr-only",
    tabindex: -1,
    onChange: async (e) => {
      const [file] = e.target.files;
      e.target.value = "";
      if (file) await actions.importFile(file);
    },
  });
  return h(
    "span",
    { class: "import-control" },
    input,
    h("button", { type: "button", class: "button ghost", id: `${id}-button`, onClick: () => input.click() }, icon("upload", "icon icon-sm"), h("span", { text: t(lang, labelKey) })),
  );
};
