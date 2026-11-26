// Toasts and the confirm dialog.

import { h } from "./dom.js";
import { icon } from "./icons.js";

const TOAST_MS = 3200;
const LEAVE_MS = 300;

export const showToast = ({ title, body = "", iconName = "check", tone = "ok" }) => {
  const root = document.getElementById("toasts");
  const el = h(
    "div",
    { class: ["toast", `tone-${tone}`] },
    h("span", { class: "toast-icon" }, icon(iconName)),
    h("div", { class: "toast-text" }, h("strong", { text: title }), body ? h("span", { text: body }) : null),
  );
  root.append(el);
  setTimeout(() => {
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), LEAVE_MS);
  }, TOAST_MS);
};

export const confirmDialog = ({ message, confirmText, cancelText }) =>
  new Promise((resolve) => {
    const dialog = document.getElementById("confirm-dialog");
    dialog.querySelector("[data-role=message]").textContent = message;
    dialog.querySelector("[data-action=confirm]").textContent = confirmText;
    dialog.querySelector("[data-action=cancel]").textContent = cancelText;
    dialog.returnValue = "";
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    dialog.showModal();
  });

export const wireDialog = () => {
  const dialog = document.getElementById("confirm-dialog");
  dialog.querySelector("[data-action=confirm]").addEventListener("click", () => dialog.close("confirm"));
  dialog.querySelector("[data-action=cancel]").addEventListener("click", () => dialog.close("cancel"));
};
