import { Component, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Analysis, amount, norm, pageSize } from "./model";
import { Workspace } from "./workspace";
import { Icon, Pager } from "./ui";
import {
  compare,
  prepare,
  SourceFile,
  labels,
  Status,
  Difference,
} from "./comparison";
import { exportComparison } from "./employee-export.js";

@Component({
  selector: "compare-view",
  imports: [FormsModule, Icon, Pager],
  template: ` <div class="heading">
      <div>
        <h1>مقارنة الملفات</h1>
        <p>
          قارن صرفيات الموظفين بين ملفين أو أكثر. تظل النتائج مؤقتة ولا تُضاف إلى
          السجل.
        </p>
      </div>
      @if (files().length) {
        <button (click)="reset()"><ico name="RotateCcw" />مقارنة جديدة</button>
      }
    </div>
    @if (!sources().length) {
      <section class="panel pad">
        <h2>ملفات المقارنة</h2>
        <input
          hidden
          #picker
          type="file"
          multiple
          accept=".pdf,.xlsx"
          (change)="add(picker.files); picker.value = ''"
        />
        <button
          class="drop"
          (click)="picker.click()"
          (dragover)="$event.preventDefault()"
          (drop)="drop($event)"
        >
          <div class="symbol"><ico name="UploadCloud" /></div>
          <b>اختر الملفات أو اسحبها هنا</b
          ><small
            >من ملفين إلى 10 ملفات PDF أو XLSX · حتى 25 ميجابايت للملف</small
          >
        </button>
        @for (f of files(); track f; let i = $index) {
          <div class="file-line">
            <b>{{ i + 1 }}</b
            ><ico
              [name]="
                f.name.toLowerCase().endsWith('.pdf')
                  ? 'FileText'
                  : 'FileSpreadsheet'
              "
            /><bdi>{{ f.name }}</bdi>
            <button
              class="ghost danger"
              [attr.aria-label]="'إزالة ' + f.name"
              (click)="remove(i)"
            >
              <ico name="X" />
            </button>
          </div>
        }
        <p>
          ارفع كل كشف كملف مستقل يحتوي على بيانات الموظفين. يمكن الجمع بين PDF
          وExcel. الكافر وحده لا يحتوي أسماء الموظفين.
        </p>
        <button
          class="primary"
          [disabled]="files().length < 2"
          (click)="read()"
        >
          <ico name="ArrowUpDown" />بدء المقارنة
        </button>
      </section>
    } @else {
      <section class="panel pad">
        <div class="heading">
          <h2>الملفات والمبالغ</h2>
          <button (click)="sources.set([]); clearFilters()">
            تعديل الملفات
          </button>
        </div>
        @for (f of sources(); track $index; let i = $index) {
          @let s = f.sets[f.sheet];
          <div class="source">
            <div>
              <bdi>{{ i + 1 }} · {{ f.name }}</bdi
              ><small>{{ f.warning }}</small>
            </div>
            @if (f.sets.length > 1) {
              <select
                aria-label="ورقة Excel"
                [ngModel]="f.sheet"
                (ngModelChange)="select(i, $event, true)"
              >
                @for (t of f.sets; track $index) {
                  <option [ngValue]="$index">{{ t.title }}</option>
                }
              </select>
            } @else {
              <small>{{ s.title }}</small>
            }
            <select
              [attr.aria-label]="'المبلغ في الملف ' + (i + 1)"
              [class.warn]="s.selected < 0"
              [ngModel]="s.selected"
              (ngModelChange)="select(i, $event, false)"
            >
              <option [ngValue]="-1">اختر عمود المبلغ</option>
              @for (h of s.fields; track $index) {
                <option [ngValue]="$index">{{ h }}</option>
              }
            </select>
          </div>
        }
        <p>
          اختَر مبالغ من نفس النوع في الملفات. في Excel تتم مقارنة ورقة واحدة من
          كل ملف.
        </p>
      </section>
      @if (sources().length > 2) {
        <section class="panel overview">
          <h2>ملخص المقارنات</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>قبل</th>
                  <th>بعد</th>
                  @for (k of keys; track k) {
                    <th>{{ labels[k] }}</th>
                  }
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (row of overview(); track $index) {
                  <tr [class.current]="pair() === $index">
                    <td>
                      <bdi>{{ row.a }}</bdi>
                    </td>
                    <td>
                      <bdi>{{ row.b }}</bdi>
                    </td>
                    @if (row.totals; as totals) {
                      @for (k of keys; track k) {
                        <td>{{ totals[k] }}</td>
                      }
                    } @else {
                      <td colspan="6">اختر المبلغ أولًا</td>
                    }
                    <td>
                      <button
                        (click)="
                          pair.set($index);
                          reverse.set(false);
                          clearFilters();
                          details.scrollIntoView()
                        "
                      >
                        التفاصيل
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
      <div #details class="tools pairs">
        <label>طرفا المقارنة</label>
        <select
          aria-label="طرفا المقارنة"
          [ngModel]="pair()"
          (ngModelChange)="pair.set($event); reverse.set(false); clearFilters()"
        >
          @for (p of pairs(); track $index) {
            <option [ngValue]="$index">
              الملف {{ p[0] + 1 }} مع الملف {{ p[1] + 1 }}
            </option>
          }
        </select>
        <button (click)="reverse.set(!reverse()); clearFilters()">
          <ico name="ArrowUpDown" />عكس الاتجاه
        </button>
      </div>
      <div class="pair sides">
        @for (side of sides(); track $index) {
          <div class="panel pad">
            <small
              >{{ $index ? "بعد" : "قبل" }} · الملف {{ side.index + 1 }} ·
              {{ side.rows.length }} صف</small
            >
            <bdi>{{ side.file.name }}</bdi>
            <p>
              {{ side.set.fields[side.set.selected] || "اختر المبلغ أولًا" }}
            </p>
          </div>
        }
      </div>
      @if (ready()) {
        <div class="results">
          @for (k of keys; track k) {
            <button [class.selected]="filter() === k" (click)="choose(k)">
              <span>{{ labels[k] }}</span
              ><strong>{{ counts()[k] }}</strong>
            </button>
          }
        </div>
        <p>
          الفرق = بعد − قبل. الجديد وغير الموجود يخصّان الملفين المختارين.
          المطابقة بالرقم القومي أو الكود مع مراجعة الاسم. المعرّفات المكررة تظهر
          كمجموعة للمراجعة، والشرطة تعني أن القيمة غير متاحة.
        </p>
        <section class="panel">
          <div class="tools">
            <label class="search"
              ><ico name="Search" /><input
                placeholder="اسم الموظف أو الكود أو الرقم القومي"
                [ngModel]="query()"
                (ngModelChange)="query.set($event); page.set(0)"
            /></label>
            <select
              aria-label="حالة المقارنة"
              [ngModel]="filter()"
              (ngModelChange)="choose($event)"
            >
              <option value="diff">الفروق والمراجعات</option>
              <option value="all">الكل</option>
              @for (k of keys; track k) {
                <option [value]="k">{{ labels[k] }}</option>
              }
            </select>
            <button
              class="primary"
              [disabled]="!visible().length"
              (click)="download()"
            >
              <ico name="Download" />تصدير Excel ({{ visible().length }})
            </button>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الحالة</th>
                  <th>الموظف والهوية</th>
                  <th>قبل</th>
                  <th>بعد</th>
                  <th>الفرق بالجنيه</th>
                </tr>
              </thead>
              <tbody>
                @for (
                  d of visible().slice(page() * size, (page() + 1) * size);
                  track d
                ) {
                  @let r = d.after[0] || d.before[0];
                  <tr>
                    <td>
                      <span
                        class="tag"
                        [class.warn]="d.status === 'review'"
                        [class.negative]="
                          d.status === 'removed' || d.status === 'down'
                        "
                        >{{ labels[d.status] }}</span
                      ><small>{{ d.reason }}</small>
                    </td>
                    <td>
                      <b>{{ r.name }}</b
                      ><small
                        >كود <bdi>{{ r.code || "—" }}</bdi> ·
                        <bdi>{{ r.nid || "—" }}</bdi></small
                      >
                    </td>
                    @for (entries of [d.before, d.after]; track $index) {
                      <td>
                        @for (e of entries; track $index) {
                          <div>
                            <bdi>{{ money(e.value) }}</bdi
                            ><small>{{ e.ref }}</small>
                            @if (d.status === "review") {
                              <small
                                >{{ e.name }} · {{ e.code }} ·
                                {{ e.nid }}</small
                              >
                            }
                          </div>
                        } @empty {
                          —
                        }
                      </td>
                    }
                    <td>
                      <bdi
                        [class.net]="d.status === 'up'"
                        [class.negative]="d.status === 'down'"
                        >{{ d.status === "up" ? "+" : ""
                        }}{{ money(d.delta) }}</bdi
                      >
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5" class="empty">
                      لا توجد نتائج لهذا الاختيار
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <pager [count]="visible().length" [(page)]="page" />
        </section>
      } @else {
        <p class="notice">اختر عمود المبلغ للملفين قبل عرض الفروق.</p>
      }
    }`,
  styles: [
    `
      .overview {
        margin-top: 16px;
      }
      .overview h2 {
        padding: 14px 18px;
      }
      .current {
        background: var(--pale);
      }
      .source {
        display: grid;
        grid-template-columns: minmax(0, 2fr) 1fr 1fr;
        align-items: center;
        gap: 12px;
        padding: 10px 0;
        border-top: 1px solid var(--line);
      }
      .source select,
      .pairs select {
        width: 100%;
        max-width: 100%;
      }
      .pairs select {
        width: auto;
      }
      bdi {
        overflow-wrap: anywhere;
      }
      .sides .panel {
        border-inline-start: 4px solid #6487b7;
      }
      .sides .panel:last-child {
        border-color: var(--line);
        border-inline-start-color: var(--accent);
      }
      .sides p,
      .source p {
        margin: 0;
      }
      .results {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 10px;
        margin: 16px 0;
      }
      .results button {
        flex-direction: column;
        gap: 0;
      }
      .results button.selected {
        background: var(--pale);
        border-color: var(--accent);
      }
      .negative {
        color: #ac3043;
      }
      .negative.tag {
        background: #fff1ef;
      }
      td div + div {
        border-top: 1px solid var(--line);
      }
      @media (max-width: 1060px) {
        .results {
          grid-template-columns: repeat(3, 1fr);
        }
      }
      @media (max-width: 700px) {
        .source {
          grid-template-columns: minmax(0, 1fr);
        }
        .pairs {
          padding-inline: 0;
        }
        .results button {
          padding: 9px 2px;
          font-size: 12px;
        }
        .results {
          gap: 5px;
        }
      }
    `,
  ],
})
export class CompareView {
  w = inject(Workspace);
  files = signal<File[]>([]);
  sources = signal<SourceFile[]>([]);
  pair = signal(0);
  reverse = signal(false);
  query = signal("");
  filter = signal<Status | "all" | "diff">("diff");
  page = signal(0);
  labels = labels;
  keys = Object.keys(labels) as Status[];
  money = amount;
  size = pageSize;
  pairs = computed(() =>
    this.sources().flatMap((_, i, arr) =>
      arr.slice(i + 1).map((_, j) => [i, i + j + 1]),
    ),
  );
  prepared = computed(() =>
    this.sources().map((file, index) => {
      const set = file.sets[file.sheet];
      return {
        index,
        file,
        set,
        rows: set.selected < 0 ? [] : set.read(set.selected),
      };
    }),
  );
  overview = computed(() =>
    this.pairs().map(([i, j]) => {
      const a = this.prepared()[i],
        b = this.prepared()[j];
      return {
        a: a.file.name,
        b: b.file.name,
        totals:
          a.rows.length && b.rows.length
            ? this.summarize(compare(a.rows, b.rows))
            : null,
      };
    }),
  );
  sides = computed(() => {
    const pair = this.pairs()[this.pair()] ?? [];
    return (this.reverse() ? [...pair].reverse() : pair).map(
      (index) => this.prepared()[index],
    );
  });
  ready = computed(
    () =>
      this.sides().length === 2 &&
      this.sides().every((s) => s.set.selected >= 0),
  );
  differences = computed(() =>
    this.ready() ? compare(this.sides()[0].rows, this.sides()[1].rows) : [],
  );
  counts = computed(() => this.summarize(this.differences()));
  summarize(rows: Difference[]) {
    const counts = { added: 0, removed: 0, up: 0, down: 0, same: 0, review: 0 };
    for (const d of rows) counts[d.status]++;
    return counts;
  }
  visible = computed(() => {
    const q = norm(this.query()),
      filter = this.filter();
    return this.differences().filter(
      (d) =>
        (filter === "all" ||
          filter === d.status ||
          (filter === "diff" && d.status !== "same")) &&
        (!q ||
          [...d.before, ...d.after].some((e) =>
            norm([e.name, e.code, e.nid].join(" ")).includes(q),
          )),
    );
  });
  choose(k: Status | "all" | "diff") {
    this.filter.set(k);
    this.page.set(0);
  }
  clearFilters() {
    this.query.set("");
    this.choose("diff");
  }
  reset() {
    this.files.set([]);
    this.sources.set([]);
    this.clearFilters();
    this.w.error.set("");
  }
  remove(i: number) {
    this.files.update((f) => f.filter((_, j) => j !== i));
    this.w.error.set("");
  }
  drop(e: DragEvent) {
    e.preventDefault();
    this.add(e.dataTransfer?.files ?? null);
  }
  add(list: FileList | null) {
    if (!list) return;
    const files = [...this.files()];
    for (const f of Array.from(list)) {
      if (!/\.(pdf|xlsx)$/i.test(f.name) || f.size < 5 || f.size > 26214400) {
        this.w.error.set(
          "اختر ملفات PDF أو XLSX صالحة حتى 25 ميجابايت لكل ملف.",
        );
        return;
      }
      files.push(f);
    }
    if (files.length > 10) {
      this.w.error.set("اختر حتى 10 ملفات.");
      return;
    }
    this.files.set(files);
    this.w.error.set("");
  }
  read() {
    return this.w.run("قراءة الملفات", async () => {
      const sources: SourceFile[] = [];
      for (const f of this.files()) {
        this.w.busy.set(
          "قراءة الملف " + (sources.length + 1) + " من " + this.files().length,
        );
        try {
          const d = await this.w.request<Analysis>("/compare/read", {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: f,
          });
          sources.push(prepare(f.name, d));
        } catch (e) {
          throw Error(
            f.name + " — " + (e instanceof Error ? e.message : "تعذرت القراءة"),
          );
        }
      }
      this.pair.set(0);
      this.reverse.set(false);
      this.clearFilters();
      this.sources.set(sources);
    });
  }
  select(i: number, value: number, sheet: boolean) {
    this.sources.update((files) =>
      files.map((f, k) =>
        i !== k
          ? f
          : sheet
            ? { ...f, sheet: value }
            : {
                ...f,
                sets: f.sets.map((s, j) =>
                  j === f.sheet ? { ...s, selected: value } : s,
                ),
              },
      ),
    );
    this.clearFilters();
  }
  download() {
    return this.w.run("تصدير الفروق", async () => {
      const [a, b] = this.sides().map((s) =>
        [s.file.name, s.set.title, s.set.fields[s.set.selected]].join(" · "),
      );
      const rows = this.visible().flatMap((d) => {
        if (d.status === "review") {
          return [
            ...d.before.map((e) => [
              labels.review,
              e.name,
              e.code,
              e.nid,
              "قبل · " + e.ref,
              d.reason,
              e.value,
              null,
              null,
            ]),
            ...d.after.map((e) => [
              labels.review,
              e.name,
              e.code,
              e.nid,
              "بعد · " + e.ref,
              d.reason,
              null,
              e.value,
              null,
            ]),
          ];
        }
        const result = [];
        for (let i = 0; i < Math.max(d.before.length, d.after.length); i++) {
          const l = d.before[i],
            r = d.after[i],
            e = r ?? l;
          result.push([
            labels[d.status],
            e.name,
            e.code,
            e.nid,
            [l?.ref ?? "—", r?.ref ?? "—"].join(" / "),
            d.reason,
            l?.value,
            r?.value,
            d.delta,
          ]);
        }
        return result;
      });
      await exportComparison(a, b, rows);
    });
  }
}
