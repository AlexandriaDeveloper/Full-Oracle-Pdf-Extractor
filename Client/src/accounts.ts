import { LedgerView } from "./ledger";
import { predictor } from "./account-match";
import { Component, computed, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { Icon, Modal, Pager } from "./ui";
import { norm, pageSize, RuleRow } from "./model";

@Component({
  selector: "account-tree",
  imports: [LedgerView, FormsModule, Icon, Modal, Pager],
  template: `
    @if (!embedded()) {
      <div class="heading">
        <div>
          <h1>دليل البنود والربط</h1>
          <p>
            بنود الأمثلة · {{ data()?.inventory?.files }} ملفًا. لا يحدد كود
            الحساب وحده معنى البند.
          </p>
        </div>
      </div>
    }
    @if (!embedded() && w.rules().ledger) {
      <div class="tabs">
        <button [class.selected]="!showLedger()" (click)="showLedger.set(false)">شجرة بنود الصرف</button>
        <button [class.selected]="showLedger()" (click)="showLedger.set(true)">الدليل المحاسبي</button>
      </div>
    }
    @if (showLedger()) { <ledger-view /> } @else {
    <div class="accounts">
      <section class="panel pad tree">
        <h2>شجرة الحسابات</h2>
        <button (click)="edit(null)">
          <ico name="Plus" />إضافة فرع أو بند
        </button>
        @for (n of nodes(); track n.path) {
          <div class="tree-entry">
          <button
            class="tree-node"
            [class.leaf]="n.leaf"
            [style.padding-inline-start.px]="n.depth * 14"
            [title]="n.path"
            (click)="edit(null, n.path)"
          >
            <ico [name]="n.leaf ? 'FileText' : 'FolderOpen'" />{{ n.label }}
          </button>
          @if (n.depth) {
            <button class="code-button" [attr.aria-label]="'تعديل كود ' + n.path"
              (click)="editCode(n.path, n.suggestions)">
              @if (n.code) { <bdi>{{ n.code }}</bdi> }
              @else if (n.suggestions.length === 1) { مقترح <bdi>{{ n.suggestions[0] }}</bdi> }
              @else { + كود }
            </button>
          }
          </div>
        }
      </section>
      <section class="panel">
        <div class="tools">
          <label class="search"
            ><ico name="Search" /><input
              placeholder="اسم البند أو الكود"
              [ngModel]="query()"
              (ngModelChange)="query.set($event); page.set(0)"
          /></label>
          <select
            aria-label="حالة الربط"
            [ngModel]="filter()"
            (ngModelChange)="filter.set($event); page.set(0)"
          >
            <option value="">كل الحالات</option>
            <option>مرتبط</option>
            <option>غير مرتبط</option>
            <option>غير مصنف</option>
          </select>
          <select
            aria-label="التقرير"
            [ngModel]="kind()"
            (ngModelChange)="kind.set($event); page.set(0)"
          >
            <option value="">كل التقارير</option>
            <option>فردي</option>
            <option>إجماليات</option>
            <option>كشف صرف</option>
            <option>Excel</option>
          </select>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>البند</th>
                <th>الحساب</th>
                <th>الظهور</th>
                <th>المصدر</th>
                <th>الربط</th>
              </tr>
            </thead>
            <tbody>
              @for (
                x of rows().slice(page() * size, (page() + 1) * size);
                track x.i
              ) {
                <tr>
                  <td>
                    {{ x.r.label
                    }}<small>{{ x.r.kind }} · {{ x.r.section }}</small>
                  </td>
                  <td>{{ x.r.code || "بدون كود" }}</td>
                  <td>{{ x.r.count }}</td>
                  <td>
                    <a target="_blank" rel="noopener" [href]="source(x.r, x.i)"
                      >{{ x.r.kind === "Excel" ? "Excel" : "ص " + x.r.page }}</a
                    >
                  </td>
                  <td>
                    @if (x.status === "غير مصنف") {
                      <span class="tag warn">مراجعة</span>
                    } @else {
                      <button
                        [title]="x.path || 'اختيار بند'"
                        (click)="edit(x.r, x.proposal, x.i)"
                      >
                        {{ x.path?.split(" / ")?.at(-1) || (x.proposal ? "مقترح · " + x.proposal.split(" / ").at(-1) : "ربط +") }}
                      </button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">لا توجد بنود مطابقة .</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <pager [count]="rows().length" [(page)]="page" />
      </section>
    </div>
    }
    @if (coding()) {
      <modal-box title="تعديل الكود المرجعي" (close)="coding.set(false)">
        <b>{{ path }}</b>
        <label>كود البند<input dir="ltr" inputmode="numeric" maxlength="32" [(ngModel)]="code" /></label>
        @if (options.length) {
          <p>أكواد من التقارير للمراجعة</p>
          @for (value of options; track value) {
            <button (click)="code = value"><bdi>{{ value }}</bdi></button>
          }
        }
        <p>يمكن تكرار الكود لأكثر من بند. إفراغ الحقل يحذف الكود المرجعي فقط، وتظل الروابط وأكواد التقارير كما هي.</p>
        @if (w.error()) { <p class="alert">{{ w.error() }}</p> }
        <div class="actions">
          <button class="primary" (click)="saveCode()" [disabled]="!!w.busy()">حفظ الكود</button>
          <button (click)="coding.set(false)">إلغاء</button>
        </div>
      </modal-box>
    }
    @if (open()) {
      <modal-box
        [title]="item?.label || 'إضافة فرع أو بند'"
        (close)="open.set(false)"
      >
        @if (item) {
          <p>{{ item.section }} · {{ item.kind }} · {{ item.code }}</p>
          <p>
            ينطبق القرار على كل ظهور مطابق للاسم والكود والقسم ونوع التقرير.
          </p>
        }
        <label
          >{{ item ? "البند المرجعي" : "الفرع الأب"
          }}<select [(ngModel)]="path">
            @if (item) {
              <option value="">بدون ربط</option>
            }
            @for (n of nodes(); track n.path) {
              @if (
                !item || (n.leaf && n.path.startsWith((w.rules().nodes.includes(item.section) ? item.section : w.rules().map[item.key]?.split(" / ")[0]) + " / "))
              ) {
                <option [value]="n.path">{{ n.path }} {{ n.code || "" }}</option>
              }
            }
          </select></label
        >
        @if (!item) {
          <label>الاسم<input [(ngModel)]="name" maxlength="120" /></label>
          <label>كود البند (اختياري)<input dir="ltr" inputmode="numeric" maxlength="32" [(ngModel)]="code" /></label>
        }
        @if (w.error()) {
          <p class="alert">{{ w.error() }}</p>
        }
        <div class="actions">
          <button class="primary" (click)="save()" [disabled]="!!w.busy()">
            حفظ</button
          ><button (click)="open.set(false)">إلغاء</button>
        </div></modal-box
      >
    }
  `,
})
export class Accounts {
  w = inject(Workspace);
  showLedger = signal(false);
  embedded = input(false);
  data = computed(() => (this.embedded() ? this.w.batch() : this.w.examples()));
  query = signal("");
  filter = signal("");
  kind = signal("");
  page = signal(0);
  size = pageSize;
  open = signal(false);
  item: RuleRow | null = null;
  index = -1;
  path = "";
  name = "";
  coding = signal(false);
  code = "";
  options: string[] = [];
  editCode(path: string, suggestions: string[]) {
    this.w.error.set("");
    this.path = path;
    this.options = suggestions;
    this.code = this.w.rules().codes?.[path] ?? (suggestions.length === 1 ? suggestions[0] : "");
    this.coding.set(true);
  }
  async saveCode() {
    if (await this.w.change(-1, this.path, "", undefined, "code", this.code))
      this.coding.set(false);
  }
  nodes = computed(() => {
    const rules = this.w.rules(), paths = rules.nodes, predict = predictor(rules);
    const suggestions = new Map<string, Set<string>>();
    for (const row of this.data()?.inventory.rows ?? []) {
      if (!row.code) continue;
      const target = rules.map[row.key] || predict(row);
      if (!target) continue;
      if (!suggestions.has(target)) suggestions.set(target, new Set());
      suggestions.get(target)!.add(row.code);
    }
    return [...paths]
      .sort((a, b) => a.localeCompare(b, "ar"))
      .map((path) => ({
        path,
        code: rules.codes?.[path],
        suggestions: [...(suggestions.get(path) ?? [])],
        label: path.split(" / ").at(-1),
        depth: path.split(" / ").length - 1,
        leaf: !paths.some((x) => x.startsWith(path + " / ")),
      }));
  });
  rows = computed(() => {
    const rules = this.w.rules(),
      query = norm(this.query()), predict = predictor(rules);
    return (this.data()?.inventory.rows ?? [])
      .map((r, i) => {
        const path = rules.map[r.key] || null;
        return {
          r,
          i,
          path,
          proposal: predict(r),
          status: !path && !rules.nodes.includes(r.section)
            ? "غير مصنف"
            : path
              ? "مرتبط"
              : "غير مرتبط",
        };
      })
      .filter(
        (x) =>
          (!this.filter() || this.filter() === x.status) &&
          (!this.kind() || this.kind() === x.r.kind) &&
          norm(
            [
              x.r.label,
              x.r.section,
              x.r.code,
              x.path,
              x.path && rules.codes?.[x.path],
            ].join(" "),
          ).includes(query),
      );
  });
  source(r: RuleRow, i: number) {
    if (r.kind === "Excel") return this.w.urls[+r.source];
    return (
      (this.embedded() ? this.w.urls[+r.source] : "/source/" + i) +
      "#page=" +
      r.page
    );
  }
  edit(item: RuleRow | null, path = "", i = -1) {
    this.w.error.set("");
    this.item = item;
    this.index = i;
    this.name = "";
    this.code = "";
    this.path = item
      ? this.w.rules().map[item.key] || path
      : path || this.w.rules().nodes[0];
    this.open.set(true);
  }
  async save() {
    if (
      await this.w.change(
        this.index,
        this.path,
        this.name,
        this.index < 0 ? undefined : this.data()?.id,
        undefined,
        this.item ? undefined : this.code,
        this.item && this.path ? this.path.split(" / ")[0] : undefined,
      )
    )
      this.open.set(false);
  }
}
