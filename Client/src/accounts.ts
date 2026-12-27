import { Component, computed, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { Icon, Modal, Pager } from "./ui";
import { norm, pageSize, RuleRow } from "./model";

@Component({
  selector: "account-tree",
  imports: [FormsModule, Icon, Modal, Pager],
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
    <div class="accounts">
      <section class="panel pad tree">
        <h2>شجرة الحسابات</h2>
        <button (click)="edit(null)">
          <ico name="Plus" />إضافة فرع أو بند
        </button>
        @for (n of nodes(); track n.path) {
          <button
            class="tree-node"
            [class.leaf]="n.leaf"
            [style.padding-inline-start.px]="n.depth * 14"
            [title]="n.path"
            (click)="edit(null, n.path)"
          >
            <ico [name]="n.leaf ? 'FileText' : 'FolderOpen'" />{{ n.label }}
            @if (w.rules().codes?.[n.path]; as code) {
              <bdi class="tag">{{ code }}</bdi>
            }
          </button>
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
                  <td>{{ x.r.code }}</td>
                  <td>{{ x.r.count }}</td>
                  <td>
                    <a target="_blank" rel="noopener" [href]="source(x.r, x.i)"
                      >ص {{ x.r.page }}</a
                    >
                  </td>
                  <td>
                    @if (x.status === "غير مصنف") {
                      <span class="tag warn">مراجعة</span>
                    } @else {
                      <button
                        [title]="x.path || 'اختيار بند'"
                        (click)="edit(x.r, '', x.i)"
                      >
                        {{ x.path?.split(" / ")?.at(-1) || "ربط +" }}
                      </button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">لا توجد بنود مطابقة بأكواد مقروءة.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <pager [count]="rows().length" [(page)]="page" />
      </section>
    </div>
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
                !item || (n.leaf && n.path.startsWith(item.section + " / "))
              ) {
                <option [value]="n.path">{{ n.path }}</option>
              }
            }
          </select></label
        >
        @if (!item) {
          <label>الاسم<input [(ngModel)]="name" maxlength="120" /></label>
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
  nodes = computed(() => {
    const paths = this.w.rules().nodes;
    return [...paths]
      .sort((a, b) => a.localeCompare(b, "ar"))
      .map((path) => ({
        path,
        label: path.split(" / ").at(-1),
        depth: path.split(" / ").length - 1,
        leaf: !paths.some((x) => x.startsWith(path + " / ")),
      }));
  });
  rows = computed(() => {
    const rules = this.w.rules(),
      query = norm(this.query());
    return (this.data()?.inventory.rows ?? [])
      .map((r, i) => {
        const path = rules.map[r.key] || null;
        return {
          r,
          i,
          path,
          status: r.section.startsWith("استكمال")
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
    this.path = item
      ? this.w.rules().map[item.key] || ""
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
      )
    )
      this.open.set(false);
  }
}
