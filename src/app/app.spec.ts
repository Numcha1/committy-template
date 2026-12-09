import { TestBed } from '@angular/core/testing';
import { App } from './app';
import type { Entry } from './entry';

const service: Entry = {
  module: 'Service',
  id: 'TEST-SERVICE',
  branch: 'TEST',
  name: 'Test service',
  party: 'Test contractor',
  start: '2026-01-01',
  end: '2028-01-01',
  amount: 125000,
  condition: 'N/A',
};
const expiringService: Entry = { ...service, id: 'TEST-RENEWAL', end: '2027-02-28' };
const capital: Entry = {
  ...service,
  module: 'Capital',
  id: 'TEST-CAPITAL',
  amount: 4200000,
  payments: [{ ref: 'TEST-PAYMENT', date: '2026-09-10', amount: 1200000 }],
};
const lg: Entry = { ...service, module: 'LG', id: 'TEST-LG', amount: 350000, end: '' };

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('starts with an empty register', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app.entries()).toEqual([]);
  });

  it('uses the requested quarter and calculates expenses separately from commitment', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.entries.set([service]);
    app.setServiceExpenseEnd('2027-03-31');
    app.serviceExpenseBegin.set('2027-01-01');
    app.serviceAsAt.set('2027-03-31');
    const item = service;
    expect(app.expenseMonths(item)).toBe(3);
    expect(app.expense(item)).toBe(375000);
    const commitment = app.remaining(item);
    app.setServiceExpenseEnd('2027-02-28');
    expect(app.expenseMonths(item)).toBe(2);
    expect(app.remaining(item)).toBe(commitment);
    app.serviceAsAt.set('2029-01-01');
    expect(app.remaining(item)).toBe(0);
    expect(app.expenseMonths(item)).toBe(2);
    fixture.detectChanges();
    const table = (fixture.nativeElement as HTMLElement).querySelector('.service-table')!;
    expect(table.querySelector('tbody tr')?.children.length).toBe(19);
  });

  it('opens every module and renders the Capital payment import form', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    const page = fixture.nativeElement as HTMLElement;
    for (const item of app.navigation) {
      app.changeView(item.key);
      await fixture.whenStable();
      expect(page.querySelector('h1')?.textContent).toContain(item.label);
    }
    app.changeView('Capital');
    app.setImportOpen(true);
    await fixture.whenStable();
    expect(page.querySelector('[role="dialog"] input[type="file"]')).toBeTruthy();
    app.closeDialog();
    await fixture.whenStable();
    expect(page.querySelector('[role="dialog"]')).toBeNull();
  });

  it('uses the selected date for Capital payments and LG balances', () => {
    const app = TestBed.createComponent(App).componentInstance;
    app.changeView('Reports');
    app.setReportEnd('2026-09-09');
    expect(app.remaining(capital)).toBe(4200000);
    app.setReportEnd('2026-09-10');
    expect(app.remaining(capital)).toBe(3000000);
    expect(app.remaining({ ...lg, closed: '2026-09-10' })).toBe(0);
    expect(app.remaining({ ...lg, end: '2026-09-10' })).toBe(350000);
    app.setReportEnd('2026-09-11');
    expect(app.remaining({ ...lg, end: '2026-09-10' })).toBe(0);
  });

  it('rejects an invalid contract date and non-finite amount', () => {
    const app = TestBed.createComponent(App).componentInstance;
    const original = service;
    app.openForm('Service');
    app.save({ ...original, id: 'TEST-INVALID', end: '2027-02-30' });
    expect(app.error()).toContain('วันที่');
    app.save({ ...original, id: 'TEST-INVALID', amount: Infinity });
    expect(app.error()).toContain('มูลค่า');
    expect(app.entries().some((row) => row.id === 'TEST-INVALID')).toBe(false);
  });

  it('opens renewal directly from an eligible service report row', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    const page = fixture.nativeElement as HTMLElement;
    app.changeView('Reports');
    app.entries.set([service, expiringService]);
    app.setReportEnd('2027-03-31');
    await fixture.whenStable();
    expect(page.querySelector('[aria-label="ต่อสัญญา TEST-SERVICE"]')).toBeNull();
    page.querySelector<HTMLButtonElement>('[aria-label="ต่อสัญญา TEST-RENEWAL"]')!.click();
    await fixture.whenStable();
    expect(app.detail()).toBeNull();
    expect(app.draft()).toMatchObject({ id: '', parent: 'TEST-RENEWAL' });
    expect(page.querySelector('#form-title')?.textContent).toContain('ต่อสัญญา');
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('สัญญาบริการ');
  });
});
