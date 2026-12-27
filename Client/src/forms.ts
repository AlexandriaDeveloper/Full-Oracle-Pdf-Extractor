import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { FormInfo, norm, pageSize, viewDate } from "./model";
import { Icon, Modal, Pager } from "./ui";
import { Workspace, UploadRole } from "./workspace";
export type Manage = { form: FormInfo; action: string };

@Component({
  selector: "form-list",
  imports: [FormsModule, Icon, Pager],
  template: `
    <div class="heading">
      <div>
        <h1>{{ trash() ? "المحذوفات" : "سجل الاستمارات" }}</h1>
        <p>
          {{
            trash()
              ? "استرجع استمارة أو احذفها نهائيًا مع مرفقاتها."
              : "راجع الصرفيات المحفوظة وافتح مستنداتها الأصلية."
          }}
        </p>
      </div>
      @if (!trash()) {
        <button class="primary" (click)="w.go('upload')">
          <ico name="Plus" />استمارة جديدة
        </button>
      }
    </div>
    @if (!trash()) {
      <div class="stats">
        @for (stat of stats(); track stat.label) {
          <article>
            <div class="symbol" [class]="stat.color">
              <ico [name]="stat.icon" />
            </div>
            <div>
              {{ stat.label
              }}<strong>{{ stat.value.toLocaleString("en") }}</strong>
            </div>
          </article>
        }
      </div>
    }
    <section class="panel">
      <div class="tools">
        <label class="search"
          ><ico name="Search" /><input
            aria-label="بحث في الاستمارات"
            placeholder="ابحث بالاسم أو المراجع أو الملف"
            [ngModel]="q()"
            (ngModelChange)="q.set($event); page.set(0)"
        /></label>
        <select
          aria-label="ترتيب الاستمارات"
          [ngModel]="sort()"
          (ngModelChange)="sort.set($event); page.set(0)"
        >
          <option value="latest">الأحدث تعديلًا</option>
          <option value="name">الاسم أبجديًا</option>
          <option value="count">الأكثر صرفيات</option>
        </select>
      </div>
      @if (rows().length) {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>اسم الاستمارة</th>
                <th>المراجع</th>
                <th>الصرفيات</th>
                <th>المرفقات</th>
                <th>آخر تعديل</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              @for (
                f of rows().slice(page() * size, (page() + 1) * size);
                track f.id
              ) {
                <tr>
                  <td>
                    <div class="inline">
                      <div class="symbol sm"><ico name="FileText" /></div>
                      @if (trash()) {
                        <b>{{ f.name }}</b>
                      } @else {
                        <button class="text link" (click)="w.open(f.id)">
                          {{ f.name }}
                        </button>
                      }
                    </div>
                  </td>
                  <td>{{ f.reviewer }}</td>
                  <td>
                    <bdi>{{ f.count }}</bdi>
                  </td>
                  <td>
                    <span class="tag neutral"
                      ><ico name="Paperclip" />{{ f.files.length }}</span
                    >
                  </td>
                  <td>{{ date(f.updated) }}</td>
                  <td>
                    <div class="inline">
                      @if (trash()) {
                        <button
                          (click)="manage.emit({ form: f, action: 'restore' })"
                        >
                          <ico name="RotateCcw" />استعادة
                        </button>
                        <button
                          class="danger"
                          (click)="manage.emit({ form: f, action: 'purge' })"
                        >
                          حذف نهائي
                        </button>
                      } @else {
                        <button class="open-row" (click)="w.open(f.id)">
                          فتح<ico name="ArrowLeft" />
                        </button>
                        <button
                          class="ghost"
                          title="تعديل بيانات الاستمارة"
                          aria-label="تعديل بيانات الاستمارة"
                          (click)="manage.emit({ form: f, action: 'rename' })"
                        >
                          <ico name="Pencil" />
                        </button>
                        <button
                          class="ghost danger"
                          title="حذف الاستمارة"
                          aria-label="حذف الاستمارة"
                          (click)="manage.emit({ form: f, action: 'trash' })"
                        >
                          <ico name="Trash2" />
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <pager [(page)]="page" [count]="rows().length" />
      } @else {
        <div class="empty">
          <ico name="Inbox" />
          <h3>
            {{
              q()
                ? "لم نجد نتيجة مطابقة"
                : trash()
                  ? "لا توجد استمارات محذوفة"
                  : "لا توجد استمارات محفوظة بعد"
            }}
          </h3>
          @if (!q() && !trash()) {
            <button (click)="w.go('upload')">ابدأ برفع ملفات الصرف</button>
          }
        </div>
      }
    </section>
  `,
})
export class Archive {
  w = inject(Workspace);
  trash = input(false);
  manage = output<Manage>();
  date = viewDate;
  size = pageSize;
  q = signal("");
  page = signal(0);
  sort = signal("latest");
  all = computed(() =>
    this.w.saved().filter((f) => f.deleted === this.trash()),
  );
  stats = computed(() => [
    {
      icon: "Files",
      label: "الاستمارات المحفوظة",
      color: "mint",
      value: this.all().length,
    },
    {
      icon: "Wallet",
      label: "عدد الصرفيات",
      color: "blue",
      value: this.all().reduce((s, x) => s + x.count, 0),
    },
    {
      icon: "Paperclip",
      label: "الملفات المرفقة",
      color: "amber",
      value: this.all().reduce((s, x) => s + x.files.length, 0),
    },
  ]);
  rows = computed(() => {
    const q = norm(this.q()),
      rows = this.all().filter((f) =>
        norm([f.name, f.reviewer, ...f.files].join(" ")).includes(q),
      );
    return this.sort() === "latest"
      ? rows
      : rows.sort((a, b) =>
          this.sort() === "name"
            ? a.name.localeCompare(b.name, "ar")
            : b.count - a.count,
        );
  });
}

@Component({
  selector: "upload-form",
  imports: [FormsModule, Icon],
  template: ` <div class="heading">
      <div>
        <h1>استمارة جديدة</h1>
        <p>اختار ملفًا شاملًا أو أضف مستندات الصرف المنفصلة.</p>
      </div>
    </div>
    <div class="upload-layout">
      <section class="panel pad">
        <h2>بيانات الاستمارة</h2>
        <div class="pair">
          <label
            >اسم الاستمارة<input
              placeholder="مثل صرفية ديسمبر"
              maxlength="160"
              [(ngModel)]="w.name"
          /></label>
          <label
            >اسم المراجع<input
              placeholder="اسم المراجع المسؤول"
              maxlength="160"
              [(ngModel)]="w.reviewer"
          /></label>
        </div>
        <h2>ملفات الصرف</h2>
        <p>كل خانة اختيارية. أضف ملفًا واحدًا على الأقل غير الكافر.</p>
        <div class="slots">
          @for (slot of slots; track slot.role) {
            <div class="slot">
              <input
                #picker
                type="file"
                hidden
                multiple
                [attr.aria-label]="slot.title"
                [accept]="slot.role === 'cover' ? '.pdf' : '.pdf,.xlsx'"
                (change)="w.add(picker.files, slot.role); picker.value = ''"
              />
              <button
                class="drop"
                [attr.aria-label]="'إضافة ' + slot.title"
                (click)="picker.click()"
                (dragover)="$event.preventDefault(); drag = slot.role"
                (dragleave)="drag = null"
                [class.hover]="drag === slot.role"
                (drop)="drop($event, slot.role)"
              >
                <ico [name]="slot.icon" /><b>{{ slot.title }}</b
                ><small>{{ slot.hint }}</small>
                <span><ico name="Plus" />اختيار أو سحب الملفات</span>
              </button>
              @for (entry of w.attachments(); track entry.file) {
                @if (entry.role === slot.role) {
                  <div class="file-line">
                    <div>
                      <bdi>{{ entry.file.name }}</bdi
                      ><small dir="ltr"
                        >{{ (entry.file.size / 1048576).toFixed(2) }} MB</small
                      >
                    </div>
                    <button
                      class="ghost danger"
                      [attr.aria-label]="'إزالة ' + entry.file.name"
                      (click)="w.remove(entry.file)"
                    >
                      <ico name="X" />
                    </button>
                  </div>
                }
              }
            </div>
          }
        </div>
        <div aria-live="polite">
          @if (w.files().length) {
            @if (w.canAnalyze()) {
              <p class="tag">
                <ico name="Check" />الملفات المختارة · {{ w.files().length }}
              </p>
            } @else {
              <p class="alert">
                الكافر وحده لا يكفي. أضف كشف صرف أو بيانًا فرديًا أو ملفًا شاملًا.
              </p>
            }
          }
        </div>
        <div class="actions">
          <button
            class="primary"
            (click)="w.analyze(true)"
            [disabled]="!w.canAnalyze()"
          >
            <ico name="Save" />حفظ وتحليل</button
          ><button (click)="w.analyze(false)" [disabled]="!w.canAnalyze()">
            تحليل فقط</button
          ><button class="text" (click)="w.reset()">مسح الاختيارات</button>
        </div>
      </section>
      <section class="panel pad tips">
        <div class="symbol blue"><ico name="ShieldCheck" /></div>
        <h2>قبل التحليل</h2>
        <p>
          لو الكافر داخل الملف الشامل، مش محتاج ترفعه تاني. لو منفصل، ضيفه في
          خانة الكافر مع ملف الصرف.
        </p>
        <h3>الملفات المقبولة</h3>
        <p>
          PDF وExcel بصيغة XLSX. الكافر المنفصل بصيغة PDF. حتى 20 ملفًا بإجمالي
          25 ميجابايت.
        </p>
        <h3>حفظ وتحليل</h3>
        <p>
          يتطلب اسم الاستمارة والمراجع. تظل المرفقات والنتائج في السجل على هذا
          الجهاز.
        </p>
        <h3>تحليل فقط</h3>
        <p>
          لمعاينة النتائج وتحديد أعمدة Excel قبل الحفظ. لا تُضاف الاستمارة إلى
          السجل.
        </p>
      </section>
    </div>`,
  styles: [
    `
      .slots {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin: 16px 0;
      }
      .slot {
        min-width: 0;
      }
      .drop {
        margin: 0;
        padding: 16px 8px;
        gap: 4px;
        height: 148px;
      }
      .drop > ico,
      .drop span {
        color: var(--accent);
      }
      .drop span {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
      }
      .drop > * {
        pointer-events: none;
      }
      .slot:last-child .drop {
        border-color: #b9cae5;
        background: #f6f9ff;
      }
      .slot:last-child .drop.hover {
        background: #e4edff;
      }
      .file-line {
        padding: 8px;
        font-size: 13px;
      }
      .file-line div {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      @media (max-width: 560px) {
        .slots {
          grid-template-columns: 1fr;
        }
        .drop {
          height: auto;
          padding: 10px;
        }
      }
    `,
  ],
})
export class Upload {
  w = inject(Workspace);
  slots = [
    {
      role: "combined",
      title: "ملف شامل",
      hint: "الصرف والكافر في نفس الملف",
      icon: "Layers3",
    },
    {
      role: "statement",
      title: "كشف صرف مجمّع",
      hint: "صرفيات الموظفين في كشف واحد",
      icon: "FileSpreadsheet",
    },
    {
      role: "detail",
      title: "بيان تفصيلي",
      hint: "بنود الصرف لكل موظف",
      icon: "FileText",
    },
    {
      role: "cover",
      title: "كافر منفصل",
      hint: "صفحات إجماليات الصرف فقط",
      icon: "FolderOpen",
    },
  ] as const;
  drag: UploadRole | null = null;
  drop(e: DragEvent, role: UploadRole) {
    e.preventDefault();
    this.drag = null;
    this.w.add(e.dataTransfer?.files ?? null, role);
  }
}

@Component({
  selector: "form-actions",
  imports: [Modal, FormsModule],
  template: `
    @if (form(); as f) {
      <modal-box [title]="labels[action]" (close)="form.set(null)">
        <form (ngSubmit)="apply(f)">
          @if (action === "rename") {
            <label
              >اسم الاستمارة<input
                name="name"
                [(ngModel)]="name"
                required
                maxlength="160"
            /></label>
            <label
              >اسم المراجع<input
                name="reviewer"
                [(ngModel)]="reviewer"
                required
                maxlength="160"
            /></label>
          } @else {
            <h3>{{ f.name }}</h3>
            @if (action === "purge") {
              <p>يشمل الحذف جميع المرفقات ولا يمكن التراجع عنه.</p>
              <label
                >اكتب اسم الاستمارة للتأكيد<input
                  name="confirm"
                  [(ngModel)]="confirm"
              /></label>
            } @else if (action === "trash") {
              <p>يمكنك استعادة الاستمارة ومرفقاتها من المحذوفات.</p>
            } @else {
              <p>ستعود الاستمارة إلى السجل مع جميع مرفقاتها.</p>
            }
          }
          @if (w.error()) {
            <p class="alert">{{ w.error() }}</p>
          }
          <div class="actions">
            <button
              [disabled]="
                w.busy() !== '' || (action === 'purge' && confirm !== f.name)
              "
              [class]="
                action === 'trash' || action === 'purge' ? 'red' : 'primary'
              "
            >
              {{
                action === "rename" ? "حفظ التعديلات" : labels[action]
              }}</button><button type="button" (click)="form.set(null)">
              إلغاء
            </button>
          </div>
        </form></modal-box
      >
    }
  `,
})
export class FormActions {
  w = inject(Workspace);
  form = signal<FormInfo | null>(null);
  name = "";
  reviewer = "";
  confirm = "";
  action = "";
  labels: Record<string, string> = {
    rename: "تعديل بيانات الاستمارة",
    restore: "استعادة الاستمارة",
    trash: "نقل إلى المحذوفات",
    purge: "حذف نهائي",
  };
  show(f: FormInfo, a: string) {
    this.w.error.set("");
    this.name = f.name;
    this.reviewer = f.reviewer;
    this.form.set(f);
    this.action = a;
    this.confirm = "";
  }
  async apply(f: FormInfo) {
    if (
      await this.w.mutate(f, this.action, {
        name: this.action === "purge" ? this.confirm : this.name,
        reviewer: this.reviewer,
      })
    )
      this.form.set(null);
  }
}
