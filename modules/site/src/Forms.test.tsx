// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption, json } from '@qodalis/console-kit/testing';
import { pickRowAction, rowMenuItem, rowOf } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { form, submission } from './test/server';

afterEach(() => {
  unmountSite();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Ctx = Awaited<ReturnType<typeof open>>;
const open = (permissions?: string[], options = {}, path = '/s1?tab=forms') => renderSite(path, options, permissions);
const forms = (ctx: Ctx) => ctx.site.state.forms;
const dialog = () => screen.findByRole('dialog');
const saveButton = () => screen.getByRole('button', { name: 'Save form' }) as HTMLButtonElement;
const fieldRows = () => screen.getAllByRole('listitem').filter(li => /^Field \d+$/.test(li.getAttribute('aria-label') ?? ''));
const row = (n: number) => fieldRows()[n - 1];
const set = (scope: HTMLElement, label: RegExp | string, value: string) => fireEvent.change(within(scope).getByLabelText(label), { target: { value } });

async function newForm(ctx?: Ctx) {
  const c = ctx ?? (await open());
  await screen.findByText('Form f1');
  fireEvent.click(screen.getByRole('button', { name: 'New form' }));
  await dialog();
  return c;
}

describe('Forms list', () => {
  it('lists the forms with their fields, submissions and a badge for the new ones', async () => {
    await open(undefined, { forms: [form('f1', { name: 'Contact', submissionCount: 7, newCount: 3 }), form('f2', { name: 'Newsletter', fields: [], submissionCount: 0 })] });
    const r = (await screen.findByText('Contact')).closest('tr') as HTMLElement;
    expect(within(r).getByText('7')).toBeTruthy();
    expect(within(r).getByText('3 new')).toBeTruthy();
    expect(within(r).getByRole('button', { name: 'Open the 3 new submissions of Contact' })).toBeTruthy();
    const other = screen.getByText('Newsletter').closest('tr') as HTMLElement;
    expect(within(other).queryByText(/new$/)).toBeNull();
  });

  it('opens the new submissions from the badge', async () => {
    const ctx = await open(undefined, { forms: [form('f1', { name: 'Contact', submissionCount: 7, newCount: 3 })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Open the 3 new submissions of Contact' }));
    expect(ctx.fake.state.path).toContain('form=f1');
    expect(ctx.fake.state.path).toContain('status=new');
  });

  it('hides the submissions and the links of the new count without site:forms', async () => {
    await open(['site:read', 'site:edit'], { forms: [form('f1', { name: 'Contact', submissionCount: 7, newCount: 3 })] });
    const r = (await screen.findByText('Contact')).closest('tr') as HTMLElement;
    expect(within(r).queryByRole('button', { name: /^Submissions/ })).toBeNull();
    expect(within(r).queryByRole('button', { name: /new submissions/ })).toBeNull();
  });

  it('says what a form is when there are none', async () => {
    await open(undefined, { forms: [] });
    expect(await screen.findByText('No forms yet')).toBeTruthy();
  });

  it('is read-only without site:edit', async () => {
    await open(['site:read', 'site:forms']);
    await screen.findByText('Form f1');
    expect(screen.queryByRole('button', { name: 'New form' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Form f1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View Form f1' }));
    const d = await dialog();
    expect(within(d).getByLabelText(/^Label/).matches(':disabled')).toBe(true);
    expect((within(d).getByRole('button', { name: 'Save form' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(d).queryByRole('button', { name: 'Add field' })).toBeNull();
  });

  it('deletes a form after a confirmation', async () => {
    const ctx = await open();
    await screen.findByText('Form f1');
    await pickRowAction(rowOf('Form f1'), 'Delete');
    const d = await dialog();
    fireEvent.click(within(d).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(forms(ctx)).toHaveLength(0));
  });

  it('shows the pages that use a form when it cannot be deleted (409 in_use)', async () => {
    const usage = { pages: [{ id: 'p2', title: 'Contact us', path: '/contact' }], siteFields: [] };
    const ctx = await open(undefined, { override: (m, route) => (m === 'DELETE' && route === '/forms/f1' ? json({ error: 'in use', code: 'in_use', usage }, 409) : undefined) });
    await screen.findByText('Form f1');
    await pickRowAction(rowOf('Form f1'), 'Delete');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Form f1 is in use')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Contact us' }));
    expect(ctx.fake.state.path).toBe('/s1/pages/p2');
    expect(forms(ctx)).toHaveLength(1);
  });
});

describe('Form editor', () => {
  it('creates a form: Save stays disabled while it is invalid', async () => {
    const ctx = await newForm();
    expect(saveButton().disabled).toBe(true);
    const d = screen.getByRole('dialog');
    set(d, /^Name/, 'Contact');
    expect(saveButton().disabled).toBe(true); // the field has no label and name
    set(row(1), /^Label/, 'Your email');
    expect((within(row(1)).getByLabelText(/^Field name/) as HTMLInputElement).value).toBe('your_email');
    expect(saveButton().disabled).toBe(true); // messages
    set(d, /^Message after sending/, 'Thank you');
    set(d, /^Message when sending fails/, 'Try again');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(forms(ctx)).toHaveLength(2));
    expect(ctx.site.calls.find(c => c.method === 'POST' && c.path.endsWith('/sites/s1/forms'))?.body).toEqual({
      name: 'Contact',
      fields: [{ name: 'your_email', label: 'Your email', type: 'text', required: false }],
      submitLabel: 'Send',
      successMessage: 'Thank you',
      errorMessage: 'Try again',
      consentLabel: null,
      notify: false,
      moderation: true,
      retentionDays: 0,
      publicFields: [],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Contact')).toBeTruthy();
  });

  it('checks the field names: format, reserved, duplicate', async () => {
    await newForm();
    set(row(1), /^Label/, 'A');
    const name = () => within(row(1)).getByLabelText(/^Field name/) as HTMLInputElement;
    fireEvent.change(name(), { target: { value: 'Bad Name' } });
    expect(await within(row(1)).findByText(/lowercase letters, digits and _/)).toBeTruthy();
    for (const reserved of ['website', '_page', '_block', '_consent']) {
      fireEvent.change(name(), { target: { value: reserved } });
      expect(within(row(1)).getByText(/used by the form itself/)).toBeTruthy();
    }
    fireEvent.change(name(), { target: { value: 'a'.repeat(41) } });
    expect(within(row(1)).getByText(/lowercase letters/)).toBeTruthy();
    fireEvent.change(name(), { target: { value: 'email' } });
    expect(within(row(1)).queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    set(row(2), /^Label/, 'Again');
    fireEvent.change(within(row(2)).getByLabelText(/^Field name/), { target: { value: 'email' } });
    expect(within(row(2)).getByText('Another field already has this name')).toBeTruthy();
    expect(within(row(1)).getByText('Another field already has this name')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('adds up to 30 fields, removes one (never the last) and reorders', async () => {
    await newForm();
    expect((screen.getByRole('button', { name: 'Remove field 1' }) as HTMLButtonElement).disabled).toBe(true);
    set(row(1), /^Label/, 'First');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    set(row(2), /^Label/, 'Second');
    fireEvent.click(screen.getByRole('button', { name: 'Move field 2 up' }));
    expect(fieldRows().map(r => (within(r).getByLabelText(/^Label/) as HTMLInputElement).value)).toEqual(['Second', 'First']);
    expect((screen.getByRole('button', { name: 'Move field 1 up' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Move field 2 down' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove field 1' }));
    expect(fieldRows()).toHaveLength(1);
    for (let i = 0; i < 40; i++) {
      const add = screen.getByRole('button', { name: 'Add field' }) as HTMLButtonElement;
      if (add.disabled) break;
      fireEvent.click(add);
    }
    expect(fieldRows()).toHaveLength(30);
    expect(screen.getByText('30 of 30 fields')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add field' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks for the options of a choice field, one per line (1 to 50)', async () => {
    await newForm();
    set(row(1), /^Label/, 'Topic');
    await chooseOption(/^Type/, 'Choice');
    const options = within(row(1)).getByLabelText(/^Options/);
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(options, { target: { value: '   \n' } });
    fireEvent.blur(options);
    expect(await within(row(1)).findByText('Add at least one option')).toBeTruthy();
    fireEvent.change(options, { target: { value: Array.from({ length: 51 }, (_, i) => `o${i}`).join('\n') } });
    expect(within(row(1)).getByText('Use at most 50 options')).toBeTruthy();
    fireEvent.change(options, { target: { value: 'Sales\n Support \n\nOther' } });
    expect(within(row(1)).queryByRole('alert')).toBeNull();
  });

  it('checks the longest answer, the retention and the consent text', async () => {
    await newForm();
    const d = screen.getByRole('dialog');
    set(row(1), /^Longest answer/, 'abc');
    expect(within(row(1)).getByText('Use a whole number from 1 to 5,000')).toBeTruthy();
    set(row(1), /^Longest answer/, '120');
    expect(within(row(1)).queryByText(/whole number/)).toBeNull();
    const retention = within(d).getByLabelText(/^Keep submissions/);
    fireEvent.change(retention, { target: { value: '4000' } });
    fireEvent.blur(retention);
    expect(await within(d).findByText('Use a whole number from 0 to 3,650')).toBeTruthy();
    fireEvent.change(retention, { target: { value: '30' } });
    expect(within(d).queryByText('Use a whole number from 0 to 3,650')).toBeNull();
    // a checkbox takes no longest answer
    await chooseOption(/^Type/, 'Checkbox');
    expect(within(row(1)).queryByLabelText(/^Longest answer/)).toBeNull();
  });

  it('sends the options, the consent text, notify and the retention', async () => {
    const ctx = await newForm();
    const d = screen.getByRole('dialog');
    set(d, /^Name/, 'Support');
    set(row(1), /^Label/, 'Topic');
    await chooseOption(/^Type/, 'Choice');
    set(row(1), /^Options/, 'Sales\n Support \n\nOther');
    fireEvent.click(within(row(1)).getByRole('checkbox', { name: 'Required' }));
    set(row(1), /^Placeholder/, 'Pick one');
    set(d, /^Button text/, 'Ask');
    set(d, /^Message after sending/, 'Done');
    set(d, /^Message when sending fails/, 'Failed');
    set(d, /^Consent text/, ' I agree ');
    fireEvent.click(within(d).getByRole('switch', { name: 'Notify me of new submissions' }));
    set(d, /^Keep submissions/, '90');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(forms(ctx)).toHaveLength(2));
    expect(forms(ctx)[1]).toMatchObject({
      name: 'Support',
      fields: [{ name: 'topic', label: 'Topic', type: 'select', required: true, placeholder: 'Pick one', options: ['Sales', 'Support', 'Other'] }],
      submitLabel: 'Ask',
      consentLabel: 'I agree',
      notify: true,
      retentionDays: 90,
    });
  });

  it('edits a form and saves it', async () => {
    const ctx = await open();
    await screen.findByText('Form f1');
    fireEvent.click(screen.getByRole('button', { name: 'Form f1' }));
    const d = await dialog();
    expect(within(d).getByText('Edit Form f1')).toBeTruthy();
    expect((within(row(1)).getByLabelText(/^Label/) as HTMLInputElement).value).toBe('Email');
    expect((within(row(1)).getByLabelText(/^Field name/) as HTMLInputElement).value).toBe('email');
    set(d, /^Name/, 'Renamed');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(forms(ctx)[0].name).toBe('Renamed'));
    expect(ctx.fake.state.notices.at(-1)).toEqual({ message: 'Renamed saved', kind: 'success' });
  });

  it('shows a server refusal of a field', async () => {
    await open(undefined, { override: (m, route) => (m === 'PUT' && route === '/forms/f1' ? json({ error: 'Name is taken', code: 'invalid', field: 'name' }, 400) : undefined) });
    await screen.findByText('Form f1');
    fireEvent.click(screen.getByRole('button', { name: 'Form f1' }));
    const d = await dialog();
    set(d, /^Name/, 'Other');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    expect(await within(d).findByText('Name is taken')).toBeTruthy();
  });
});

describe('Moderation and fields set by a flow', () => {
  it('saves "Review entries before they appear" and a field filled in by a flow', async () => {
    const ctx = await newForm();
    const d = screen.getByRole('dialog');
    set(d, /^Name/, 'Quotes');
    set(row(1), /^Label/, 'Topic');
    set(d, /^Message after sending/, 'Thanks');
    set(d, /^Message when sending fails/, 'Oops');
    const review = within(d).getByRole('switch', { name: 'Review entries before they appear' });
    expect(review.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(review);
    fireEvent.click(within(row(1)).getByRole('checkbox', { name: 'Required' }));
    fireEvent.click(within(row(1)).getByRole('checkbox', { name: 'Filled in by a flow' }));
    expect((within(row(1)).getByRole('checkbox', { name: 'Required' }) as HTMLInputElement).disabled).toBe(true);
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(forms(ctx)).toHaveLength(2));
    expect(forms(ctx)[1]).toMatchObject({ moderation: false, fields: [{ name: 'topic', required: false, setByFlow: true }] });
  });

  it('reads moderation on for a form that does not say', async () => {
    await open();
    await screen.findByText('Form f1');
    fireEvent.click(screen.getByRole('button', { name: 'Form f1' }));
    const d = await dialog();
    expect(within(d).getByRole('switch', { name: 'Review entries before they appear' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('Submissions', () => {
  const rows = [
    submission('x1', { data: { email: 'a@example.com' }, pagePath: '/contact' }),
    submission('x2', { status: 'read', data: { email: 'b@example.com' } }),
    submission('x3', { status: 'spam', data: { email: 'c@example.com' } }),
  ];
  const at = '/s1?tab=forms&form=f1';

  it('opens from the form row and lists the submissions with the form fields as columns', async () => {
    const ctx = await open(undefined, { submissions: rows });
    await screen.findByText('Form f1');
    await pickRowAction(rowOf('Form f1'), 'Submissions');
    expect(await screen.findByRole('columnheader', { name: 'Email' })).toBeTruthy();
    expect(ctx.fake.state.path).toContain('form=f1');
    expect(screen.getByText('a@example.com')).toBeTruthy();
    expect(screen.getByText('/contact')).toBeTruthy();
    expect(screen.getAllByText('New').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    expect(await screen.findByText('Form f1')).toBeTruthy();
    expect(ctx.fake.state.path).not.toContain('form=');
  });

  it('filters by status through the query', async () => {
    const ctx = await open(undefined, { submissions: rows }, at);
    await screen.findByText('a@example.com');
    await chooseOption('Status', 'Spam');
    await waitFor(() => expect(ctx.site.calls.some(c => c.path.includes('/submissions?') && c.path.includes('status=spam'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('a@example.com')).toBeNull());
    expect(screen.getByText('c@example.com')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('status=spam');
  });

  it('starts filtered by the status in the address', async () => {
    await open(undefined, { submissions: rows }, `${at}&status=read`);
    expect(await screen.findByText('b@example.com')).toBeTruthy();
    expect(screen.queryByText('a@example.com')).toBeNull();
  });

  it('says so when no submission has the status, and when there are none', async () => {
    await open(undefined, { submissions: [rows[0]] }, `${at}&status=spam`);
    expect(await screen.findByText('No submission has this status')).toBeTruthy();
    unmountSite();
    await open(undefined, { submissions: [] }, at);
    expect(await screen.findByText('No submissions yet')).toBeTruthy();
  });

  it('shows a submission in a panel and marks it read, spam or new', async () => {
    const ctx = await open(undefined, { submissions: rows }, at);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open the submission of/ }))[0]);
    const panel = await screen.findByRole('complementary');
    expect(within(panel).getByText('a@example.com')).toBeTruthy();
    expect(within(panel).getByText('/contact')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Mark as new' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('read'));
    expect(ctx.site.calls.find(c => c.method === 'PATCH' && c.path.endsWith('/submissions/x1'))?.body).toEqual({ status: 'read' });
    expect(await within(panel).findByRole('button', { name: 'Mark as new' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Mark as spam' }));
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('spam'));
  });

  it('marks a submission from its row', async () => {
    const ctx = await open(undefined, { submissions: [rows[1]] }, at);
    await screen.findByText('b@example.com');
    await pickRowAction(rowOf('b@example.com'), 'Mark as new');
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('new'));
  });

  it('deletes after a confirmation', async () => {
    const ctx = await open(undefined, { submissions: rows }, at);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open the submission of/ }))[0]);
    const panel = await screen.findByRole('complementary');
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(ctx.site.state.submissions.map(s => s.id)).toEqual(['x2', 'x3']));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.queryByText('a@example.com')).toBeNull();
  });

  it('shows the new statuses as badges, filters by them and rejects from the row', async () => {
    const ctx = await open(undefined, { submissions: [rows[0], submission('x4', { status: 'rejected', data: { email: 'd@example.com' } }), submission('x5', { status: 'done', data: { email: 'e@example.com' } })] }, at);
    await screen.findByText('d@example.com');
    expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
    await pickRowAction(rowOf('a@example.com'), 'Reject');
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('rejected'));
    await chooseOption('Status', 'Done');
    await waitFor(() => expect(ctx.site.calls.some(c => c.path.includes('status=done'))).toBe(true));
  });

  it('marks several submissions at once', async () => {
    const ctx = await open(undefined, { submissions: rows }, at);
    await screen.findByText('a@example.com');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    expect(await screen.findByText('3 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(ctx.site.state.submissions.map(s => s.status)).toEqual(['rejected', 'rejected', 'rejected']));
  });

  it('edits the values of the fields a flow fills in', async () => {
    const withFlow = form('f1', { fields: [{ name: 'email', label: 'Email', type: 'email', required: true }, { name: 'estimate', label: 'Estimate', type: 'text', required: false, setByFlow: true } as never] });
    const ctx = await open(undefined, { forms: [withFlow], submissions: [rows[0]] }, at);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open the submission of/ }))[0]);
    const panel = await screen.findByRole('complementary');
    expect(within(panel).getByText('Filled in by a flow')).toBeTruthy();
    const save = within(panel).getByRole('button', { name: 'Save values' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(panel).getByLabelText('Estimate'), { target: { value: '120' } });
    fireEvent.click(save);
    await waitFor(() => expect(ctx.site.calls.find(c => c.method === 'PUT' && c.path.endsWith('/submissions/x1/values'))?.body).toEqual({ values: { estimate: '120' } }));
  });

  it('exports the CSV', async () => {
    const created: Blob[] = [];
    class FakeURL extends URL {
      static createObjectURL = (b: Blob) => (created.push(b), 'blob:csv');
      static revokeObjectURL = () => undefined;
    }
    vi.stubGlobal('URL', FakeURL);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('form_f1-submissions.csv');
    });
    const ctx = await open(undefined, { submissions: rows }, at);
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(ctx.site.calls.some(c => c.path.endsWith('/forms/f1/submissions/export'))).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0].size).toBeGreaterThan(0);
  });

  it('is not shown without site:forms (the form list instead)', async () => {
    await open(['site:read', 'site:edit'], { submissions: rows }, at);
    expect(await screen.findByText('Form f1')).toBeTruthy();
    expect(screen.queryByText('a@example.com')).toBeNull();
  });

  it('shows a failure with a way back', async () => {
    await open(undefined, { override: (m, route) => (route === '/forms/f1/submissions' ? json({ error: 'boom', code: 'x' }, 500) : undefined) }, at);
    expect(await screen.findByText('Could not load the submissions')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to forms' })).toBeTruthy();
  });
});
