import { Injectable, signal, computed } from "@angular/core";
import { Batch, FormInfo, RuleRow, Rules } from "./model";
export type UploadRole = "combined" | "statement" | "detail" | "cover";
type View =
  | "colleges"
  | "departments"
  | "employees"
  | "compare"
  | "archive"
  | "trash"
  | "upload"
  | "results"
  | "accounts";
@Injectable({ providedIn: "root" })
export class Workspace {
  employeeSeed: { name: string; code: string; nid: string | null } | null =
    null;
  view = signal<View>("archive");
  archiveUnavailable = signal(false);
  saved = signal<FormInfo[]>([]);
  batch = signal<Batch | null>(null);
  reviewUpload = signal<string | null>(null);
  examples = signal<Batch | null>(null);
  rules = signal<Rules>({ map: {}, nodes: [], version: 0 });
  attachments = signal<{ file: File; role: UploadRole }[]>([]);
  files = computed(() => this.attachments().map((entry) => entry.file));
  canAnalyze = computed(() =>
    this.attachments().some((entry) => entry.role !== "cover"),
  );
  name = "";
  reviewer = "";
  urls: string[] = [];
  names: string[] = [];
  mappings = new Map<string, string>();
  busy = signal("");
  error = signal("");
  message = signal("");
  form = computed(() => this.batch()?.saved);
  result = computed(() => this.batch()?.inventory.analysis);
  private timer = 0;
  private analyzedFiles: File[] = [];
  sameFiles() {
    return this.files() === this.analyzedFiles;
  }
  notify(text: string) {
    this.message.set(text);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.message.set(""), 4500);
  }
  async request<T>(path: string, options?: RequestInit): Promise<T> {
    const res = await fetch(path, options);
    if (!res.ok)
      throw Error(
        res.status === 409
          ? "تغيّرت البيانات. أعد فتح السجل أو حدّث الصفحة قبل التعديل."
          : res.status === 422 || res.status === 503
            ? await res.text()
            : res.status === 410
              ? "انتهت جلسة الربط. أعد فتح الاستمارة."
              : res.status === 404
                ? "الاستمارة غير متاحة."
                : "تعذرت العملية. راجع البيانات وحالة الخادم.",
      );
    return res.headers.get("content-type")?.includes("json")
      ? res.json()
      : (undefined as T);
  }
  async run(label: string, fn: () => Promise<void>) {
    if (this.busy()) return false;
    this.error.set("");
    this.message.set("");
    this.busy.set(label);
    try {
      await fn();
      return true;
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : "تعذرت العملية");
      return false;
    } finally {
      this.busy.set("");
    }
  }
  async refresh() {
    try {
      this.saved.set(await this.request<FormInfo[]>("/forms"));
      this.archiveUnavailable.set(false);
    } catch (e) {
      this.archiveUnavailable.set(true);
      throw e;
    }
  }
  init() {
    return this.run("تحميل السجل", async () => {
      await this.refresh();
      const d = await this.request<Batch>("/api");
      this.examples.set(d);
      this.rules.set(d.state);
    });
  }
  go(view: View) {
    this.error.set("");
    if (view !== "employees") this.employeeSeed = null;
    this.view.set(view);
    window.scrollTo(0, 0);
  }
  reset() {
    this.name = "";
    this.reviewer = "";
    this.attachments.set([]);
    this.error.set("");
    this.mappings.clear();
  }
  add(list: FileList | null, role: UploadRole) {
    if (!list?.length) return;
    const entries = this.attachments().slice();
    for (const file of Array.from(list)) {
      const valid = role === "cover" ? /\.pdf$/i : /\.(pdf|xlsx)$/i;
      if (!valid.test(file.name) || file.size < 5) {
        this.error.set(
          role === "cover"
            ? "اختر ملف PDF صالحًا للكافر."
            : "اختر ملف PDF أو XLSX صالحًا.",
        );
        return;
      }
      const duplicate = entries.find(
        ({ file: f }) =>
          f.name === file.name &&
          f.size === file.size &&
          f.lastModified === file.lastModified,
      );
      if (duplicate) {
        if (duplicate.role !== role) {
          this.error.set(
            "الملف مضاف في خانة أخرى. أزله منها أولًا لتغيير نوعه.",
          );
          return;
        }
        continue;
      }
      entries.push({ file, role });
    }
    if (
      entries.length > 20 ||
      entries.reduce((n, e) => n + e.file.size, 0) > 26214400
    ) {
      this.error.set("الحد الأقصى 20 ملفًا بإجمالي 25 ميجابايت.");
      return;
    }
    if (entries.length !== this.attachments().length)
      this.attachments.set(entries);
    this.error.set("");
  }
  remove(file: File) {
    this.attachments.update((entries) =>
      entries.filter((e) => e.file !== file),
    );
    this.error.set("");
    this.mappings.clear();
  }
  private clearUrls() {
    for (const url of this.urls)
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    this.urls = [];
  }
  private display(d: Batch, files: File[] = []) {
    this.clearUrls();
    this.analyzedFiles = files;
    this.names = d.saved?.files ?? files.map((f) => f.name);
    this.urls = this.names.map((_, i) =>
      d.saved
        ? "/forms/" + d.saved.id + "/files/" + i
        : URL.createObjectURL(files[i]),
    );
    const a = d.inventory.analysis;
    a.sheets ??= [];
    a.warnings ??= [];
    this.reviewUpload.set(files.length ? d.id ?? null : null);
    this.batch.set(d);
    this.rules.set(d.state);
    this.go("results");
  }
  open(id: string) {
    return this.run("فتح الاستمارة", async () =>
      this.display(await this.request<Batch>("/forms/" + id)),
    );
  }
  analyze(save: boolean) {
    return this.run(
      save ? "حفظ الاستمارة وتحليل المرفقات" : "قراءة الملفات ومطابقة الصرفيات",
      async () => {
        const files = this.files();
        if (!this.canAnalyze())
          throw Error("أضف ملف صرف واحدًا على الأقل غير الكافر.");
        const headers: Record<string, string> = {
          "Content-Type": "application/octet-stream",
          "X-Pdf-Sizes": files.map((f) => f.size).join(","),
          "X-Excel-Columns": [...this.mappings.values()].join(";"),
        };
        if (save) {
          if (!this.name.trim() || !this.reviewer.trim())
            throw Error("أدخل اسم الاستمارة واسم المراجع.");
          headers["X-Save-Form"] = encodeURIComponent(
            JSON.stringify({
              name: this.name,
              reviewer: this.reviewer,
              files: files.map((f) => f.name),
            }),
          );
        }
        const d = await this.request<Batch>("/analyze", {
          method: "POST",
          headers,
          body: new Blob(files),
        });
        this.display(d, files);
        if (save) {
          this.reset();
          await this.refresh();
          this.notify("تم حفظ الاستمارة والمرفقات");
        }
      },
    );
  }
  mutate(form: FormInfo, action: string, fields: object = {}) {
    return this.run("تحديث الاستمارة", async () => {
      await this.request("/forms/" + form.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: form.version, action, ...fields }),
      });
      await this.refresh();
      if (this.form()?.id === form.id) {
        if (action === "trash" || action === "purge") {
          this.clearUrls();
          this.batch.set(null);
          this.go("archive");
        } else this.display(await this.request<Batch>("/forms/" + form.id));
      }
      this.notify(
        action === "trash"
          ? "نُقلت الاستمارة إلى المحذوفات"
          : action === "restore"
            ? "تمت الاستعادة"
            : action === "purge"
              ? "حُذفت الاستمارة نهائيًا"
              : "تم حفظ التعديلات",
      );
    });
  }
  change(
    index: number,
    path: string,
    name: string,
    analysis?: string,
    decision?: "accept" | "reject" | "restore" | "code" | "ledger",
    code?: string,
    classification?: string,
    ledgerRuleId?: number,
    ledgerAccountId?: number,
  ) {
    return this.run("حفظ الربط", async () => {
      const rules = await this.request<Rules>("/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          index,
          path,
          name,
          analysis,
          decision,
          classification,
          ledgerRuleId,
          ledgerAccountId,
          code,
          version: this.rules().version,
        }),
      });
      this.rules.set(rules);
      this.notify("تم حفظ التغيير");
    });
  }
}
