// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { chooseOption } from '@qodalis/console-kit/testing';
import { pickRowAction, rowMenuItem } from './test/rowMenu';
import { renderSite, unmountSite } from './test/mount';
import { form, submission } from './test/server';

afterEach(unmountSite);

const TWO = [
  { name: 'name', label: 'Name', type: 'text' as const, required: true },
  { name: 'email', label: 'Email', type: 'email' as const, required: true },
];
const dialog = () => screen.findByRole('dialog');
const saveButton = () => screen.getByRole('button', { name: 'Save form' }) as HTMLButtonElement;
const section = (d: HTMLElement) => within(d).getByRole('group', { name: 'Show on the site' });
const tick = (d: HTMLElement, name: string) => fireEvent.click(within(section(d)).getByRole('checkbox', { name }));

async function edit(options = {}) {
  const ctx = await renderSite('/s1?tab=forms', { forms: [form('f1', { name: 'Reviews', fields: TWO, ...options })] });
  await screen.findByText('Reviews');
  fireEvent.click(screen.getByRole('button', { name: 'Reviews' }));
  return { ctx, d: await dialog() };
}

describe('the "Show on the site" section of a form', () => {
  it('lists the form fields as checkboxes with the explanation', async () => {
    const { d } = await edit();
    expect(within(section(d)).getAllByRole('checkbox').map(c => c.getAttribute('aria-label') ?? c.closest('label')?.textContent)).toEqual(['Name (name)', 'Email (email)']);
    expect(within(section(d)).getByText(/Approved entries become public on the site/)).toBeTruthy();
    expect(within(section(d)).getByText('Only ticked fields are shown. Entries are shown only after you approve them.')).toBeTruthy();
  });

  it('sends the ticked fields', async () => {
    const { ctx, d } = await edit();
    tick(d, 'Name (name)');
    expect(within(d).getByText(/The collection is forms\/f1/)).toBeTruthy();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(ctx.site.state.forms[0].publicFields).toEqual(['name']));
    expect(ctx.site.calls.find(c => c.method === 'PUT' && c.path.endsWith('/forms/f1'))?.body).toMatchObject({ publicFields: ['name'] });
  });

  it('disables the checkboxes of the reserved names id and createdAt, with the reason', async () => {
    const { d } = await edit({ fields: [...TWO, { name: 'id', label: 'Ref', type: 'text' as const, required: false }, { name: 'createdAt', label: 'When', type: 'text' as const, required: false }] });
    for (const name of ['Ref (id)', 'When (createdAt)']) expect((within(section(d)).getByRole('checkbox', { name }) as HTMLInputElement).disabled).toBe(true);
    expect((within(section(d)).getByRole('checkbox', { name: 'Name (name)' }) as HTMLInputElement).disabled).toBe(false);
    expect(within(section(d)).getAllByText(/is used by the collection itself/)).toHaveLength(2);
  });

  it('starts from the saved public fields and unticks one', async () => {
    const { ctx, d } = await edit({ publicFields: ['name', 'email'] });
    expect((within(section(d)).getByRole('checkbox', { name: 'Email (email)' }) as HTMLInputElement).checked).toBe(true);
    tick(d, 'Email (email)');
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(ctx.site.state.forms[0].publicFields).toEqual(['name']));
  });

  it('drops a public field when its field is removed or renamed, and keeps Save usable', async () => {
    const { ctx, d } = await edit({ publicFields: ['name', 'email'] });
    fireEvent.click(within(d).getByRole('button', { name: 'Remove field 1' }));
    expect(within(section(d)).queryByRole('checkbox', { name: /Name/ })).toBeNull();
    fireEvent.change(within(d).getByLabelText(/^Field name/), { target: { value: 'mail' } });
    expect((within(section(d)).getByRole('checkbox', { name: /mail/ }) as HTMLInputElement).checked).toBe(false);
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(ctx.site.state.forms[0].fields).toHaveLength(1));
    expect(ctx.site.state.forms[0].publicFields).toEqual([]);
  });

  it('is only readable without site:edit', async () => {
    await renderSite('/s1?tab=forms', { forms: [form('f1', { name: 'Reviews', fields: TWO, publicFields: ['name'] })] }, ['site:read', 'site:forms']);
    await screen.findByText('Reviews');
    fireEvent.click(screen.getByRole('button', { name: 'View Reviews' }));
    const d = await dialog();
    const boxes = within(section(d)).getAllByRole('checkbox') as HTMLInputElement[];
    expect(boxes.every(b => b.disabled)).toBe(true);
  });

  it('marks a form with public fields in the list', async () => {
    await renderSite('/s1?tab=forms', { forms: [form('f1', { name: 'Reviews', publicFields: ['email'] }), form('f2', { name: 'Contact' })] });
    const withPublic = (await screen.findByText('Reviews')).closest('tr') as HTMLElement;
    expect(within(withPublic).getByText('Public')).toBeTruthy();
    expect(within(screen.getByText('Contact').closest('tr') as HTMLElement).queryByText('Public')).toBeNull();
  });
});

describe('approving submissions', () => {
  const rows = () => [
    submission('x1', { data: { email: 'a@example.com' } }),
    submission('x2', { status: 'approved', data: { email: 'b@example.com' } }),
    submission('x3', { status: 'read', data: { email: 'c@example.com' } }),
  ];
  const at = '/s1?tab=forms&form=f1';
  const open = (publicFields: string[], extra = {}) => renderSite(at, { forms: [form('f1', { publicFields })], submissions: rows(), ...extra });

  it('explains what is public, shows the Approved badge and filters by approved', async () => {
    const ctx = await open(['email']);
    expect(await screen.findByText(/Approved entries are public on the site. Only these fields are shown: Email/)).toBeTruthy();
    const approved = (await screen.findByText('b@example.com')).closest('tr') as HTMLElement;
    expect(within(approved).getAllByText('Approved').length).toBeGreaterThan(0);
    await chooseOption('Status', 'Approved');
    await waitFor(() => expect(ctx.site.calls.some(c => c.path.includes('/submissions?') && c.path.includes('status=approved'))).toBe(true));
    await waitFor(() => expect(screen.queryByText('a@example.com')).toBeNull());
    expect(screen.getByText('b@example.com')).toBeTruthy();
    expect(ctx.fake.state.path).toContain('status=approved');
  });

  it('approves from the detail panel (PATCH status approved)', async () => {
    const ctx = await open(['email']);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open the submission of/ }))[0]);
    const panel = await screen.findByRole('complementary');
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('approved'));
    expect(ctx.site.calls.find(c => c.method === 'PATCH' && c.path.endsWith('/submissions/x1'))?.body).toEqual({ status: 'approved' });
    expect(await within(panel).findByRole('button', { name: 'Unapprove' })).toBeTruthy();
  });

  it('approves from the row actions, next to Mark as read, without opening the entry', async () => {
    const ctx = await open(['email']);
    await screen.findByText('a@example.com');
    const group = screen.getAllByRole('group', { name: /^Actions for the submission of/ })[0];
    expect(await rowMenuItem(group, 'Mark as read')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await pickRowAction(group, 'Approve');
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('approved'));
    expect(ctx.site.calls.find(c => c.method === 'PATCH')?.body).toEqual({ status: 'approved' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(await rowMenuItem(screen.getAllByRole('group', { name: /^Actions for the submission of/ })[0], 'Unapprove')).toBeTruthy();
  });

  it('unapproves back to read, from the row actions', async () => {
    const ctx = await open(['email'], { submissions: [submission('x2', { status: 'approved', data: { email: 'b@example.com' } })] });
    await screen.findByText('b@example.com');
    const group = screen.getByRole('group', { name: /^Actions for the submission of/ });
    await pickRowAction(group, 'Unapprove');
    await waitFor(() => expect(ctx.site.state.submissions[0].status).toBe('read'));
    expect(ctx.site.calls.find(c => c.method === 'PATCH')?.body).toEqual({ status: 'read' });
  });

  it('hides Approve and says what to do first when the form has no public fields', async () => {
    await open([], { submissions: [submission('x1', { data: { email: 'a@example.com' } })] });
    await screen.findByText('a@example.com');
    expect(screen.getByText('Tick the public fields in the form first to approve entries for the site.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Open the submission of/ }));
    const panel = await screen.findByRole('complementary');
    expect(within(panel).queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Mark as read' })).toBeTruthy();
  });
});
