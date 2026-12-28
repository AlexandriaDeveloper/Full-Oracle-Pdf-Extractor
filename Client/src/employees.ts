import type { Catalog } from "./organization";
import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Workspace } from "./workspace";
import { norm, pageSize } from "./model";
import { Icon, Modal, Pager } from "./ui";

interface Identity {
  name: string;
  code: string;
  nid: string | null;
}
interface Entry {
  id: string | null;
  kind: string;
  category: string;
  contract: string | null;
  grade: string;
  department: string;
  departmentId: string | null;
  collegeId: string | null;
  college: string | null;
  jobGroup: string | null;
  effectiveDate: string;
  promotionDate: string | null;
  decisionNumber: string | null;
}
interface Employee {
  id: string;
  version: number;
  identity: Identity;
  history: Entry[];
}
interface Row {
  employee: Employee;
  current: Entry | null;
}
function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function blank(): Entry {
  return {
    id: null,
    kind: "position",
    category: "",
    contract: null,
    grade: "",
    department: "",
    departmentId: null,
    collegeId: null,
    college: null,
    jobGroup: null,
    effectiveDate: "",
    promotionDate: null,
    decisionNumber: "",
  };
}
@Component({
  selector: "employee-directory",
  imports: [FormsModule, Modal, Icon, Pager],
  template: `
    <div class="heading">
      <div>
        <h1>ملفات الموظفين</h1>
        <p>
          اعرض الكلية والقسم والدرجة حسب تاريخ بدء التنفيذ، وراجع الترقيات
          السابقة والقادمة.
        </p>
      </div>
      <button class="primary" [disabled]="!loaded()" (click)="create()">
        <ico name="Plus" />موظف جديد
      </button>
    </div>
    <section class="panel">
      <div class="tools">
        <label
          >الحالة الوظيفية في<input
            aria-label="الحالة الوظيفية في"
            type="date"
            [ngModel]="date()"
            (ngModelChange)="changeDate($event)"
        /></label>
        <button (click)="changeDate(now)">اليوم</button>
        <label class="search"
          ><ico name="Search" /><input
            aria-label="بحث الموظفين"
            placeholder="الاسم، الكود، الرقم القومي، الكلية، القسم أو الدرجة"
            [ngModel]="query()"
            (ngModelChange)="query.set($event); page.set(0)"
        /></label>
        <select
          aria-label="الفئة الوظيفية"
          [ngModel]="filter()"
          (ngModelChange)="filter.set($event); page.set(0)"
        >
          <option value="">كل الفئات</option>
          <option value="faculty">هيئة التدريس ومعاونوهم</option>
          <option value="permanent">موظف مثبت</option>
          <option value="reward">مكافأة شاملة</option>
        </select>
      </div>
      @if (loaded()) {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الموظف والكود</th>
                <th>الكلية والقسم</th>
                <th>الفئة</th>
                <th>الدرجة</th>
                <th>بدء التنفيذ</th>
                <th>الترقيات</th>
                <th>الملف</th>
              </tr>
            </thead>
            <tbody>
              @for (
                row of filtered().slice(page() * size, (page() + 1) * size);
                track row.employee.id
              ) {
                @let e = row.employee;@let c = row.current;
                <tr>
                  <td>
                    <button class="text link" (click)="show(e)">
                      {{ e.identity.name }}</button><small>{{
                      e.identity.code
                    }}</small>
                  </td>
                  <td>
                    {{ c?.college || "—"
                    }}<small>{{ c?.department || "—" }}</small>
                  </td>
                  <td>{{ category(c) }}</td>
                  <td>{{ c?.grade || "—" }}</td>
                  <td>
                    <bdi>{{ fmt(c?.effectiveDate) }}</bdi>
                  </td>
                  <td>{{ promotions(e) }}</td>
                  <td><button (click)="show(e)">السجل الوظيفي</button></td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty">
                    {{
                      rows().length
                        ? "لا توجد نتائج مطابقة"
                        : "لم يُسجّل موظفون بعد. أضف موظفًا هنا أو افتح ملفه من تفاصيل الصرف."
                    }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <pager [count]="filtered().length" [(page)]="page" />
      } @else if (!w.busy()) {
        <button (click)="load()">إعادة المحاولة</button>
      }
    </section>
    @if (mode()) {
      <modal-box [title]="title()" (close)="close()">
        @if (mode() === "history" && active(); as person) {
          <div class="tools">
            <b>الكود</b><bdi>{{ person.identity.code }}</bdi
            ><b>الرقم القومي</b><bdi>{{ person.identity.nid || "—" }}</bdi>
            <button (click)="editIdentity()">
              <ico name="Pencil" />تعديل الهوية
            </button>
          </div>
          <div class="notice">
            الحالة في <bdi>{{ fmt(date()) }}</bdi> · {{ category(current()) }} ·
            {{ current()?.college || "—" }} ·
            {{ current()?.department || "—" }} · {{ current()?.grade || "—" }}
          </div>
          <div class="actions">
            <button class="primary" (click)="movement('promotion')">
              <ico name="Plus" />تسجيل ترقية
            </button>
            <button (click)="movement('change')">نقل أو تغيير تعيين</button
            ><button (click)="movement('position')">تسجيل وضع سابق</button>
          </div>
          <h3>الحركات حسب بدء التنفيذ</h3>
          @for (item of person.history; track item.id) {
            <section
              class="movement"
              [class.chosen]="item.id === current()?.id"
            >
              <div class="inline">
                <b>{{ kinds[item.kind] }} · {{ item.grade }}</b>
                @if (item.id === current()?.id) {
                  <span class="tag">الساري في التاريخ المختار</span>
                }
                @if (item.effectiveDate > now) {
                  <span class="tag warn">تنفيذ مستقبلي</span>
                }
                <button (click)="movement(item.kind, item)">
                  تعديل الحركة
                </button>
              </div>
              <p>
                {{ item.college || "كلية غير محددة" }} · {{ item.department }} ·
                {{ category(item) }} {{ item.jobGroup || "" }}
              </p>
              <div class="inline">
                @if (item.promotionDate) {
                  <span
                    >تاريخ الترقية
                    <bdi>{{ fmt(item.promotionDate) }}</bdi></span
                  >
                }
                <span
                  >بدء التنفيذ <bdi>{{ fmt(item.effectiveDate) }}</bdi></span
                >
                @if (item.decisionNumber) {
                  <span
                    >رقم القرار <bdi>{{ item.decisionNumber }}</bdi></span
                  >
                }
              </div>
            </section>
          }
        } @else {
          <form (ngSubmit)="save()" ngNativeValidate>
            @if (mode() !== "entry") {
              <h3>بيانات الموظف</h3>
              <div class="pair">
                <label
                  >اسم الموظف<input
                    name="employee"
                    required
                    maxlength="160"
                    [(ngModel)]="identity.name"
                /></label>
                <label
                  >كود الموظف<input
                    name="code"
                    required
                    dir="ltr"
                    maxlength="32"
                    [(ngModel)]="identity.code"
                /></label>
                <label
                  >الرقم القومي<input
                    name="nid"
                    required
                    dir="ltr"
                    inputmode="numeric"
                    maxlength="14"
                    pattern="[0-9٠-٩]{14}"
                    [(ngModel)]="identity.nid"
                /></label>
              </div>
            }
            @if (mode() !== "identity") {
              <div class="pair">
                <label
                  >نوع الحركة<select
                    name="kind"
                    [(ngModel)]="entry.kind"
                    (ngModelChange)="entry.promotionDate = null"
                  >
                    <option value="position">وضع وظيفي</option>
                    <option value="promotion">ترقية</option>
                    <option value="change">نقل أو تغيير تعيين</option>
                  </select></label
                >
                <label
                  >الكلية<select
                    name="college"
                    required
                    [(ngModel)]="entry.collegeId"
                    (ngModelChange)="entry.departmentId = null"
                  >
                    <option [ngValue]="null">اختر الكلية</option>
                    @for (c of catalog()?.colleges; track c.id) {
                      <option [value]="c.id">{{ c.name }}</option>
                    }
                  </select></label
                >
                <label
                  >القسم<select
                    name="department"
                    required
                    [(ngModel)]="entry.departmentId"
                  >
                    <option [ngValue]="null">اختر القسم</option>
                    @for (d of departments(); track d.id) {
                      <option [value]="d.id">{{ d.name }}</option>
                    }
                  </select></label
                >
                @if (!catalog()?.colleges?.length) {
                  <p class="notice">
                    سجّل الكلية والقسم من صفحتي الكليات والأقسام أولًا.
                  </p>
                } @else if (entry.collegeId && !departments().length) {
                  <p class="notice">
                    أضف قسمًا لهذه الكلية من صفحة الأقسام أولًا.
                  </p>
                }
                <label
                  >الفئة<select
                    name="category"
                    required
                    [(ngModel)]="entry.category"
                    (ngModelChange)="
                      entry.grade = '';
                      entry.contract = null;
                      entry.jobGroup = null
                    "
                  >
                    <option value="">اختر الفئة</option>
                    <option value="faculty">
                      عضو هيئة تدريس أو هيئة معاونة
                    </option>
                    <option value="staff">موظف</option>
                  </select></label
                >
                @if (entry.category === "staff") {
                  <label
                    >نوع التعيين<select
                      name="contract"
                      required
                      [(ngModel)]="entry.contract"
                    >
                      <option [ngValue]="null">اختر نوع التعيين</option>
                      <option value="permanent">مثبت</option>
                      <option value="reward">مكافأة شاملة</option>
                    </select></label
                  >
                }
                @if (entry.category === "staff") {
                  <label
                    >المجموعة الوظيفية<select
                      name="jobGroup"
                      required
                      [(ngModel)]="entry.jobGroup"
                      (ngModelChange)="entry.grade = ''"
                    >
                      <option [ngValue]="null">اختر المجموعة</option>
                      @for (group of catalog()?.groups; track group.name) {
                        <option [value]="group.name">{{ group.name }}</option>
                      }
                    </select></label
                  >
                }
                <label
                  >{{
                    entry.category === "faculty"
                      ? "الدرجة الأكاديمية"
                      : "المستوى الوظيفي"
                  }}<select name="grade" required [(ngModel)]="entry.grade">
                    <option value="">
                      {{
                        entry.category === "staff" && !entry.jobGroup
                          ? "اختر المجموعة أولًا"
                          : "اختر الدرجة"
                      }}
                    </option>
                    @for (g of grades(); track g) {
                      <option [value]="g">{{ g }}</option>
                    }
                  </select></label
                >
              </div>
              <div class="pair">
                @if (entry.kind === "promotion") {
                  <label
                    >تاريخ الترقية<input
                      name="promotion"
                      type="date"
                      required
                      [(ngModel)]="entry.promotionDate"
                  /></label>
                }
                <label
                  >تاريخ بدء التنفيذ<input
                    name="effective"
                    type="date"
                    required
                    [(ngModel)]="entry.effectiveDate"
                /></label>
                <label
                  >رقم القرار (اختياري)<input
                    name="decision"
                    maxlength="80"
                    [(ngModel)]="entry.decisionNumber"
                /></label>
              </div>
              <p class="notice">
                سجّل القسم والدرجة بعد الحركة. يبدأ تطبيق الوضع الوظيفي في تاريخ
                التنفيذ. يمكن تسجيل أثر رجعي أو تنفيذ مستقبلي دون تغيير الصرفيات
                المحفوظة.
              </p>
            }
            @if (w.error()) {
              <div class="alert" role="alert">{{ w.error() }}</div>
            }
            <div class="actions">
              <button type="submit" class="primary" [disabled]="!!w.busy()">
                <ico name="Save" />حفظ</button
              ><button type="button" (click)="cancel()">إلغاء</button>
            </div>
          </form>
        }
      </modal-box>
    }
  `,
  styles: [
    `
      .tools {
        align-items: end;
      }
      .inline {
        flex-wrap: wrap;
      }
      .inline button {
        margin-inline-start: auto;
      }
      .movement {
        margin-top: 12px;
        border: 1px solid var(--line);
        border-radius: 12px;
        padding: 14px;
      }
      .movement.chosen {
        border-inline-start: 4px solid var(--accent);
        background: #f5fcfb;
      }
      .movement span {
        font-size: 13px;
      }
      .movement bdi {
        font-weight: 750;
      }
      form .pair {
        margin: 4px 0;
        gap: 0 16px;
      }
    `,
  ],
})
export class EmployeeDirectory {
  w = inject(Workspace);
  now = today();
  date = signal(this.now);
  rows = signal<Row[]>([]);
  loaded = signal(false);
  query = signal("");
  filter = signal("");
  page = signal(0);
  size = pageSize;
  mode = signal<"" | "create" | "entry" | "identity" | "history">("");
  active = signal<Employee | null>(null);
  current = computed(
    () =>
      this.rows().find((r) => r.employee.id === this.active()?.id)?.current ??
      null,
  );
  identity: Identity = { name: "", code: "", nid: null };
  entry = blank();
  kinds: Record<string, string> = {
    position: "وضع وظيفي",
    promotion: "ترقية",
    change: "تغيير وظيفي",
  };
  catalog = signal<Catalog | null>(null);
  departments() {
    return (
      this.catalog()?.departments.filter(
        (d) => d.collegeId === this.entry.collegeId,
      ) ?? []
    );
  }
  filtered = computed(() => {
    const q = norm(this.query()),
      k = this.filter();
    return this.rows().filter(
      ({ employee: e, current: c }) =>
        (!k || k === c?.category || k === c?.contract) &&
        norm(
          [
            e.identity.name,
            e.identity.code,
            e.identity.nid,
            c?.department,
            c?.college,
            c?.jobGroup,
            c?.grade,
          ].join(" "),
        ).includes(q),
    );
  });
  grades() {
    const catalog = this.catalog();
    return this.entry.category === "faculty"
      ? (catalog?.faculty ?? [])
      : (catalog?.groups.find((g) => g.name === this.entry.jobGroup)?.grades ??
          []);
  }
  category(c: Entry | null) {
    return !c
      ? "لا توجد حركة سارية"
      : c.category === "faculty"
        ? "هيئة تدريس ومعاونوهم"
        : c.contract === "permanent"
          ? "موظف مثبت"
          : "موظف مكافأة شاملة";
  }
  promotions(e: Employee) {
    return e.history.filter((x) => x.kind === "promotion").length;
  }
  fmt(d?: string | null) {
    return d ? d.split("-").reverse().join("/") : "—";
  }
  title() {
    return this.mode() === "create"
      ? "موظف جديد"
      : this.mode() === "entry"
        ? this.kinds[this.entry.kind] + " · " + this.active()?.identity.name
        : this.active()?.identity.name || "الهوية";
  }
  ngOnInit() {
    void this.load();
  }
  async load(date = this.date()) {
    const ok = await this.w.run("تحميل ملفات الموظفين", async () => {
      if (!this.catalog())
        this.catalog.set(await this.w.request<Catalog>("/organization"));
      const rows = await this.w.request<Row[]>("/employees?date=" + date);
      this.rows.set(rows);
      this.loaded.set(true);
      this.date.set(date);
      this.page.set(0);
    });
    const seed = this.w.employeeSeed;
    if (ok && seed) {
      this.w.employeeSeed = null;
      const matches = this.rows().filter(
        ({ employee: e }) =>
          (!!seed.code && e.identity.code === seed.code) ||
          (!!seed.nid && e.identity.nid === seed.nid),
      );
      if (!matches.length) {
        this.create();
        this.identity = { ...seed };
      } else if (
        matches.length === 1 &&
        (!seed.nid ||
          !matches[0].employee.identity.nid ||
          seed.nid === matches[0].employee.identity.nid) &&
        (!seed.code || matches[0].employee.identity.code === seed.code) &&
        norm(seed.name) === norm(matches[0].employee.identity.name)
      )
        this.show(matches[0].employee);
      else
        this.w.error.set(
          "بيانات الصرف تختلف عن هوية مسجلة. ابحث بالكود والرقم القومي وراجع الملف قبل التعديل.",
        );
    }
  }
  changeDate(date: string) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date > "0000-12-31")
      void this.load(date);
  }
  create() {
    this.active.set(null);
    this.identity = { name: "", code: "", nid: null };
    this.entry = blank();
    this.mode.set("create");
    this.w.error.set("");
  }
  show(e: Employee) {
    this.active.set(e);
    this.mode.set("history");
    this.w.error.set("");
  }
  editIdentity() {
    this.identity = { ...this.active()!.identity };
    this.mode.set("identity");
  }
  movement(kind: string, existing?: Entry) {
    const base = this.current();
    this.entry = existing
      ? { ...existing }
      : {
          ...blank(),
          kind,
          category: base?.category ?? "",
          contract: base?.contract ?? null,
          department: base?.department ?? "",
          collegeId: base?.collegeId ?? null,
          departmentId: base?.departmentId ?? null,
          jobGroup: base?.jobGroup ?? null,
          grade: kind === "change" ? (base?.grade ?? "") : "",
        };
    this.mode.set("entry");
  }
  close() {
    if (!this.w.busy()) {
      this.mode.set("");
      this.active.set(null);
      this.w.error.set("");
    }
  }
  cancel() {
    if (this.active()) this.show(this.active()!);
    else this.close();
  }
  async save() {
    const e = this.active();
    const body = {
      id: e?.id ?? null,
      version: e?.version ?? 0,
      identity: this.mode() === "entry" ? null : this.identity,
      entry: this.mode() === "identity" ? null : this.entry,
    };
    await this.w.run("حفظ الملف الوظيفي", async () => {
      const saved = await this.w.request<Employee>("/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      this.show(saved);
      this.rows.set(
        await this.w.request<Row[]>("/employees?date=" + this.date()),
      );
      this.query.set("");
      this.filter.set("");
      this.page.set(0);
      this.w.notify("تم حفظ الملف الوظيفي");
    });
  }
}
