export type Money = number | null;
export interface FormInfo {
  id: string;
  name: string;
  reviewer: string;
  count: number;
  version: number;
  files: string[];
  updated: string;
  deleted: boolean;
}
export interface Source {
  doc: number;
  page: number;
  end?: number;
}
export interface Item extends Source {
  label: string;
  code?: string;
  section: string;
  amount: Money;
}
export interface Cover extends Source {
  group: string;
  period: string;
  bank: string;
  branch: string;
  net: Money;
  items: Item[];
  actual: number;
  expected: number | null;
  total: Money;
  review: number;
}
export interface Person extends Source {
  name: string;
  nid: string;
  pay: string;
  period: string;
  bank: string;
  branch: string;
  group: string;
  net: Money;
  gross: Money;
  deduct: Money;
  cover: number | null;
  items: Item[];
  summary: Item[];
  sheet?: Source;
  sheetGross?: Money;
  sheetDeduct?: Money;
  bankConflict?: string;
  conflict?: boolean;
  ambiguous?: boolean;
  edited?: boolean;
  insurance?: boolean;
}
export interface RuleRow {
  label: string;
  code: string;
  kind: string;
  section: string;
  key: string;
  count: number;
  page: number;
  source: string;
}
export interface LedgerAccount {
  id: number; code: string; name: string; parentId: number | null;
}
export interface LedgerRule {
  id: number; name: string; code: string | null; section: string;
  accountId: number | null; aliases: string[];
}
export interface Ledger {
  accounts: LedgerAccount[]; rules: LedgerRule[]; links: Record<number,string>;
}
export interface Rules {
  ledger?: Ledger | null;
  version: number;
  nodes: string[];
  codes?: Record<string,string> | null;
  rejected?: string[] | null;
  map: Record<string, string>;
}
export interface ExcelRow {
  name?:string; nid?:string; code?:string; pay?:string;
  line: number;
  values: string[];
  person: number | null;
}
export interface Sheet {
  doc: number;
  sheet: string;
  sheetIndex: number;
  headers: string[];
  rows: ExcelRow[];
  preview: string[][];
  skipped: number;
}
export interface Analysis {
  people: Person[];
  covers: Cover[];
  sheets: Sheet[];
  warnings: (Source & { message: string })[];
  duplicates: number;
}
export interface Batch {
  id?: string;
  saved?: FormInfo;
  state: Rules;
  inventory: {
    files: number;
    pages: number;
    types: Record<string, number>;
    detail: number;
    rows: RuleRow[];
    analysis: Analysis;
  };
}
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ _ـ]/g, "")
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
const currency = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const amount = (n?: Money) =>
  n == null ? "—" : currency.format(n / 100);
export const matched = (c: Cover) =>
  c.net != null && c.net === c.total && c.expected === c.actual;
export const viewDate = (v: string) =>
  new Date(v).toLocaleDateString("ar-EG-u-nu-latn", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const pageSize = 30;
