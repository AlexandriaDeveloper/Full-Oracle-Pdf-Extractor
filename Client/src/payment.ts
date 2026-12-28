import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { Item, amount, Money } from "./model";
import { Modal, Icon } from "./ui";

const pounds = (n: Money) => (n == null ? null : n / 100);
const cents = (n: Money) =>
  n == null ? null : Math.sign(n) * Math.round(Math.abs(n) * 100);
@Component({
  selector: "payment-view",
  imports: [Modal, Icon, FormsModule],
  template: ` @let r = row();
    <modal-box
      [title]="editing() ? 'تعديل بيانات الصرف' : r.name"
      (close)="close.emit()"
    >
      @if (editing()) {
        <form (ngSubmit)="save()" ngNativeValidate>
          <div class="pair">
            <label
              >الاسم<input
                required
                maxlength="160"
                name="name"
                [(ngModel)]="name"
            /></label>
            <label
              >الكود<input dir="ltr" name="code" [(ngModel)]="code"
            /></label>
            <label
              >الرقم القومي<input
                dir="ltr"
                pattern="[0-9]{14}"
                name="nid"
                [(ngModel)]="nid"
            /></label>
          </div>
          <p class="notice">
            القيم بالجنيه. عدّل الإجماليات يدويًا إذا تغيّرت البنود. اترك القيمة
            المجهولة فارغة. يظل الملف الأصلي محفوظًا كما هو.
          </p>
          <div class="pair">
            @for (field of fields; track $index) {
              <label
                >{{ field.label
                }}<input
                  dir="ltr"
                  type="number"
                  step="0.01"
                  [name]="'value' + $index"
                  [(ngModel)]="field.value"
              /></label>
            }
          </div>
          @if (w.error()) {
            <div class="alert">{{ w.error() }}</div>
          }
          <div class="actions">
            <button class="primary" [disabled]="!!w.busy()">
              حفظ التعديلات</button
            ><button type="button" (click)="editing.set(false)">إلغاء</button>
          </div>
        </form>
      } @else {
        <div class="tools">
          الكود <bdi>{{ r.pay || "—" }}</bdi> الرقم القومي
          <bdi>{{ r.nid || "—" }}</bdi>
          @if (r.cover != null) {
            <button (click)="cover.emit(r.cover)">
              كافر {{ r.cover + 1 }}
            </button>
          } @else {
            بدون كافر محدد
          }
          <button (click)="openEmployee()"><ico name="Users"/>الملف الوظيفي</button>
          @if (w.form()) {
            <button (click)="edit()">
              <ico name="Pencil" />تعديل بيانات الموظف والبنود
            </button>
          }
        </div>
        <p>{{ r.period }} · {{ r.bank }} {{ r.branch }} · {{ r.group }}</p>
        @if (r.bankConflict) {
          <div class="alert">
            جهة الصرف مختلفة في البيان الفردي · {{ r.bankConflict }}
          </div>
        }
        <div class="tools">
          <a
            target="_blank"
            rel="noopener"
            [href]="w.urls[r.doc] + '#page=' + r.page"
            >{{ w.names[r.doc] }} · ص {{ r.page }}</a
          >
          @if (r.sheet) {
            <a
              target="_blank"
              rel="noopener"
              [href]="w.urls[r.sheet.doc] + '#page=' + r.sheet.page"
              >كشف الصرف · ص {{ r.sheet.page }}</a
            >
          }
          <small
            >{{ r.edited ? "معدّل يدويًا" : "الإجماليات من المصدر" }} ·
            بالجنيه</small
          >
        </div>
        @if (!r.items.length) {
          <p class="notice">أضف البيان الفردي لعرض البنود التفصيلية.</p>
        }
        @for (block of blocks(); track block.title) {
          <h3>{{ block.title }}</h3>
          <div class="totals">
            <div>
              إجمالي المستحق <bdi>{{ money(block.gross) }}</bdi>
            </div>
            <div>
              إجمالي الاستقطاعات <bdi>{{ money(block.deduct) }}</bdi>
            </div>
            <div>
              الصافي <bdi>{{ money(r.net) }}</bdi>
            </div>
          </div>
          <div class="split">
            @for (group of block.groups; track group.title) {
              <section class="panel">
                <h3>{{ group.title }}</h3>
                @for (item of group.items; track $index) {
                  <div class="file-line">
                    <a
                      target="_blank"
                      rel="noopener"
                      [href]="w.urls[item.doc] + '#page=' + item.page"
                      >{{ item.label }}</a><small>{{ item.code }} {{ item.account }}</small
                    ><bdi>{{ money(item.amount) }}</bdi>
                  </div>
                } @empty {
                  <p class="notice">لا توجد مبالغ مسجّلة</p>
                }
              </section>
            }
          </div>
        }
        @for (ref of references(); track $index) {
          @let s = ref.s;@let line = ref.line;
          <h3>{{ s.sheet }} · صف {{ line.line }}</h3>
          <div class="table-wrap">
            <table>
              <tr>
                @for (v of s.headers; track $index) {
                  <th>{{ v }}</th>
                }
              </tr>
              <tr>
                @for (v of line.values; track $index) {
                  <td>{{ v }}</td>
                }
              </tr>
            </table>
          </div>
        }
      }
    </modal-box>`,
})
export class Payment {
  w = inject(Workspace);
  index = input.required<number>();
  close = output<void>();
  cover = output<number>();
  openEmployee() {
    const p = this.row();
    this.w.employeeSeed = {
      name: p.name,
      code: p.pay || "",
      nid: p.nid || null,
    };
    this.close.emit();
    this.w.go("employees");
  }
  row = computed(() => this.w.result()!.people[this.index()]);
  money = amount;
  editing = signal(false);
  name = "";
  code = "";
  nid = "";
  fields: { label: string; value: Money }[] = [];
  references = computed(() =>
    this.w
      .result()!
      .sheets.flatMap((s) =>
        s.rows
          .filter((r) => r.person === this.index())
          .map((line) => ({ s, line })),
      ),
  );
  blocks = computed(() => {
    const r = this.row();
    const links = new Map((this.w.batch()?.inventory.rows ?? []).map(row =>
      [JSON.stringify([row.kind, row.section, row.code, row.label]), this.w.rules().map[row.key]]));
    const section = (title: string, list: Item[], sheet = false) => {
      const shown = list.filter((i) => i.amount != null && i.amount !== 0);
      const titles = new Set([
        "الاستحقاقات",
        "الاستقطاعات",
        ...shown.map((i) => i.section),
      ]);
      return {
        title,
        gross: sheet ? r.sheetGross : r.gross,
        deduct: sheet ? r.sheetDeduct : r.deduct,
        groups: [...titles].map((title) => ({
          title,
          items: shown.filter((i) => i.section === title).map(i => ({
            ...i, account: links.get(JSON.stringify([list === r.items ? "فردي" : "كشف صرف", i.section, i.code || "", i.label])),
          })),
        })),
      };
    };
    return [
      ...(r.items.length || !r.summary?.length
        ? [section("البيان الفردي", r.items)]
        : []),
      ...(r.summary?.length
        ? [section("الكشف المجمع", r.summary, !!r.sheet)]
        : []),
    ];
  });
  edit() {
    const r = this.row();
    this.name = r.name;
    this.nid = r.nid || "";
    this.code = r.pay || "";
    this.fields = ["إجمالي المستحق", "إجمالي الاستقطاعات", "الصافي"].map(
      (label, i) => ({ label, value: pounds([r.gross, r.deduct, r.net][i]) }),
    );
    for (const [prefix, items] of [
      ["فردي", r.items],
      ["مجمّع", r.summary || []],
    ] as const)
      for (const i of items)
        this.fields.push({
          label: [prefix, i.section, i.label, i.code].join(" · "),
          value: pounds(i.amount),
        });
    this.editing.set(true);
  }
  async save() {
    const [gross, deduct, net, ...values] = this.fields.map((f) =>
        cents(f.value),
      ),
      n = this.row().items.length;
    if (
      await this.w.mutate(this.w.form()!, "person", {
        person: this.index(),
        employee: this.name,
        nid: this.nid,
        code: this.code,
        gross,
        deduct,
        net,
        items: values.slice(0, n),
        summary: values.slice(n),
      })
    )
      this.close.emit();
  }
}
