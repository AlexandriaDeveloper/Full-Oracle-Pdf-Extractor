import { Component, input, model } from "@angular/core";
import { pageSize } from "./model";
@Component({
  selector: "ico",
  template:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><use [attr.href]="href()"/></svg>',
})
export class Icon {
  name = input.required<string>();
  href() {
    return "/icons.svg#" + this.name();
  }
}
@Component({
  selector: "pager",
  imports: [Icon],
  template: ` <footer>
    <span>{{ count() }} نتيجة</span>
    @if (count() > size) {
      <button
        aria-label="السابق"
        [disabled]="page() === 0"
        (click)="page.set(page() - 1)"
      >
        <ico name="ChevronRight" />
      </button>
      <bdi>{{ page() + 1 }} / {{ pages() }}</bdi>
      <button
        aria-label="التالي"
        [disabled]="page() + 1 >= pages()"
        (click)="page.set(page() + 1)"
      >
        <ico name="ChevronLeft" />
      </button>
    }
  </footer>`,
})
export class Pager {
  page = model(0);
  count = input.required<number>();
  size = pageSize;
  pages() {
    return Math.ceil(this.count() / pageSize);
  }
}
@Component({
  selector: "modal-box",
  imports: [Icon],
  template: ` <dialog
    #dialog
    (cancel)="close.emit()"
    (click)="dismiss($event)"
    aria-labelledby="modal-title"
  >
    <div class="dialog-title">
      <h2 id="modal-title">{{ title() }}</h2>
      <button aria-label="إغلاق" (click)="close.emit()">
        <ico name="X" />
      </button>
    </div>
    <div class="dialog-body"><ng-content /></div>
  </dialog>`,
})
export class Modal {
  title = input.required<string>();
  close = output<void>();
  dialog = viewChild.required<ElementRef<HTMLDialogElement>>("dialog");
  ngAfterViewInit() {
    this.dialog().nativeElement.showModal();
  }
  dismiss(e: MouseEvent) {
    if (e.target === this.dialog().nativeElement) this.close.emit();
  }
}
import { ElementRef, viewChild, output } from "@angular/core";
