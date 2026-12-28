import { norm, RuleRow, Rules } from "./model";

const canonical = (s: string) => norm(s.normalize("NFKC")
  .replace(/[\u064b-\u065f\u0670]/g, "")
  .replace(/ة/g, "ه")
  .replace(/[·()\s_-]+/g, " ")
  .replace(/(^| )ال(?=\S{3})/g, "$1"));

// Aliases with a different financial meaning can support review but never suggest the ordinary item.
const nature = (name: string) => {
  const label = canonical(name);
  return [label.includes("رجعي"), label.includes("مستبعد"), label.includes("فروق")].join("/");
};
export function referenceMatch(r: RuleRow, rules: Rules) {
  const ledger = rules.ledger;
  if (!ledger || rules.rejected?.includes(r.key)) return null;
  const label = canonical(r.label);
  const matches = ledger.rules.filter(m => m.section === r.section &&
    [m.name,...m.aliases].some(name => canonical(name) === label) &&
    (!r.code || (m.code ?? ledger.accounts.find(a => a.id === m.accountId)?.code) === r.code));
  if (matches.length !== 1) return null;
  const rule = matches[0];
  const account = ledger.accounts.find(a => a.id === rule.accountId);
  if (!account) return null;
  return { rule, account, sameNature: nature(rule.name) === nature(r.label) };
}

// Suggestions never change the persisted source key or authorize a new mapping.
export function predictor(rules: Rules) {
  const leaves = rules.nodes.filter(p => p.includes(" / ") &&
    !rules.nodes.some(n => n.startsWith(p + " / ")));
  const aliases = Object.entries(rules.map).flatMap(([key, path]) => {
    try {
      const [, section, code, label] = JSON.parse(key);
      return [{ section, code, label: canonical(label), path }];
    } catch { return []; }
  });
  const rejected = new Set(rules.rejected);
  return (r: RuleRow) => {
    if (rules.map[r.key] || rejected.has(r.key)) return "";
    const label = canonical(r.label);
    if (!label) return "";
    const ref = referenceMatch(r,rules);
    const bound = ref?.sameNature && rules.ledger?.links[ref.rule.id];
    if (bound && leaves.includes(bound) && bound.startsWith(r.section+" / ")) return bound;
    const known = aliases.filter(a => a.section === r.section && a.label === label);
    const matches = leaves.filter(path => {
      if (!path.startsWith(r.section + " / ")) return false;
      const learned = known.filter(a => a.path === path);
      if (learned.length) return learned.some(a => !a.code || !r.code || norm(a.code) === norm(r.code));
      const code = rules.codes?.[path];
      if (code && r.code && norm(code) !== norm(r.code)) return false;
      const parts = path.split(" / ").slice(1);
      const leaf = parts.at(-1)!;
      const names = [parts.join(" "), leaf];
      if (parts.length > 1) {
        if (leaf === "عادي") names.push(parts.slice(0,-1).join(" "));
        if (parts.at(-2) === "الاشتراكات") names.push("اشتراك " + leaf);
        if (leaf === "سيجنال") names.push("سيجنال تكنيكال");
      }
      return names.some(n => canonical(n) === label);
    });
    if (ref?.sameNature && !matches.length && canonical(ref.rule.name) !== label) {
      const alternatives = leaves.filter(path => path.startsWith(r.section + " / ") &&
        canonical(path.split(" / ").at(-1)!) === canonical(ref.rule.name) &&
        (!rules.codes?.[path] || rules.codes[path] === ref.account.code));
      if (alternatives.length === 1) return alternatives[0];
    }
    return matches.length === 1 ? matches[0] : "";
  };
}

export const financialSections = ["الاستحقاقات", "الاستقطاعات"];

// A shared code can suggest a folder, never an individual account.
export function suggestParent(row: RuleRow, rules: Rules, parents: string[], rows: RuleRow[]) {
  const folders = parents.filter(p => p.startsWith(row.section + " / ") &&
    rules.nodes.some(n => n.startsWith(p + " / ")));
  const label = canonical(row.label);
  const named = folders.filter(p => {
    const name = canonical(p.split(" / ").at(-1)!);
    if (name === canonical("الاشتراكات")) return label.startsWith("اشتراك");
    if (name === canonical("المستبعدات")) return label.includes("مستبعد");
    return name.length >= 4 && label.includes(name);
  });
  if (named.length === 1) return { path: named[0], reason: "اسم البند يشير إلى هذا الفرع" };
  if (!row.code || named.length) return null;
  const predict = predictor(rules);
  const peers = new Set(Object.entries(rules.codes ?? {})
    .filter(([,code]) => code === row.code).map(([path]) => path));
  for (const other of rows) {
    if (other.code !== row.code || other.section !== row.section || other.key === row.key) continue;
    const path = rules.map[other.key] || predict(other);
    if (path) peers.add(path);
  }
  const siblings = [...peers].filter(p => p.startsWith(row.section + " / "));
  const common = folders.filter(p => siblings.every(n => n.startsWith(p + " / ")));
  return siblings.length >= 2 && common.length === 1
    ? { path: common[0], reason: "أكثر من بند بنفس الكود في هذا الفرع" }
    : null;
}
