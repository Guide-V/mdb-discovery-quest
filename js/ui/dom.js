// DOM helpers. All user text goes through textContent, never innerHTML.

const SVG_NS = "http://www.w3.org/2000/svg";

const classNames = (v) => (Array.isArray(v) ? v.filter(Boolean).join(" ") : v);

const applyProps = (el, props) =>
  Object.entries(props).forEach(([key, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (key === "class") el.setAttribute("class", classNames(v));
    else if (key === "text") el.textContent = String(v);
    else if (key === "style") Object.entries(v).forEach(([prop, val]) => el.style.setProperty(prop, val));
    else if (key === "dataset") Object.assign(el.dataset, v);
    else if (key.startsWith("on") && typeof v === "function") el.addEventListener(key.slice(2).toLowerCase(), v);
    else el.setAttribute(key, v === true ? "" : String(v));
  });

const appendChildren = (el, children) =>
  children.flat(Infinity).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });

export const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  applyProps(el, props);
  appendChildren(el, children);
  return el;
};

export const s = (tag, props = {}, ...children) => {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, props);
  appendChildren(el, children);
  return el;
};

export const replaceChildren = (el, ...children) => {
  el.replaceChildren();
  appendChildren(el, children);
  return el;
};

export const download = (filename, text, mime) => {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h("a", { href: url, download: filename, class: "sr-only" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const readFile = (file) => file.text();

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const isTypingTarget = (el) =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLInputElement && !["radio", "checkbox", "button", "range"].includes(el.type)) ||
  el?.isContentEditable === true;

// Keeps focus and caret on the element with the same id across a re-render.
export const captureFocus = () => {
  const el = document.activeElement;
  if (!el?.id) return null;
  const caret = typeof el.selectionStart === "number" ? [el.selectionStart, el.selectionEnd] : null;
  return { id: el.id, caret };
};

export const restoreFocus = (snapshot) => {
  if (!snapshot) return false;
  const el = document.getElementById(snapshot.id);
  if (!el) return false;
  el.focus({ preventScroll: true });
  if (snapshot.caret && typeof el.setSelectionRange === "function") {
    try {
      el.setSelectionRange(...snapshot.caret);
    } catch {
      // some input types do not support selection
    }
  }
  return true;
};
