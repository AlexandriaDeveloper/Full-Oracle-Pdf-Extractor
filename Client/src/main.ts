import { OrganizationPage } from "./organization";
import { EmployeeDirectory } from "./employees";
import { CompareView } from "./compare-view";
import { bootstrapApplication } from "@angular/platform-browser";
import { Component, inject, signal } from "@angular/core";
import { Archive, Upload, FormActions } from "./forms";
import { Reports } from "./reports";
import { Accounts } from "./accounts";
import { Icon } from "./ui";
import { Workspace } from "./workspace";
@Component({
  selector: "app-root",
  imports: [
    OrganizationPage,
    EmployeeDirectory,
    CompareView,
    Archive,
    Upload,
    Reports,
    Accounts,
    Icon,
    FormActions,
  ],
  template: `
    <div class="shell">
      <aside [class.open]="menu()">
        <div class="brand">
          <div class="logo"><ico name="BookOpen" /></div>
          <div>دفتر<small>مراجعة الصرفيات</small></div>
        </div>
        <nav aria-label="القائمة الرئيسية">
          <p>مساحة العمل</p>
          @for (item of nav; track item.key) {
            @if (item.key !== "results" || w.batch()) {
              <button
                [class.active]="w.view() === item.key"
                (click)="navigate(item.key)"
              >
                <ico [name]="item.icon" />{{ item.text }}
                @if (item.key === "archive") {
                  <b>{{ w.archiveUnavailable() ? "—" : activeCount() }}</b>
                }
              </button>
            }
          }
        </nav>
        <div class="local">
          <ico name="Database" />
          <div>SQL Server<small>على هذا الجهاز</small></div>
        </div>
      </aside>
      @if (menu()) {
        <button
          aria-label="إغلاق القائمة"
          class="shade"
          (click)="menu.set(false)"
        ></button>
      }
      <div class="workspace">
        <header>
          <button class="mobile" aria-label="القائمة" (click)="menu.set(true)">
            <ico name="Menu" />
          </button>
          <span>دفتر</span><ico name="ChevronLeft" /><b>{{ title() }}</b>
          <div class="live"><i></i>محلي</div>
        </header>
        <main>
          @if (w.error()) {
            <div role="alert" class="alert">
              <ico name="CircleAlert" />{{ w.error()
              }}<button (click)="w.error.set('')">إغلاق</button>
            </div>
          }
          @if (
            w.archiveUnavailable() &&
            (w.view() === "archive" || w.view() === "trash")
          ) {
            <section class="panel pad">
              <h2>السجل غير متاح حاليًا</h2>
              <p>يمكنك مقارنة ملفاتك مباشرة دون حفظها.</p>
              <div class="actions">
                <button class="primary" (click)="navigate('compare')">
                  فتح المقارنة</button
                ><button (click)="w.init()">إعادة الاتصال</button>
              </div>
            </section>
          } @else {
            @switch (w.view()) {
              @case ("archive") {
                <form-list
                  (manage)="actions.show($event.form, $event.action)"
                />
              }
              @case ("trash") {
                <form-list
                  [trash]="true"
                  (manage)="actions.show($event.form, $event.action)"
                />
              }
              @case ("upload") {
                <upload-form />
              }
              @case ("results") {
                @if (w.batch()) {
                  <reports-view
                    (manage)="actions.show($event.form, $event.action)"
                  />
                }
              }
              @case ("colleges") {
                <organization-page />
              }
              @case ("departments") {
                <organization-page [departments]="true" />
              }
              @case ("employees") {
                <employee-directory />
              }
              @case ("compare") {
                <compare-view />
              }
              @case ("accounts") {
                <account-tree />
              }
            }
          }
        </main>
      </div>
    </div>
    <form-actions #actions />
    @if (w.busy()) {
      <div class="loading" role="status">
        <div><i></i>{{ w.busy() }}</div>
      </div>
    }
    @if (w.message()) {
      <div class="toast" role="status">
        <ico name="CheckCheck" />{{ w.message() }}
      </div>
    }
  `,
})
class App {
  w = inject(Workspace);
  menu = signal(false);
  nav = [
    { key: "archive", text: "سجل الاستمارات", icon: "Archive" },
    { key: "upload", text: "استمارة جديدة", icon: "FilePlus2" },
    { key: "results", text: "نتائج التحليل", icon: "ChartColumn" },
    { key: "employees", text: "ملفات الموظفين", icon: "Users" },
    { key: "colleges", text: "الكليات", icon: "Building2" },
    { key: "departments", text: "الأقسام", icon: "Layers3" },
    { key: "compare", text: "مقارنة الملفات", icon: "ArrowUpDown" },
    { key: "accounts", text: "دليل البنود والربط", icon: "ListTree" },
    { key: "trash", text: "المحذوفات", icon: "Trash2" },
  ] as const;
  activeCount() {
    return this.w.saved().filter((f) => !f.deleted).length;
  }
  title() {
    return this.nav.find((n) => n.key === this.w.view())?.text;
  }
  navigate(v: (typeof this.nav)[number]["key"]) {
    this.menu.set(false);
    this.w.go(v);
    if (v === "archive" || v === "trash")
      void this.w.run("تحديث السجل", () => this.w.refresh());
  }
  ngOnInit() {
    void this.w.init();
  }
}
bootstrapApplication(App).catch(console.error);
