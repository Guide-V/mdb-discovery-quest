// Small pure helpers shared by every module.

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export const sum = (xs) => xs.reduce((acc, x) => acc + x, 0);

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Guards against float noise such as 10.000000000000002 rounding up to 11.
export const ceilSafe = (x) => Math.ceil(x - 1e-9);

export const deepFreeze = (obj) => {
  Object.values(obj).forEach((v) => {
    if (v && typeof v === "object" && !Object.isFrozen(v)) deepFreeze(v);
  });
  return Object.freeze(obj);
};

export const isPlainObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

// Immutable set at a path of object keys and array indexes.
export const setIn = (target, [head, ...rest], value) => {
  const base = target ?? (typeof head === "number" ? [] : {});
  const next = rest.length === 0 ? value : setIn(base[head], rest, value);
  if (Array.isArray(base)) {
    const copy = [...base];
    copy[head] = next;
    return copy;
  }
  return { ...base, [head]: next };
};

export const getIn = (target, path) =>
  path.reduce((acc, key) => (acc == null ? undefined : acc[key]), target);

export const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));
