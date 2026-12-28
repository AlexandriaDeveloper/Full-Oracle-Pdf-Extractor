import { Component, computed, inject, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { norm, Rules } from "./model";

interface Proposal {
  id:number; code:string; name:string; section:string; target:string|null;
  parent:string; review:boolean; reason:string; checked:boolean;
}
interface Preview { version:number; proposals:Proposal[] }

@Component({
  selector:"tree-builder",
  imports:[FormsModule],
  template:`
    <section class="panel pad">
      <div class="inline">
        <h2>بناء شجرة الصرف من الدليل</h2>
        <button (click)="close.emit()" [disabled]="!!w.busy()">العودة للدليل</button>
      </div>
      @if (w.error()) { <p class="alert" role="alert">{{w.error()}}</p> }
      @if (plan(); as d) {
        <p>نقارن الاسم والكود وطبيعة البند بروابط الملفات المعتمدة. البنود بلا حساب تظل في قائمة «بلا حساب».</p>
        @if (!d.proposals.length) { <p>كل البنود ذات الحساب المحدد مرتبطة.</p> }
        @else {
          @if (!confirming()) {
            <div class="tabs">
              @for (name of labels; track name; let i = $index) {
                <button [class.selected]="tab()===i" (click)="tab.set(i); search.set('')">{{name}} ({{groups()[i].length}})</button>
              }
            </div>
            <input type="search" placeholder="بحث بالاسم أو الكود أو الفرع" aria-label="بحث في معاينة الشجرة"
              [ngModel]="search()" (ngModelChange)="search.set($event)">
            @if (tab() !== 2 && visible().length) {
              <div class="inline">
                <button (click)="select(true)">تحديد الظاهر ({{visible().length}})</button>
                <button (click)="select(false)">إلغاء تحديد الظاهر</button>
              </div>
            }
          } @else {
            <h3>مراجعة التغييرات قبل الحفظ</h3>
            <p class="notice">سيُحفظ المحدد في الدليل وشجرة الصرف. لا تتغيّر الاستمارات أو روابط الملفات السابقة.</p>
          }
          @if (tab()===2 && chosen().length && !confirming()) { <p>أكمل حفظ المحدد أو ألغِ اختياره قبل الانتقال للمراجعة الفردية.</p> }
          <div class="summary">
            <b aria-live="polite">المحدد في كل القوائم · {{count(true)}} ربط · {{count(false)}} إضافة</b>
            @if (confirming()) {
              <button [disabled]="!!w.busy()" (click)="confirming.set(false)">تعديل الاختيار</button>
              <button class="primary" [disabled]="!!w.busy()" (click)="save()">تأكيد وحفظ الدفعة</button>
            } @else {
              <button class="primary" [disabled]="!chosen().length" (click)="confirming.set(true)">مراجعة المحدد ({{chosen().length}})</button>
            }
          </div>
          <div class="choices">
            @for (p of confirming() ? chosen() : visible(); track p.id) {
              <article>
                <label>
                  @if (!confirming() && !p.review) {
                    <input type="checkbox" [(ngModel)]="p.checked">
                  }
                  <span>{{p.name}} · <bdi>{{p.code}}</bdi> · {{p.section}}</span>
                </label>
                @if (p.review) { <span>{{p.reason}} <button (click)="review.emit(p.id)" [disabled]="chosen().length>0">فتح في الدليل</button></span> }
                @else if (p.target) { <span>ربط بالموجود · {{p.target}}</span> }
                @else if (confirming()) { <span>إضافة · {{p.parent}} / {{p.name}}</span> }
                @else {
                  <select [(ngModel)]="p.parent" [attr.aria-label]="'الفرع الأب لبند ' + p.name">
                    @for (path of parents(); track path) {
                      @if (path === p.section || path.startsWith(p.section+' / ')) {
                        <option [value]="path">{{path}}</option>
                      }
                    }
                  </select>
                }
              </article>
            } @empty { <p>لا توجد بنود في هذه القائمة.</p> }
          </div>
        }
      }
    </section>
  `,
  styles:[`
    .summary,article {display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0}
    .summary {border-bottom:2px solid #dce7ec}
    .summary b {margin-inline-end:auto}
    .choices {max-height:52vh;overflow:auto}
    article {border-bottom:1px solid #dce7ec}
    article > * {flex:1 1 280px;min-width:0;overflow-wrap:anywhere}
    article label {display:flex;align-items:center;gap:10px;margin:0}
    article label input[type=checkbox] {width:18px;height:18px;flex-shrink:0;margin:0;accent-color:var(--accent)}
    input[type=search] {width:100%;margin-bottom:10px}
    .tabs,.inline {flex-wrap:wrap}
    select {max-width:100%}
  `]
})
export class TreeBuilder {
  w=inject(Workspace);
  close=output<void>();
  review=output<number>();
  labels=["ربط مطابق","إضافة مقترحة","مراجعة فردية"];
  plan=signal<Preview|null>(null);
  confirming=signal(false);
  search=signal("");
  tab=signal(0);
  parents=computed(()=>this.w.rules().nodes.filter(p=>this.w.rules().nodes.some(n=>n.startsWith(p+" / "))));
  groups=computed(()=>{
    const rows=this.plan()?.proposals??[];
    return [rows.filter(p=>!p.review && p.target),rows.filter(p=>!p.review && !p.target),rows.filter(p=>p.review)];
  });
  visible=computed(()=>this.groups()[this.tab()].filter(p=>norm([p.code,p.name,p.section,p.target,p.parent].join(" ")).includes(norm(this.search()))));
  chosen(){ return this.plan()?.proposals.filter(p=>p.checked && !p.review)??[]; }
  count(existing:boolean){ return this.chosen().filter(p=>!!p.target===existing).length; }
  select(value:boolean){ for(const p of this.visible()) if(!p.review) p.checked=value; }
  ngOnInit(){
    this.w.run("إعداد معاينة الشجرة",async()=>{
      const plan=await this.w.request<Preview>("/ledger/preview");
      if(plan.version!==this.w.rules().version) throw Error("تغير الدليل. حدّث الصفحة لفتح المعاينة.");
      this.plan.set(plan);
      this.tab.set(Math.max(0,this.groups().findIndex(group=>group.length>0)));
    });
  }
  async save(){
    const choices=this.chosen().map(p=>({id:p.id,parent:p.target?null:p.parent}));
    const ok=await this.w.run("حفظ الدفعة",async()=>{
      const rules=await this.w.request<Rules>("/ledger/build",{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({version:this.plan()!.version,choices})});
      this.w.rules.set(rules);
      this.w.notify("تم حفظ "+choices.length+" بندًا في الدليل");
    });
    if(ok) this.close.emit();
  }
}
