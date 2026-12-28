import { norm, type Analysis, type Money, type ExcelRow } from "./model";

export interface Entry {
  name: string;
  code: string;
  nid: string;
  ref: string;
  value: Money;
  conflict?: boolean;
}
export interface Dataset {
  title: string;
  fields: string[];
  selected: number;
  read: (index: number) => Entry[];
}
export interface SourceFile {
  name: string;
  sets: Dataset[];
  sheet: number;
  warning: string;
}
export const labels = {
  added: "جديد",
  removed: "غير موجود",
  up: "زيادة",
  down: "نقص",
  review: "للمراجعة",
  same: "بدون تغيير",
};
export type Status = keyof typeof labels;
export interface Difference {
  before: Entry[];
  after: Entry[];
  delta: Money;
  status: Status;
  reason: string;
}
const digits = (v: string) =>
  v
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776));
export function parseValue(value: string): Money {
  let v = digits(value.trim())
    .replace(/٫/g, ".")
    .replace(/٬/g, ",")
    .replace(/^\((.+)\)$/, "-$1");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2}0*)?$/.test(v)) return null;
  const [integer, decimal = ""] = v
    .replaceAll(",", "")
    .replace(/^[+-]/, "")
    .split(".");
  const n = Number(integer + decimal.padEnd(2, "0").slice(0, 2));
  return Number.isSafeInteger(n) ? (v.startsWith("-") ? -n : n) : null;
}

function defaultField(fields: string[]) {
  const titles = fields.map((f) => norm(f.split("·").at(-1)!));
  for (const aliases of [
    [
      "الصافي",
      "صافي الصرف",
      "صافي المرتب",
      "صافي المستحق",
      "صافي الراتب",
      "صافي",
      "net",
      "net pay",
    ],
    ["المبلغ", "مبلغ", "القيمة", "المبلغ المستحق", "amount"],
  ]) {
    const found = titles.flatMap((t, i) =>
      aliases.some((a) => norm(a) === t) ? [i] : [],
    );
    if (found.length) return found.length === 1 ? found[0] : -1;
  }
  return -1;
}

export function prepare(name: string, a: Analysis): SourceFile {
  const sets: Dataset[] = [];
  const warnings: string[] = [];
  if (a.people.length) {
    const totals = ["الصافي", "إجمالي المستحق", "إجمالي الاستقطاعات"];
    const items = new Map<string, string>();
    const people = a.people.map((p) => {
      const amounts = new Map<string, Money>();
      for (const x of p.items.length ? p.items : (p.summary ?? [])) {
        const key = JSON.stringify([x.section, x.label, x.code || ""]);
        items.set(
          key,
          [x.section, x.label, x.code].filter(Boolean).join(" · "),
        );
        amounts.set(key, amounts.has(key) ? null : x.amount);
      }
      return { p, amounts };
    });
    const keys = [...items.keys()];
    sets.push({
      title: "بيانات PDF",
      fields: [...totals, ...items.values()],
      selected: 0,
      read: (i) =>
        people.map(({ p, amounts }) => ({
          name: p.name,
          code: p.pay || "",
          nid: p.nid || "",
          ref: "ص " + p.page,
          value:
            i < 3
              ? ([p.net, p.gross, p.deduct][i] ?? null)
              : (amounts.get(keys[i - 3]) ?? null),
          conflict: p.conflict,
        })),
    });
    if (a.warnings?.length)
      warnings.push("تنبيهات قراءة PDF · " + a.warnings.length);
  }
  for (const s of a.sheets ?? []) {
    if (!s.rows.length) {
      warnings.push("ورقة بدون صفوف مقروءة · " + s.sheet);
      continue;
    }
    if (s.skipped) warnings.push(s.sheet + " · صفوف مستبعدة " + s.skipped);
    const fields = s.headers.map((h, i) =>
      s.headers.indexOf(h) === i ? h : h + " (" + (i + 1) + ")",
    );
    sets.push({
      title: s.sheet,
      fields,
      selected: defaultField(s.headers),
      read: (i) =>
        s.rows.map((r: ExcelRow) => ({
          name: r.name ?? "",
          code: r.code || r.pay || "",
          nid: r.nid || "",
          ref: "صف " + r.line,
          value: parseValue(r.values[i] ?? ""),
        })),
    });
  }
  if (!sets.length)
    throw Error(
      "تعذرت قراءة صفوف الموظفين. تأكد من وجود عمود اسم الموظف وبيانات الصرف.",
    );
  return { name, sets, sheet: 0, warning: warnings.join("، ") };
}

// A component groups every row connected by a shared ID or code. Never select
// the first candidate if a person has multiple rows or conflicting identifiers.
export function compare(before: Entry[], after: Entry[]): Difference[] {
  const all = [...before, ...after];
  const parent = all.map((_, i) => i);
  function root(i: number) {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  const byKey = new Map<string, number>();
  const ids = all.map((r, i) => {
    const nid = digits(r.nid.trim()),
      code = digits(r.code.trim()).replace(/^30200105-|-30200105$/g, "");
    const valid = /^\d{14}$/.test(nid) && !/^0+$/.test(nid);
    const usable = !!code && !/^(?:0+|[-—]+)$/.test(code);
    for (const key of [valid ? "n" + nid : "", usable ? "c" + code : ""]) {
      if (!key) continue;
      const prev = byKey.get(key);
      if (prev !== undefined) parent[root(i)] = root(prev);
      else byKey.set(key, i);
    }
    return {
      nid: valid ? nid : "",
      code: usable ? code : "",
      bad: !!nid && !valid,
    };
  });
  // A matching name cannot establish identity. When identifiers don't overlap,
  // prefer a review flag to reporting a false addition and removal.
  const names = [
    new Set(before.map((r) => norm(r.name))),
    new Set(after.map((r) => norm(r.name))),
  ];
  const available = [ids.slice(0, before.length), ids.slice(before.length)].map(
    (list) => ({
      nid: list.some((r) => r.nid),
      code: list.some((r) => r.code),
    }),
  );
  const groups = new Map<number, number[]>();
  all.forEach((_, i) => {
    const k = root(i);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(i);
  });
  const results: Difference[] = [];
  for (const rows of groups.values()) {
    const left = rows.filter((i) => i < before.length),
      right = rows.filter((i) => i >= before.length);
    const x = left[0],
      y = right[0],
      first = ids[rows[0]];
    let status: Status = "review",
      reason = "",
      delta: Money = null;
    if (left.length > 1 || right.length > 1)
      reason = "تكرار المعرّف أو تعدد الصرفيات";
    else if (rows.some((i) => all[i].conflict)) reason = "تعارض في مصدر الصرف";
    else if (rows.some((i) => ids[i].bad)) reason = "رقم قومي غير صالح";
    else if (!first.nid && !first.code)
      reason = "لا يوجد رقم قومي أو كود موثوق";
    else if (
      rows.length === 1 &&
      names[left.length].has(norm(all[rows[0]].name))
    )
      reason = "اسم مماثل دون معرّف مشترك";
    else if (
      rows.length === 1 &&
      !(
        (first.nid && available[left.length].nid) ||
        (first.code && available[left.length].code)
      )
    )
      reason = "لا يوجد نوع معرّف مشترك بين الملفين";
    else if (!left.length) status = "added";
    else if (!right.length) status = "removed";
    else if (ids[x].nid && ids[y].nid && ids[x].nid !== ids[y].nid)
      reason = "نفس الكود برقمين قوميين مختلفين";
    else if (ids[x].code && ids[y].code && ids[x].code !== ids[y].code)
      reason = "اختلاف كود الموظف";
    else if (
      !all[x].name ||
      !all[y].name ||
      norm(all[x].name) !== norm(all[y].name)
    )
      reason = "اختلاف الاسم أو غيابه";
    else if (all[x].value == null || all[y].value == null)
      reason = "مبلغ مفقود أو غير واضح";
    else {
      delta = all[y].value! - all[x].value!;
      if (!Number.isSafeInteger(delta)) {
        reason = "فرق خارج نطاق الدقة";
        delta = null;
      } else status = delta > 0 ? "up" : delta < 0 ? "down" : "same";
    }
    results.push({
      before: left.map((i) => all[i]),
      after: right.map((i) => all[i]),
      status,
      reason,
      delta,
    });
  }
  return results;
}
