import {
  Component,
  ElementRef,
  WritableSignal,
  afterRenderEffect,
  computed,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Entry, Module } from './entry';

type View = Module | 'Overview' | 'Reports';

interface PaymentPreview {
  row: number;
  contract: string;
  targetId?: string;
  ref: string;
  date: string;
  amount: number;
  issue: string;
}

const storageKey = 'committy.template.entries.v1';

@Component({
  selector: 'app-root',
  host: { '(document:keydown.escape)': 'closeDialog()' },
  imports: [DecimalPipe, FormsModule],
  templateUrl: './app.html',
})
export class App {
  readonly navigation: { key: View; icon: string; label: string }[] = [
    { key: 'Overview', icon: 'grid_view', label: 'ภาพรวม' },
    { key: 'Service', icon: 'description', label: 'สัญญาบริการ' },
    { key: 'Capital', icon: 'apartment', label: 'รายจ่ายฝ่ายทุน' },
    { key: 'LG', icon: 'verified_user', label: 'หนังสือค้ำประกัน' },
    { key: 'Reports', icon: 'bar_chart', label: 'รายงาน' },
  ];
  readonly branches = computed(() => [
    ...new Set(
      this.entries()
        .map((item) => item.branch)
        .filter(Boolean),
    ),
  ]);
  readonly lgTypes = [
    'หนังสือค้ำประกันการใช้ไฟฟ้า',
    'หนังสือค้ำประกันการปฏิบัติงานตามสัญญา',
    'หนังสือค้ำประกันซื้อสินค้าและอื่นๆ',
  ];
  readonly statuses = ['มีผล', 'ใกล้หมดอายุ', 'หมดอายุ', 'ปิดแล้ว', 'ยังไม่เริ่ม'];
  readonly view = signal<View>('Service');
  readonly reportModule = signal<Module>('Service');
  readonly entries = signal(this.load());
  readonly page = signal(1);
  readonly pageSize = 30;
  readonly query = signal('');
  readonly branch = signal('');
  readonly filter = signal('');
  readonly hasFilters = computed(() => !!(this.query().trim() || this.branch() || this.filter()));
  readonly canScrollServiceLeft = signal(false);
  readonly canScrollServiceRight = signal(false);
  readonly asAt = signal(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date()),
  );
  readonly serviceExpenseBegin = signal(this.asAt().slice(0, 4) + '-01-01');
  readonly serviceExpenseEnd = signal(this.asAt());
  readonly serviceAsAt = signal(this.asAt());
  readonly displayedDate = computed(() =>
    this.view() === 'Service' ? this.serviceAsAt() : this.asAt(),
  );
  readonly beginning = signal(this.asAt().slice(0, 4) + '-01-01');
  readonly current = computed(() => this.navigation.find((item) => item.key === this.view())!);
  readonly module = computed(() => {
    const view = this.view();
    return view === 'Reports' ? this.reportModule() : view;
  });
  readonly scoped = computed(() =>
    this.entries().filter((item) => this.module() === 'Overview' || item.module === this.module()),
  );
  readonly filtered = computed(() =>
    this.scoped().filter(
      (item) =>
        (!this.branch() || item.branch === this.branch()) &&
        (!this.filter() || this.status(item) === this.filter()) &&
        [
          item.id,
          item.name,
          item.party,
          item.glCode ?? '',
          item.type ?? (item.module === 'Service' ? 'LO' : ''),
        ].some((text) => text.toLowerCase().includes(this.query().trim().toLowerCase())),
    ),
  );
  readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.filtered().length / this.pageSize)),
  );
  readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  readonly pageRows = computed(() => {
    const offset = (this.currentPage() - 1) * this.pageSize;
    return this.filtered().slice(offset, offset + this.pageSize);
  });
  readonly reportTotals = computed(() => {
    const totals = new Map<string, number>();
    for (const item of this.filtered()) {
      if (item.module === 'LG' && !['มีผล', 'ใกล้หมดอายุ'].includes(this.status(item))) continue;
      const key = item.branch + (item.module === 'LG' ? ' · ' + item.category : '');
      totals.set(key, (totals.get(key) ?? 0) + this.remaining(item));
    }
    return [...totals.entries()];
  });
  readonly serviceAlerts = computed(
    () =>
      this.entries().filter(
        (item) =>
          item.module === 'Service' && this.status(item, this.serviceAsAt()) === 'ใกล้หมดอายุ',
      ).length,
  );
  readonly active = computed(
    () => this.scoped().filter((item) => ['มีผล', 'ใกล้หมดอายุ'].includes(this.status(item))).length,
  );
  readonly expiring = computed(
    () => this.scoped().filter((item) => this.status(item) === 'ใกล้หมดอายุ').length,
  );
  readonly balance = computed(() =>
    this.scoped().reduce((total, item) => total + this.remaining(item), 0),
  );
  readonly detail = signal<Entry | null>(null);
  readonly draft = signal<Entry | null>(null);
  readonly notice = signal('');
  readonly error = signal('');
  readonly importing = signal(false);
  readonly importBusy = signal(false);
  readonly preview = signal<PaymentPreview[]>([]);
  readonly canImport = computed(
    () => this.preview().length > 0 && !this.preview().some((row) => row.issue),
  );
  private importVersion = 0;
  private readonly serviceTable = viewChild<ElementRef<HTMLElement>>('serviceTable');
  private readonly activeDialog = viewChild<ElementRef<HTMLElement>>('activeDialog');
  private dialogTrigger: HTMLElement | null = null;

  editingId = '';
  payment = { ref: '', date: '', amount: 0 };

  constructor() {
    afterRenderEffect({
      read: (onCleanup) => {
        const table = this.serviceTable()?.nativeElement;
        if (!table || typeof ResizeObserver === 'undefined') return;
        const update = () => this.updateServiceScroll(table);
        const observer = new ResizeObserver(update);
        observer.observe(table);
        const contents = table.querySelector('table');
        if (contents) observer.observe(contents);
        update();
        onCleanup(() => observer.disconnect());
      },
    });
    afterRenderEffect(() => {
      const dialog = this.activeDialog()?.nativeElement;
      if (dialog) {
        dialog.focus();
      } else {
        this.dialogTrigger?.focus();
        this.dialogTrigger = null;
      }
    });
  }

  closeDialog() {
    if (this.draft()) this.draft.set(null);
    else if (this.detail()) this.detail.set(null);
    else if (this.importing()) this.setImportOpen(false);
  }

  private rememberDialogTrigger() {
    if (!this.dialogTrigger && document.activeElement instanceof HTMLElement) {
      this.dialogTrigger = document.activeElement;
    }
  }

  updateServiceScroll(table: HTMLElement) {
    this.canScrollServiceLeft.set(table.scrollLeft > 1);
    this.canScrollServiceRight.set(table.scrollLeft + table.clientWidth < table.scrollWidth - 1);
  }

  changeView(view: View) {
    this.view.set(view);
    this.clearFilters();
  }

  clearFilters() {
    this.page.set(1);
    this.query.set('');
    this.branch.set('');
    this.filter.set('');
  }

  selectReport(module: Module) {
    this.reportModule.set(module);
    this.page.set(1);
  }

  setReportEnd(date: string) {
    if (!this.validDate(date)) return;
    if (this.asAt().slice(0, 4) !== date.slice(0, 4) || date < this.beginning())
      this.beginning.set(date.slice(0, 4) + '-01-01');
    this.asAt.set(date);
  }

  status(item: Entry, date = this.displayedDate()) {
    if (item.start > date) return 'ยังไม่เริ่ม';
    if (item.closed && item.closed <= date) return 'ปิดแล้ว';
    if (item.end && item.end < date) return 'หมดอายุ';
    if (item.end && this.monthIndex(item.end) - this.monthIndex(date) <= 3) return 'ใกล้หมดอายุ';
    return 'มีผล';
  }

  setDateField(field: WritableSignal<string>, value: string, max?: string) {
    if (this.validDate(value) && (!max || value <= max)) field.set(value);
  }

  setServiceExpenseEnd(date: string) {
    if (!this.validDate(date)) return;
    if (
      this.serviceExpenseEnd().slice(0, 4) !== date.slice(0, 4) ||
      date < this.serviceExpenseBegin()
    )
      this.serviceExpenseBegin.set(date.slice(0, 4) + '-01-01');
    this.serviceExpenseEnd.set(date);
  }

  contractMonths(item: Entry) {
    return this.months(item.start, item.end);
  }

  serviceDateLabel(value: string) {
    return value
      ? new Intl.DateTimeFormat('en-GB', {
          day: '2-digit',
          month: 'short',
          year: '2-digit',
          timeZone: 'UTC',
        })
          .format(new Date(value))
          .replaceAll(' ', '-')
      : '—';
  }

  dateLabel(value: string) {
    return value
      ? new Intl.DateTimeFormat('th-TH', {
          day: 'numeric',
          month: 'short',
          year: '2-digit',
          timeZone: 'UTC',
        }).format(new Date(value))
      : '—';
  }

  months(start: string, end: string) {
    if (!start || !end || end <= start) return 0;
    return this.monthIndex(end) - this.monthIndex(start) + Number(end.slice(8) > start.slice(8));
  }

  buckets(item: Entry) {
    const date = this.displayedDate();
    const months = this.months(item.start > date ? item.start : date, item.end);
    return [Math.min(12, months), Math.min(48, Math.max(0, months - 12)), Math.max(0, months - 60)];
  }

  commitmentValues(item: Entry) {
    return this.buckets(item).map((months) => months * item.amount);
  }

  remainingMonths(item: Entry) {
    return this.buckets(item).reduce((sum, months) => sum + months, 0);
  }

  expenseMonths(item: Entry) {
    const begin = this.view() === 'Service' ? this.serviceExpenseBegin() : this.beginning();
    const cutoff = this.view() === 'Service' ? this.serviceExpenseEnd() : this.asAt();
    const start = item.start > begin ? item.start : begin;
    const end = item.end < cutoff ? item.end : cutoff;
    return this.months(start, end);
  }

  expense(item: Entry) {
    return this.expenseMonths(item) * item.amount;
  }

  paid(item: Entry) {
    return (item.payments ?? [])
      .filter((payment) => payment.date <= this.asAt())
      .reduce((sum, payment) => sum + payment.amount, 0);
  }

  remaining(item: Entry) {
    if (item.module === 'Service')
      return this.commitmentValues(item).reduce((sum, amount) => sum + amount, 0);
    if (item.module === 'Capital')
      return item.start <= this.asAt()
        ? Math.round((item.amount - this.paid(item)) * 100) / 100
        : 0;
    return ['มีผล', 'ใกล้หมดอายุ'].includes(this.status(item)) ? item.amount : 0;
  }

  openDetail(item: Entry) {
    this.rememberDialogTrigger();
    this.payment = { ref: '', date: this.asAt(), amount: 0 };
    this.error.set('');
    this.detail.set(item);
  }

  openForm(module: Module, source?: Entry, renew = false) {
    this.rememberDialogTrigger();
    this.error.set('');
    this.editingId = source && !renew ? source.id : '';
    this.draft.set(
      source
        ? {
            ...source,
            ...(renew
              ? {
                  id: '',
                  parent: source.id,
                  start: '',
                  end: '',
                }
              : {}),
          }
        : {
            module,
            id: '',
            name: '',
            party: '',
            branch: '',
            start: '',
            end: '',
            amount: 0,
            condition: module === 'Service' ? 'N/A' : module === 'Capital' ? 'PO' : '',
          },
    );
  }

  save(item: Entry) {
    const record = {
      ...item,
      id: item.id.trim(),
      name: item.name.trim(),
      party: item.party.trim(),
      branch: item.branch.trim(),
      condition: item.condition.trim(),
    };
    if (record.module === 'Service') {
      record.type = record.type?.trim() || 'LO';
      record.glCode = record.glCode?.trim() || '';
    }
    if (!record.id || !record.name || !record.party || !record.branch) {
      this.error.set('กรุณาระบุเลขอ้างอิง รายการ สาขา และคู่สัญญาหรือผู้รับการค้ำประกัน');
      return;
    }
    if (
      !this.validDate(record.start) ||
      ((record.end || record.module === 'Service') && !this.validDate(record.end))
    ) {
      this.error.set('กรุณาระบุวันที่สัญญาให้ถูกต้อง');
      return;
    }
    if (!Number.isFinite(record.amount) || record.amount < 0) {
      this.error.set('กรุณาระบุมูลค่าเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
      return;
    }
    if (
      record.module === 'LG' &&
      (!record.owner?.trim() || !record.category || !record.condition)
    ) {
      this.error.set('กรุณาระบุธนาคาร ผู้รับผิดชอบ และประเภทการค้ำประกัน');
      return;
    }
    if (record.end && record.end < record.start) {
      this.error.set('วันสิ้นสุดต้องอยู่ในวันเดียวกับหรือหลังวันเริ่มต้น');
      return;
    }
    if (
      this.entries().some(
        (row) => row.module === item.module && row.id !== this.editingId && row.id === record.id,
      )
    ) {
      this.error.set('เลขอ้างอิงนี้มีอยู่แล้ว');
      return;
    }
    const rows = this.entries();
    const updated = this.editingId
      ? rows.map((row) =>
          row.module === record.module && row.id === this.editingId ? record : row,
        )
      : [record, ...rows];
    if (!this.persist(updated)) return;
    if (this.detail()) this.detail.set(record);
    this.draft.set(null);
    this.notice.set('บันทึกรายการเรียบร้อย');
  }

  addPayment(item: Entry) {
    const payment = { ...this.payment, ref: this.payment.ref.trim() };
    if (
      !payment.ref ||
      !this.validDate(payment.date) ||
      !Number.isFinite(payment.amount) ||
      payment.amount <= 0 ||
      payment.date < item.start ||
      (item.payments ?? []).some((row) => row.ref === payment.ref)
    ) {
      this.error.set('ตรวจสอบเลข PV ที่ซ้ำและวันที่จ่ายว่าตรงกับช่วงของสัญญา');
      return;
    }
    this.updateDetail({ ...item, payments: [...(item.payments ?? []), payment] });
  }

  updateDetail(item: Entry) {
    if (
      !this.persist(
        this.entries().map((row) =>
          row.module === item.module && row.id === item.id ? item : row,
        ),
      )
    )
      return;
    this.openDetail(item);
    this.notice.set('อัปเดตรายการเรียบร้อย');
  }

  setImportOpen(open: boolean) {
    if (open) this.rememberDialogTrigger();
    this.importVersion++;
    this.importing.set(open);
    this.importBusy.set(false);
    this.preview.set([]);
    this.error.set('');
  }

  async readPayments(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    const version = ++this.importVersion;
    this.preview.set([]);
    this.error.set('');
    this.importBusy.set(true);
    try {
      const { readSheet } = await import('read-excel-file/browser');
      const [header, ...rows] = await readSheet(file);
      if (version !== this.importVersion) return;
      const expected = ['Contract No.', 'PV No.', 'Payment Date', 'Amount'];
      if (!expected.every((label, index) => header?.[index] === label)) {
        this.error.set('หัวคอลัมน์ไม่ตรงกับเทมเพลต Capital');
        return;
      }
      if (!rows.length) {
        this.error.set('ไฟล์นี้ไม่มีรายการจ่ายเงิน');
        return;
      }
      const existing = new Map<string, Entry[]>();
      for (const item of this.entries().filter((row) => row.module === 'Capital')) {
        const reference = item.id;
        existing.set(reference, [...(existing.get(reference) ?? []), item]);
      }
      const seen = new Set<string>();
      this.preview.set(
        rows.map(([contractCell, refCell, dateCell, amountCell], index) => {
          const contract = String(contractCell ?? '').trim();
          const ref = String(refCell ?? '').trim();
          const date =
            dateCell instanceof Date
              ? dateCell.toISOString().slice(0, 10)
              : String(dateCell ?? '').trim();
          const amount =
            typeof amountCell === 'number'
              ? amountCell
              : Number(String(amountCell ?? '').replaceAll(',', ''));
          const matches = existing.get(contract) ?? [];
          const item = matches.length === 1 ? matches[0] : undefined;
          const key = JSON.stringify([contract, ref]);
          let issue = '';
          if (matches.length > 1) issue = 'เลขอ้างอิงตรงกับหลายรายการ';
          else if (!item) issue = 'ไม่พบเลขอ้างอิง';
          else if (
            !ref ||
            !this.validDate(date) ||
            date < item.start ||
            !Number.isFinite(amount) ||
            amount <= 0
          )
            issue = 'ข้อมูลการจ่ายไม่ครบหรือไม่ถูกต้อง';
          else if (seen.has(key) || item.payments?.some((payment) => payment.ref === ref))
            issue = 'เลข PV ซ้ำในสัญญา';
          if (!issue) seen.add(key);
          return { row: index + 2, contract, targetId: item?.id, ref, date, amount, issue };
        }),
      );
    } catch {
      if (version === this.importVersion) this.error.set('ไม่สามารถอ่านไฟล์ Excel ได้');
    } finally {
      if (version === this.importVersion) this.importBusy.set(false);
      input.value = '';
    }
  }

  confirmPayments() {
    const preview = this.preview();
    if (!preview.length || preview.some((row) => row.issue)) return;
    const payments = new Map<string, NonNullable<Entry['payments']>>();
    for (const { targetId, ref, date, amount } of preview) {
      if (!targetId) return;
      payments.set(targetId, [...(payments.get(targetId) ?? []), { ref, date, amount }]);
    }
    const updated = this.entries().map((item) =>
      item.module === 'Capital' && payments.has(item.id)
        ? { ...item, payments: [...(item.payments ?? []), ...payments.get(item.id)!] }
        : item,
    );
    if (!this.persist(updated)) return;
    this.setImportOpen(false);
    this.notice.set('นำเข้ารายการจ่ายเงินเรียบร้อย');
  }

  private validDate(value: string) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  private monthIndex(value: string) {
    return Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));
  }

  private load(): Entry[] {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? [];
    } catch {
      return [];
    }
  }

  private persist(rows: Entry[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(rows));
      this.entries.set(rows);
      return true;
    } catch {
      this.error.set('ไม่สามารถบันทึกข้อมูลในเบราว์เซอร์ได้');
      return false;
    }
  }
}
