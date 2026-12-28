import { TreeBuilder } from "./tree-builder";
import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { LedgerRule, norm } from "./model";
import { Workspace } from "./workspace";
import { Modal } from "./ui";
import { predictor } from "./account-match";

@Component({
  selector: "ledger-view",
  imports: [FormsModule, Modal, TreeBuilder],
  template: `
    @if (ledger(); as d) {
      @if (building()) {
        <tree-builder (close)="building.set(false)" (review)="review($event)" />
      } @else {
      <div class="accounts">
        <section class="panel pad tree">
          <h2>الدليل المحاسبي</h2>
          <button class="tree-node" [class.selected]="!prefix()" (click)="filter('')">كل الحسابات · {{ d.accounts.length }}</button>
          @for (a of accounts(); track a.id) {
            <button class="tree-node" [class.selected]="prefix() === a.code"
              [style.padding-inline-start.px]="8 + a.depth * 9" (click)="filter(a.code)">
              <bdi>{{ a.code }}</bdi> {{ a.name }}
            </button>
          }
        </section>
        <section class="panel pad">
          <button class="primary" [disabled]="!!w.busy()" (click)="building.set(true)">بناء الشجرة دفعة واحدة</button>
          <h2>بنود التقارير والأسماء البديلة</h2>
          <p>مرجع محلي من FacultyMedicineHR · {{ d.rules.length }} بندًا · {{ aliases() }} اسمًا بديلًا</p>
          <div class="tabs">
            <button [class.selected]="!pending()" (click)="filter('')">الدليل</button>
            <button [class.selected]="pending()" (click)="filter('',true)">بلا حساب ({{ waiting() }})</button>
          </div>
          <input type="search" placeholder="ابحث بالاسم أو الكود أو الاسم البديل" aria-label="بحث في الدليل المحاسبي"
            [ngModel]="query()" (ngModelChange)="query.set($event)" />
          <p>{{ prefix() ? 'داخل ' + prefix() + ' · ' : '' }}عدد النتائج {{ results().length }}</p>
          <div class="ledger-list">
            @for (x of results(); track x.rule.id) {
              <article>
                <div>
                  <b>{{ x.rule.name }}</b> · {{ x.rule.section }}
                  <small>أوراكل <bdi>{{ x.rule.code || "غير مسجل" }}</bdi> · الحساب <bdi>{{ x.account?.code || "غير محدد" }}</bdi> {{ x.account?.name }}</small>
                  @if (x.rule.aliases.length) { <small>أسماء بديلة · {{ x.rule.aliases.join("، ") }}</small> }
                  @if (x.link) { <small>ربط معتمد بالدليل · {{ x.link }}</small> }
                  @else if (x.proposal) { <small>مقترح · {{ x.proposal }}</small> }
                </div>
                <button (click)="edit(x.rule,x.link || x.proposal)">{{ !x.account ? "تحديد حساب" : x.link ? "تعديل الربط" : "ربط ببند صرف" }}</button>
              </article>
            } @empty { <p>لا توجد نتائج. جرّب عرض كل الحسابات.</p> }
          </div>
        </section>
      </div>
      }
      @if (selected(); as r) {
        <modal-box [title]="r.name" (close)="selected.set(null)">
          <p>{{ r.section }} · كود أوراكل <bdi>{{ r.code || "غير مسجل" }}</bdi></p>
          @if (r.accountId == null) {
            <label>الحساب النهائي<select [(ngModel)]="accountId">
              <option [ngValue]="null">اختر حسابًا</option>
              @for (a of accounts(); track a.id) {
                @if (a.leaf) { <option [ngValue]="a.id">{{ a.code }} · {{ a.name }}</option> }
              }
            </select></label>
            <p>راجع الحساب قبل التأكيد. يُحفظ التعيين في دفتر فقط ويخرج البند من قائمة المراجعة.</p>
          } @else {
            <label>بند الصرف في دفتر<select [(ngModel)]="path">
              <option value="">دون ربط بالدليل</option>
              @for (p of leaves(); track p) { <option [value]="p">{{ p }} {{ w.rules().codes?.[p] }}</option> }
            </select></label>
            <p>يُستخدم اختيارك لاقتراح البند عند الرفع. تحتفظ قواعد الملفات المعتمدة بالأولوية.</p>
          }
          @if (w.error()) { <p class="alert">{{ w.error() }}</p> }
          <div class="actions">
            <button class="primary" [disabled]="!!w.busy() || (r.accountId == null && !accountId)" (click)="save(r)">حفظ في دفتر</button>
            <button (click)="selected.set(null)">إلغاء</button>
          </div>
        </modal-box>
      }
    }
  `,
  styles: [`
    .tree-node.selected {background:#e0f3ee}
    .ledger-list {max-height:59vh; overflow:auto}
    article {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:14px 0;border-bottom:1px solid #dae5e7}
    article div {flex:1 1 250px;overflow-wrap:anywhere}
    small {display:block;margin-top:5px;line-height:1.7}
    input {width:100%}
  `],
})
export class LedgerView {
  w = inject(Workspace);
  building = signal(false);
  ledger = computed(() => this.w.rules().ledger);
  prefix = signal("");
  query = signal("");
  pending = signal(false);
  selected = signal<LedgerRule|null>(null);
  path = "";
  accountId: number|null = null;
  accounts = computed(() => {
    const all = this.ledger()!.accounts;
    return all.map(a => ({...a, leaf: !all.some(b => b.parentId === a.id),
      depth: all.filter(b => a.code !== b.code && a.code.startsWith(b.code)).length}));
  });
  aliases = computed(() => this.ledger()!.rules.reduce((n,r) => n+r.aliases.length,0));
  waiting = computed(() => this.ledger()!.rules.filter(r => r.accountId == null).length);
  leaves = computed(() => this.w.rules().nodes.filter(p =>
    p.startsWith(this.selected()?.section + " / ") && !this.w.rules().nodes.some(n => n.startsWith(p+" / "))));
  entries = computed(() => {
    const d = this.ledger()!, predict = predictor(this.w.rules());
    return d.rules.map(rule => {
      const account = d.accounts.find(a => a.id === rule.accountId);
      const proposal = account ? predict({section: rule.section, code: rule.code ?? account.code,
        label: rule.name, key: "ledger-" + rule.id, kind:"ledger", source:"", page:0, count:1}) : "";
      return { rule, account, proposal, link:d.links[rule.id] };
    });
  });
  results = computed(() => this.entries().filter(({rule:r,account:a,link}) =>
    (this.pending() ? !a : a?.code.startsWith(this.prefix())) &&
    norm([r.name,r.code,r.section,...r.aliases,a?.code,a?.name,link].join(" ")).includes(norm(this.query()))));
  filter(code:string, pending=false) {
    this.prefix.set(code);
    this.pending.set(pending);
    this.query.set("");
  }
  review(id:number) {
    const rule = this.ledger()!.rules.find(r=>r.id===id);
    if (!rule) return;
    this.building.set(false);
    this.filter("");
    this.query.set(rule.name);
    this.edit(rule,"");
  }
  edit(rule:LedgerRule, path:string) {
    this.path = path;
    this.accountId = null;
    this.w.error.set("");
    this.selected.set(rule);
  }
  async save(rule:LedgerRule) {
    if (await this.w.change(-1,this.path,"",undefined,"ledger",undefined,undefined,rule.id,this.accountId ?? undefined))
      this.selected.set(null);
  }
}
