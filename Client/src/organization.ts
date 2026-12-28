import { Component, computed, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { Icon, Pager } from "./ui";
import { norm, pageSize } from "./model";

export interface Catalog {
  colleges: { id: string; name: string }[];
  departments: { id: string; name: string; collegeId: string }[];
  faculty: string[];
  groups: { name: string; grades: string[] }[];
}

@Component({
  selector: "organization-page",
  imports: [Icon, FormsModule, Pager],
  template: `
    <div class="heading">
      <div>
        <h1>{{ departments() ? "الأقسام" : "الكليات" }}</h1>
        <p>
          {{
            departments()
              ? "اختر الكلية ثم أضف الأقسام التابعة لها."
              : "سجّل الكليات المتاحة لاختيارها في الملف الوظيفي."
          }}
        </p>
      </div>
      <button (click)="w.go(departments() ? 'colleges' : 'departments')">
        <ico name="Building2" />{{
          departments() ? "إدارة الكليات" : "إدارة الأقسام"
        }}
      </button>
    </div>
    @if (data(); as catalog) {
      <section class="panel pad">
        <h2>{{ departments() ? "إضافة قسم" : "إضافة كلية" }}</h2>
        @if (departments() && !catalog.colleges.length) {
          <p>أضف كلية أولًا لتسجيل الأقسام التابعة لها.</p>
          <button class="primary" (click)="w.go('colleges')">إضافة كلية</button>
        } @else {
          <form (ngSubmit)="add()" ngNativeValidate>
            @if (departments()) {
              <label
                >الكلية<select name="college" required [(ngModel)]="college">
                  <option value="">اختر الكلية</option>
                  @for (c of catalog.colleges; track c.id) {
                    <option [value]="c.id">{{ c.name }}</option>
                  }
                </select></label
              >
            }
            <label
              >{{ departments() ? "اسم القسم" : "اسم الكلية"
              }}<input
                name="unit"
                required
                maxlength="160"
                [(ngModel)]="name"
                [placeholder]="
                  departments() ? 'مثال · شؤون العاملين' : 'مثال · كلية العلوم'
                "
            /></label>
            <button
              class="primary"
              [disabled]="
                !!w.busy() || !name.trim() || (departments() && !college)
              "
            >
              <ico name="Plus" />{{
                departments() ? "إضافة القسم" : "إضافة الكلية"
              }}
            </button>
          </form>
        }
      </section>
      <section class="panel">
        <div class="tools">
          <label class="search"
            ><ico name="Search" /><input
              aria-label="بحث في الدليل"
              placeholder="بحث في الدليل"
              [ngModel]="q()"
              (ngModelChange)="q.set($event); page.set(0)"
          /></label>
          @if (departments()) {
            <select
              aria-label="تصفية بالكلية"
              [ngModel]="filter()"
              (ngModelChange)="filter.set($event); page.set(0)"
            >
              <option value="">كل الكليات</option>
              @for (c of catalog.colleges; track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
          }
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{{ departments() ? "القسم" : "الكلية" }}</th>
                <th>{{ departments() ? "الكلية" : "عدد الأقسام" }}</th>
              </tr>
            </thead>
            <tbody>
              @for (
                row of rows().slice(page() * size, (page() + 1) * size);
                track row.id
              ) {
                <tr>
                  <td>{{ row.name }}</td>
                  <td>{{ row.info }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="2" class="empty">لا توجد نتائج</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <pager [count]="rows().length" [(page)]="page" />
      </section>
    }
  `,
  styles: [
    `
      form {
        display: flex;
        gap: 14px;
        align-items: end;
        flex-wrap: wrap;
        margin-top: 16px;
      }
      form label {
        flex: 1;
        min-width: min(220px, 100%);
      }
      .panel.pad {
        margin-bottom: 20px;
      }
    `,
  ],
})
export class OrganizationPage {
  w = inject(Workspace);
  departments = input(false);
  data = signal<Catalog | null>(null);
  name = "";
  college = "";
  filter = signal("");
  q = signal("");
  page = signal(0);
  size = pageSize;
  rows = computed(() => {
    const c = this.data();
    if (!c) return [];
    const names = new Map(c.colleges.map((x) => [x.id, x.name]));
    const counts = new Map<string, number>();
    for (const d of c.departments)
      counts.set(d.collegeId, (counts.get(d.collegeId) ?? 0) + 1);
    const rows = this.departments()
      ? c.departments
          .filter((d) => !this.filter() || d.collegeId === this.filter())
          .map((d) => ({ ...d, info: names.get(d.collegeId) }))
      : c.colleges.map((x) => ({ ...x, info: counts.get(x.id) ?? 0 }));
    return rows.filter((r) =>
      norm(r.name + " " + r.info).includes(norm(this.q())),
    );
  });
  ngOnInit() {
    void this.w.run("تحميل الدليل", () => this.refresh());
  }
  async refresh() {
    this.data.set(await this.w.request<Catalog>("/organization"));
  }
  add() {
    return this.w.run("حفظ البيانات", async () => {
      await this.w.request(this.departments() ? "/departments" : "/colleges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: this.name,
          collegeId: this.departments() ? this.college : null,
        }),
      });
      this.name = "";
      this.filter.set(this.college);
      this.q.set("");
      this.page.set(0);
      await this.refresh();
      this.w.notify(
        this.departments() ? "تمت إضافة القسم" : "تمت إضافة الكلية",
      );
    });
  }
}
