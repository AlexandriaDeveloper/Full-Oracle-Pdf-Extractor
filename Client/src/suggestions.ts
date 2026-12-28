import { financialSections, predictor, suggestParent, referenceMatch } from "./account-match";
import { Component, computed, effect, inject, signal, untracked } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { RuleRow } from "./model";
import { Icon, Modal } from "./ui";

type Candidate = { r: RuleRow; i: number };
@Component({
  selector: "account-suggestions",
  imports: [FormsModule, Modal, Icon],
  template: `
    @if (pending().length || ignored().length || linked()) {
      <section class="panel suggestion">
        <div class="symbol mint"><ico name="ListTree" /></div>
        <div>
          <b>اقتراحات شجرة الحسابات</b>
          <p>
            {{
              pending().length
                ? "بنود غير مرتبطة في هذه الملفات · " + pending().length
                : "تمت مراجعة كل الاقتراحات"
            }}
          </p>
          <p>مرتبط بالقواعد المحفوظة {{ linked() }} · مقترح للربط {{ suggested() }} · للإضافة أو الاختيار اليدوي {{ pending().length - suggested() }}</p>
        </div>
        <div class="inline">
          @if (ignored().length) {
            <button (click)="start(true)">
              المرفوضة ({{ ignored().length }})
            </button>
          }
          @if (pending().length) {
            <button class="primary" (click)="start(false)">
              مراجعة الاقتراحات
            </button>
          }
        </div>
      </section>
    }
    @if (selected(); as x) {
      @let r = x.r;
      <modal-box
        [title]="rejected() ? 'الاقتراحات المرفوضة' : 'بند غير مرتبط بشجرة الحسابات'"
        (close)="close()"
      >
        <label
          >بند المصدر · {{ queue().length }}
          <select
            [ngModel]="x.i"
            (ngModelChange)="pick($event)"
            [disabled]="!!w.busy()"
          >
            @for (entry of queue(); track entry.i) {
              <option [ngValue]="entry.i">
                {{ entry.r.label }} · {{ entry.r.code || "بدون كود" }} ·
                {{ entry.r.section }} · {{ entry.r.kind }}
              </option>
            }
          </select></label
        >
        <div class="notice">
          <b>{{ r.label }}</b> · <bdi>{{ r.code || "بدون كود" }}</bdi> · {{ r.section }} ·
          {{ r.kind }} · مرات الظهور {{ r.count }}
          <a
            [href]="w.urls[+r.source] + (r.kind === 'Excel' ? '' : '#page=' + r.page)"
            target="_blank"
            rel="noopener"
            >{{ r.kind === 'Excel' ? 'فتح ملف Excel' : 'فتح المصدر ص ' + r.page }}</a
          >
        </div>
        @if (rejected()) {
          <p>إعادة الاقتراح تضعه في قائمة المراجعة دون إضافته للشجرة.</p>
          <button
            class="primary"
            [disabled]="!!w.busy()"
            (click)="save(x, 'restore')"
          >
            إعادة للمراجعة
          </button>
        } @else {
          <label>طبيعة البند
            <select aria-label="طبيعة البند" [ngModel]="section()" (ngModelChange)="choose($event)"
              [disabled]="known(r) || !!w.busy()">
              <option value="">اختر مستحق أو مستقطع</option>
              <option value="الاستحقاقات">مستحق</option>
              <option value="الاستقطاعات">مستقطع</option>
            </select>
          </label>
          @if (!section()) {
            <p class="notice">القسم غير واضح في التقرير. راجع المصدر واختر طبيعة البند لتحديد مكانه في الشجرة.</p>
          } @else {
          @if (reference; as ref) {
            <p class="notice">الحساب المحاسبي المقترح · <bdi>{{ ref.account.code }}</bdi> · {{ ref.account.name }}
              <br>اسم البند بالدليل · {{ ref.rule.name }}
              @if (!ref.sameNature) { <br>تختلف طبيعة الاسم البديل. احتفظ بالأثر الرجعي أو المستبعد كبند مستقل. }
            </p>
          }
          @if (proposal) {
            <p class="notice">الربط المقترح · {{ proposal }}. راجعه قبل التأكيد.</p>
          }
          <div class="tabs">
            <button [class.selected]="!link" (click)="link = false">
              إضافة للشجرة
            </button>
            <button
              [class.selected]="link"
              [disabled]="!leaves().length"
              (click)="link = true"
            >
              ربط ببند موجود
            </button>
          </div>
          @if (link) {
            <label
              >البند المرجعي<select [(ngModel)]="target">
                <option value="">اختر بندًا</option>
                @for (p of leaves(); track p) {
                  <option [value]="p">
                    {{ p }} {{ w.rules().codes?.[p] || "" }}
                  </option>
                }
              </select></label
            >
          } @else {
            <label
              >الفرع الأب<select aria-label="الفرع الأب" [(ngModel)]="parent">
                @for (p of parents(); track p) {
                  <option [value]="p">{{ p === section() ? p + " · مباشرة بدون فرع" : p }}</option>
                }
              </select></label
            >
            @if (folder && parent === folder.path) {
              <p class="notice">فرع مقترح · {{ folder.reason }}. يمكنك تغييره قبل الحفظ.</p>
            }
            <div class="pair">
              <label
                >اسم البند<input maxlength="120" [(ngModel)]="name"
              /></label>
              <label
                >كود البند {{ r.code ? "" : "(اختياري)" }}<input
                  dir="ltr"
                  inputmode="numeric"
                  maxlength="32"
                  [(ngModel)]="code"
              /></label>
            </div>
            @if (duplicate()) {
              <p class="alert">
                الاسم موجود في هذا الفرع. راجع الربط ببند موجود أو عدّل الاسم أو
                الفرع.
              </p>
            }
            @if (sameCode().length) {
              <p class="notice">
                الكود مستخدم أيضًا في {{ sameCode().join("، ") }}. يمكنك إضافة
                بند مستقل بنفس الكود.
              </p>
            }
          }
          }
          <p>
            يُحفظ القرار لنفس الاسم والكود والقسم ونوع التقرير في الملفات
            القادمة. لن يتغير الملف الأصلي. يمكنك التراجع عن الرفض من
            «المرفوضة».
          </p>
          <div class="actions">
            <button
              class="primary"
              [disabled]="
                !!w.busy() || !section() ||
                (link
                  ? !target
                  : !name.trim() || (!!r.code && !code.trim()) || !parent || duplicate())
              "
              (click)="save(x, link ? 'link' : 'accept')"
            >
              {{ link ? "تأكيد الربط" : "قبول وإضافة" }}
            </button>
            <button
              class="danger"
              [disabled]="!!w.busy()"
              (click)="save(x, 'reject')"
            >
              رفض
            </button>
            <button (click)="close()">لاحقًا</button>
          </div>
        }
        @if (w.error()) {
          <div class="alert" role="alert">{{ w.error() }}</div>
        }
      </modal-box>
    }
  `,
  styles: [
    `
      .suggestion {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 15px 20px;
        margin-bottom: 18px;
        border-inline-start: 4px solid var(--accent);
        flex-wrap: wrap;
      }
      .suggestion p {
        margin: 0;
        font-size: 13px;
      }
      .suggestion .inline {
        margin-inline-start: auto;
        flex-wrap: wrap;
      }
      .notice a {
        display: block;
      }
      @media (max-width: 600px) {
        .suggestion .inline {
          margin: 0;
        }
        .suggestion button {
          padding: 8px;
        }
      }
    `,
  ],
})
export class Suggestions {
  w = inject(Workspace);
  section = signal("");
  proposal = "";
  reference: ReturnType<typeof referenceMatch> = null;
  folder: ReturnType<typeof suggestParent> = null;
  constructor() {
    effect(() => {
      const id = this.w.reviewUpload();
      if (!id || this.w.busy() || id !== this.w.batch()?.id) return;
      this.w.reviewUpload.set(null);
      untracked(() => {
        if (this.pending().length) this.start(false);
      });
    });
  }
  known(r: RuleRow) {
    return financialSections.includes(r.section);
  }
  predict = computed(() => predictor(this.w.rules()));
  linked = computed(() => (this.w.batch()?.inventory.rows ?? []).filter(r => this.w.rules().map[r.key]).length);
  suggested = computed(() => this.pending().filter(x => x.proposal).length);
  candidates = computed(() => {
    const rules = this.w.rules(),
      rejected = new Set(rules.rejected ?? []);
    return (this.w.batch()?.inventory.rows ?? [])
      .map((r, i) => ({ r, i, ignored: rejected.has(r.key), proposal: this.predict()(r) }))
      .filter((x) => !rules.map[x.r.key]);
  });
  pending = computed(() => this.candidates().filter((x) => !x.ignored).sort((a,b) => Number(!!b.proposal) - Number(!!a.proposal)));
  ignored = computed(() => this.candidates().filter((x) => x.ignored));
  rejected = signal(false);
  queue = computed(() => (this.rejected() ? this.ignored() : this.pending()));
  selected = signal<Candidate | null>(null);
  paths = computed(() => {
    const root = this.section();
    return this.w
      .rules()
      .nodes.filter((p) => p === root || p.startsWith(root + " / "));
  });
  leaves = computed(() =>
    this.paths().filter(
      (p) =>
        p !== this.section() &&
        !this.paths().some((n) => n.startsWith(p + " / ")),
    ),
  );
  parents = computed(() => {
    const rules = this.w.rules(),
      mapped = new Set([...Object.values(rules.map), ...Object.values(rules.ledger?.links ?? {})]);
    return this.paths().filter((p) => !mapped.has(p));
  });
  name = "";
  code = "";
  parent = "";
  target = "";
  link = false;
  duplicate() {
    return this.paths().includes(this.parent + " / " + this.name.trim());
  }
  sameCode() {
    return Object.entries(this.w.rules().codes ?? {})
      .filter(([, v]) => v === this.cleanCode())
      .map(([p]) => p.split(" / ").at(-1));
  }
  cleanCode() {
    return this.code
      .trim()
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
  }
  start(ignored: boolean) {
    this.rejected.set(ignored);
    this.pick(this.queue()[0]?.i);
  }
  close() {
    if (!this.w.busy()) {
      this.selected.set(null);
      this.w.error.set("");
    }
  }
  pick(i?: number) {
    const x = this.queue().find((v) => v.i === i);
    this.w.error.set("");
    this.selected.set(x ?? null);
    if (!x) return;
    const r = x.r;
    this.name = r.label;
    this.code = r.code;
    this.choose(this.known(r) ? r.section : "");
  }
  choose(section: string) {
    this.section.set(section);
    const row = { ...this.selected()!.r, section };
    this.reference = section ? referenceMatch(row,this.w.rules()) : null;
    if (!row.code) this.code = this.reference?.account.code ?? "";
    this.proposal = section ? this.predict()(row) : "";
    this.folder = section ? suggestParent(row, this.w.rules(), this.parents(), this.w.batch()!.inventory.rows) : null;
    this.parent = this.folder?.path ?? section;
    this.target = this.proposal;
    this.link = !!this.target;
  }
  async save(x: Candidate, action: "reject" | "restore" | "accept" | "link") {
    const pos = this.queue().findIndex((v) => v.i === x.i);
    const ok = await this.w.change(
      x.i,
      action === "link" ? this.target : this.parent,
      this.name,
      this.w.batch()!.id,
      action === "link" ? undefined : action,
      this.cleanCode(),
      action === "accept" || action === "link" ? this.section() : undefined,
    );
    if (ok) this.pick((this.queue()[pos] ?? this.queue()[0])?.i);
  }
}
