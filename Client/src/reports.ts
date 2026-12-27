import { Suggestions } from "./suggestions";
import { Component, computed, inject, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { amount, norm, pageSize, matched } from "./model";
import { Icon, Pager, Modal } from "./ui";
import { Accounts } from "./accounts";
import { Sheets } from "./sheets";
import { Payment } from "./payment";
import type { Manage } from "./forms";
import { exportEmployees } from "./employee-export.js";

@Component({
  selector: "reports-view",
  imports: [
    FormsModule,
    Icon,
    Pager,
    Modal,
    Accounts,
    Sheets,
    Payment,
    Suggestions,
  ],
  template: `
    @let a = data();@let f = w.form();
    <div class="heading">
      <div>
        <h1>{{ f?.name || "تحليل الملفات" }}</h1>
        <p>
          {{ f ? "المراجع · " + f.reviewer : "معاينة مؤقتة" }} · الملفات
          {{ w.names.length }} · الصفحات {{ w.batch()?.inventory?.pages }}
        </p>
      </div>
      <div class="inline">
        @if (f) {
          <button (click)="manage.emit({ form: f, action: 'rename' })">
            <ico name="Pencil" />تعديل
          </button>
          <button
            class="danger"
            (click)="manage.emit({ form: f, action: 'trash' })"
          >
            <ico name="Trash2" />حذف
          </button>
        } @else {
          <button (click)="w.go('upload')">العودة للرفع والحفظ</button>
        }
      </div>
    </div>
    <div class="stats">
      <article>
        <div class="symbol mint"><ico name="Users" /></div>
        <div>
          صرفيات الموظفين<strong>{{ a.people.length }}</strong>
        </div>
      </article>
      <article>
        <div class="symbol blue"><ico name="Layers3" /></div>
        <div>
          تطابق العدد والصافي<strong dir="ltr"
            >{{ matching() }} / {{ a.covers.length }}</strong
          >
        </div>
      </article>
      <article>
        <div class="symbol amber"><ico name="Wallet" /></div>
        <div>
          صافي الصرفيات بالجنيه<strong dir="ltr">{{ net() }}</strong>
        </div>
      </article>
    </div>
    @if (unresolved()) {
      <p class="alert">
        توجد صرفيات قد تتكرر بين البيان والكشف. راجع الربط قبل التصدير. لا يُعرض
        صافي إجمالي عند وجود تعارض.
      </p>
    }
    <account-suggestions />
    <details class="panel">
      <summary>
        المرفقات الأصلية · {{ w.names.length }}
        @if (a.warnings.length) {
          · تنبيهات القراءة {{ a.warnings.length }}
        }
        @if (a.duplicates) {
          · تكرارات {{ a.duplicates }}
        }
      </summary>
      @for (n of w.names; track $index) {
        <a
          class="file-line"
          [href]="w.urls[$index]"
          target="_blank"
          rel="noopener"
          ><ico name="Paperclip" />{{ n }}</a
        >
      }
      @for (x of a.warnings; track $index) {
        <a
          class="alert"
          [href]="w.urls[x.doc] + '#page=' + x.page"
          target="_blank"
          rel="noopener"
          >{{ x.message }} · ص {{ x.page }}</a
        >
      }
    </details>
    <div class="tabs">
      @for (
        name of ["الموظفون", "الكافرات", "ربط البنود", "Excel"];
        track name
      ) {
        @if ($index !== 3 || a.sheets.length) {
          <button
            [class.selected]="tab() === $index"
            (click)="switchTo($index)"
          >
            {{ name }}
          </button>
        }
      }
    </div>
    @switch (tab()) {
      @case (0) {
        <section class="panel people">
          <div class="tools">
            <label class="search"
              ><ico name="Search" /><input
                aria-label="بحث الموظفين"
                placeholder="اسم، كود، رقم قومي أو بند"
                [ngModel]="q()"
                (ngModelChange)="q.set($event); page.set(0)"
            /></label>
            <select
              aria-label="الكافر"
              [ngModel]="scope()"
              (ngModelChange)="scope.set($event); page.set(0)"
            >
              <option [ngValue]="-1">كل الصرفيات</option>
              <option [ngValue]="-2">بدون كافر</option>
              @for (c of a.covers; track $index) {
                <option [ngValue]="$index">
                  كافر {{ $index + 1 }} · {{ c.bank }} {{ c.branch }}
                </option>
              }
            </select>
            @if (conflicts()) {
              <button
                [class.warn]="review()"
                (click)="review.set(!review()); page.set(0)"
              >
                اختلاف جهة الصرف ({{ conflicts() }})
              </button>
            }
            <button
              class="primary"
              (click)="download()"
              [disabled]="!rows().length"
            >
              <ico name="Download" />تصدير Excel ({{ rows().length }})
            </button>
          </div>
          @if (scope() >= 0) {
            <div class="notice">
              موظفو كافر {{ scope() + 1 }} فقط
              <button class="text" (click)="switchTo(0)">عرض الجميع</button>
            </div>
          }
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الموظف والكود</th>
                  <th>الرقم القومي</th>
                  <th>الكافر</th>
                  <th>المستحق</th>
                  <th>الاستقطاع</th>
                  <th>الصافي</th>
                  <th>التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                @for (
                  x of rows().slice(page() * size, (page() + 1) * size);
                  track x.i
                ) {
                  @let r = x.r;
                  <tr>
                    <td>
                      <button class="text link" (click)="person.set(x.i)">
                        {{ r.name }}</button><small
                        >{{ r.pay }} · {{ r.period }}</small
                      >
                      @if (r.conflict || r.ambiguous) {
                        <span class="tag warn">راجع الربط</span>
                      }
                      @if (r.bankConflict) {
                        <span class="tag warn">اختلاف جهة الصرف</span>
                      }
                      @if (r.edited) {
                        <span class="tag">معدّل</span>
                      }
                    </td>
                    <td>
                      <bdi>{{ r.nid || "—" }}</bdi>
                    </td>
                    <td>
                      @if (r.cover != null) {
                        <button (click)="cover.set(r.cover)">
                          كافر {{ r.cover + 1 }}
                        </button>
                      } @else {
                        —
                      }
                    </td>
                    <td>
                      <bdi>{{ money(r.gross) }}</bdi>
                    </td>
                    <td>
                      <bdi>{{ money(r.deduct) }}</bdi>
                    </td>
                    <td class="net">
                      <bdi>{{ money(r.net) }}</bdi>
                    </td>
                    <td>
                      <button (click)="person.set(x.i)">عرض البنود</button>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="7" class="empty">لا توجد صرفيات مطابقة</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <pager [(page)]="page" [count]="rows().length" />
        </section>
      }
      @case (1) {
        <section class="panel covers">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الكافر وجهة الصرف</th>
                  <th>المرتبط / المطبوع</th>
                  <th>مجموع المرتبط</th>
                  <th>الصافي المطبوع</th>
                  <th>المطابقة</th>
                  <th>تفاصيل</th>
                </tr>
              </thead>
              <tbody>
                @for (c of a.covers; track $index) {
                  <tr>
                    <td>
                      <button class="text link" (click)="members($index)">
                        كافر {{ $index + 1 }} · {{ c.bank }}
                        {{ c.branch }}</button
                      ><small>{{ c.period }} · {{ c.group }}</small>
                    </td>
                    <td>
                      <button (click)="members($index)">
                        <ico name="Users" /><bdi dir="ltr"
                          >{{ c.actual }} / {{ c.expected ?? "—" }}</bdi
                        >
                      </button>
                    </td>
                    <td>
                      <bdi>{{ money(c.total) }}</bdi>
                    </td>
                    <td>
                      <bdi>{{ money(c.net) }}</bdi>
                    </td>
                    <td>
                      <span class="tag" [class.warn]="!match(c)">{{
                        match(c) ? "متطابق" : "راجع العدد والصافي"
                      }}</span>
                    </td>
                    <td>
                      <button (click)="cover.set($index)">تفاصيل الكافر</button>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6" class="empty">لا توجد كافرات في الملفات</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
      @case (2) {
        <account-tree [embedded]="true" />
      }
      @case (3) {
        <sheet-grid (person)="person.set($event)" />
      }
    }
    @if (person() != null) {
      <payment-view
        [index]="person()!"
        (close)="person.set(null)"
        (cover)="person.set(null); cover.set($event)"
      />
    }
    @if (cover() != null) {
      @let i = cover()!;@let c = a.covers[i];
      <modal-box [title]="'كافر ' + (i + 1)" (close)="cover.set(null)">
        <p>{{ c.period }} · {{ c.group }} · {{ c.bank }} {{ c.branch }}</p>
        <div class="tools">
          <button class="primary" (click)="members(i)">
            عرض الموظفين ({{ c.actual }})
          </button>
          العدد المطبوع {{ c.expected ?? "—" }} · الصافي المطبوع
          {{ money(c.net) }} · مجموع المرتبط {{ money(c.total) }}
          <a
            [href]="w.urls[c.doc] + '#page=' + c.page"
            target="_blank"
            rel="noopener"
            >المصدر ص {{ c.page }}</a
          >
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>القسم</th>
                <th>البند</th>
                <th>الكود</th>
                <th>القيمة</th>
              </tr>
            </thead>
            <tbody>
              @for (x of c.items; track $index) {
                <tr>
                  <td>{{ x.section }}</td>
                  <td>{{ x.label }}</td>
                  <td>{{ x.code }}</td>
                  <td>{{ money(x.amount) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </modal-box>
    }
  `,
})
export class Reports {
  w = inject(Workspace);
  manage = output<Manage>();
  data = computed(() => this.w.result()!);
  tab = signal(
    this.data().people.length
      ? 0
      : this.data().covers.length
        ? 1
        : this.data().sheets?.length
          ? 3
          : 2,
  );
  person = signal<number | null>(null);
  cover = signal<number | null>(null);
  q = signal("");
  scope = signal(-1);
  page = signal(0);
  review = signal(false);
  size = pageSize;
  money = amount;
  match = matched;
  unresolved = computed(() => this.data().people.some((r) => r.conflict));
  matching = computed(() => this.data().covers.filter(matched).length);
  conflicts = computed(
    () => this.data().people.filter((r) => r.bankConflict).length,
  );
  net = computed(() => {
    const p = this.data().people;
    return p.length && p.every((r) => r.net != null && !r.conflict)
      ? amount(p.reduce((t, r) => t + r.net!, 0))
      : "—";
  });
  rows = computed(() => {
    const q = norm(this.q()),
      k = this.scope();
    return this.data()
      .people.map((r, i) => ({ r, i }))
      .filter(
        ({ r }) =>
          (k === -1 || (r.cover ?? -2) === k) &&
          (!this.review() || r.bankConflict) &&
          (!q ||
            norm(
              [
                r.name,
                r.pay,
                r.nid,
                r.group,
                r.bank,
                r.branch,
                r.period,
                ...[...r.items, ...(r.summary || [])].map((x) => x.label),
              ].join(" "),
            ).includes(q)),
      );
  });
  switchTo(n: number) {
    this.tab.set(n);
    this.q.set("");
    this.page.set(0);
    this.scope.set(-1);
    this.review.set(false);
  }
  members(i: number) {
    this.cover.set(null);
    this.switchTo(0);
    this.scope.set(i);
  }
  download() {
    return this.w.run("إعداد ملف Excel", async () => {
      const skipped = await exportEmployees(this.rows().map((x) => x.r));
      this.w.notify(
        skipped
          ? "تم التصدير مع استبعاد بنود غير مصنفة · " + skipped
          : "تم تجهيز ملف الصرفيات",
      );
    });
  }
}
