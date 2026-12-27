import { Component, computed, inject, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { Icon, Pager } from "./ui";
import { norm, pageSize, Sheet } from "./model";
@Component({
  selector: "sheet-grid",
  imports: [FormsModule, Icon, Pager],
  template: `
    @if (sheet(); as s) {
      <section class="panel">
        <div class="tools">
          <select
            aria-label="الورقة"
            [ngModel]="index()"
            (ngModelChange)="select($event)"
          >
            @for (t of w.result()!.sheets; track $index) {
              <option [ngValue]="$index">
                {{ w.names[t.doc] }} · {{ t.sheet }} ({{ t.rows.length }})
              </option>
            }
          </select>
          @if (s.headers.length) {
            <label class="search"
              ><ico name="Search" /><input
                [ngModel]="query()"
                (ngModelChange)="query.set($event); page.set(0)"
                placeholder="بحث في كل الأعمدة"
            /></label>
            <select
              aria-label="ربط الصفوف"
              [ngModel]="link()"
              (ngModelChange)="link.set($event); page.set(0)"
            >
              <option value="">كل الصفوف</option>
              <option value="yes">مرتبط بصرفية</option>
              <option value="no">غير مرتبط</option>
              @for (c of w.result()!.covers; track $index) {
                <option [value]="$index">
                  كافر {{ $index + 1 }} · {{ c.bank }} · {{ c.branch }}
                </option>
              }
            </select>
          }
        </div>
        @if (s.headers.length) {
          <p class="notice">
            {{ s.skipped }} صفوف مستبعدة. بيانات Excel للمقارنة فقط، ولا تُضاف
            مبالغها إلى إجماليات الصرف.
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الصف</th>
                  <th>الصرفية</th>
                  @for (h of s.headers; track $index) {
                    <th>{{ h }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (
                  r of rows().slice(page() * size, (page() + 1) * size);
                  track r.line
                ) {
                  <tr>
                    <td>{{ r.line }}</td>
                    <td>
                      @if (r.person != null) {
                        <button (click)="person.emit(r.person)">
                          عرض الموظف
                        </button>
                      } @else {
                        —
                      }
                    </td>
                    @for (v of r.values; track $index) {
                      <td>
                        <bdi>{{ v || "—" }}</bdi>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <pager [(page)]="page" [count]="rows().length" />
        } @else {
          <p class="notice">
            لم تُكتشف عناوين الأعمدة. راجع أول ثمانية صفوف وحدد الأعمدة يدويًا قبل
            الحفظ.
          </p>
          @if (!w.form()) {
            <div class="tools">
              <label
                >صف العناوين<input
                  type="number"
                  min="1"
                  max="50"
                  [(ngModel)]="header"
              /></label>
              <label
                >اسم الموظف<select [(ngModel)]="name">
                  <option [ngValue]="0">اختر</option>
                  @for (h of letters(); track h) {
                    <option [ngValue]="$index + 1">{{ h }}</option>
                  }
                </select></label
              >
              <label
                >الكود<select [(ngModel)]="code">
                  <option [ngValue]="0">بدون كود</option>
                  @for (h of letters(); track h) {
                    <option [ngValue]="$index + 1">{{ h }}</option>
                  }
                </select></label
              >
              <button class="primary" (click)="apply(s)">تطبيق الأعمدة</button>
            </div>
          }
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الصف</th>
                  @for (h of letters(); track h) {
                    <th>{{ h }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of s.preview; track $index) {
                  <tr>
                    <td>{{ $index + 1 }}</td>
                    @for (v of r; track $index) {
                      <td>{{ v || "—" }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
})
export class Sheets {
  w = inject(Workspace);
  person = output<number>();
  size = pageSize;
  page = signal(0);
  index = signal(0);
  query = signal("");
  link = signal("");
  sheet = computed(() => this.w.result()?.sheets[this.index()]);
  name = 0;
  code = 0;
  header = 1;
  letters = computed(() =>
    Array.from(
      {
        length: Math.max(
          0,
          ...(this.sheet()?.preview ?? []).map((r) => r.length),
        ),
      },
      (_, i) =>
        i < 26
          ? String.fromCharCode(65 + i)
          : String.fromCharCode(64 + Math.floor(i / 26), 65 + (i % 26)),
    ),
  );
  rows = computed(() => {
    const q = norm(this.query()),
      k = this.link();
    return (this.sheet()?.rows ?? []).filter((r) => {
      if ((k === "no" && r.person != null) || (k === "yes" && r.person == null))
        return false;
      if (
        k !== "" &&
        !isNaN(+k) &&
        (r.person == null || this.w.result()?.people[r.person]?.cover !== +k)
      )
        return false;
      return !q || r.values.some((v) => norm(v).includes(q));
    });
  });
  select(i: number) {
    this.index.set(i);
    this.query.set("");
    this.link.set("");
    this.page.set(0);
    this.code = this.name = 0;
  }
  apply(s: Sheet) {
    if (
      !this.name ||
      this.name === this.code ||
      !Number.isInteger(this.header) ||
      this.header < 1 ||
      this.header > 50
    ) {
      this.w.error.set("راجع اختيار الأعمدة وصف العناوين.");
      return;
    }
    if (!this.w.sameFiles()) {
      this.w.error.set("تغيّرت المرفقات. أعد التحليل أولًا.");
      return;
    }
    const key = s.doc + ":" + s.sheetIndex;
    this.w.mappings.set(
      key,
      [key, this.header, this.name, this.code].join(":"),
    );
    void this.w.analyze(false);
  }
}
