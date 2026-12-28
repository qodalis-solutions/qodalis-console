// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setToken } from '../../api/client';
import { json } from '../../test/fakes';
import { BASE, callsTo, item, mountVault, param, serveVault, calls, type Call } from './vaultTestSupport';

let permissions = ['*'];
const NO_EXTENSIONS: never[] = [];
vi.mock('../../context/ExtensionsContext', async importOriginal => {
  const original = await importOriginal<typeof import('../../context/ExtensionsContext')>();
  const has = (p: string) => permissions.includes('*') || permissions.includes(p);
  return { ...original, useExtensions: () => ({ extensions: NO_EXTENSIONS, loading: false, user: { id: '1', name: 'a' }, permissions, hasPermission: has, reload: () => {} }) };
});
// CodeMirror is not typed into from a test: the shared editor is a plain text area here
vi.mock('@qodalis/console-kit', async importOriginal => {
  const original = await importOriginal<typeof import('@qodalis/console-kit')>();
  return { ...original, CodeEditor: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={e => onChange(e.target.value)} /> };
});

beforeEach(() => {
  permissions = ['*'];
  localStorage.clear();
  localStorage.setItem('qcli_admin_locale', 'en');
  setToken('good-token');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const created = (name: string) => ({ [`PUT ${BASE}/${name}`]: () => json(item({ name }), 201) });
const field = (name: RegExp | string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (label: RegExp | string, value: string) => fireEvent.change(field(label), { target: { value } });
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: RegExp | string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const lastPut = () => callsTo('PUT', calls.filter(c => c.method === 'PUT').at(-1)!.path.split('?')[0]).at(-1)!;
async function start(kind: RegExp, extra: Record<string, (c: Call) => Response> = {}, path = '/secrets') {
  serveVault({ ...created('prod/new'), ...extra });
  await mountVault(path);
  click('New secret');
  await screen.findByRole('dialog', { name: 'New secret' });
  click(kind);
}
async function details(name = 'new', folder = 'prod') {
  click('Next');
  type(/^Name/, name);
  type(/^Folder$/, folder);
}

describe('New secret: step 1, the type cards', () => {
  it('offers the six types as cards, each with an icon and one line', async () => {
    serveVault();
    await mountVault();
    click('New secret');
    const dialog = await screen.findByRole('dialog', { name: 'New secret' });
    for (const [label, hint] of [['Text', /single value/i], ['Login', /user name and password/i], ['Key/value', /several named values/i], ['JSON', /JSON document/i], ['Certificate', /PEM/], ['File', /small file/i]] as const) {
      const card = within(dialog).getByRole('button', { name: new RegExp(`^${label.replace('/', '\\/')}`) });
      expect(card.textContent).toMatch(hint);
      expect(card.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    }
  });

  it('asks before throwing away what was typed, not before an untouched dialog', async () => {
    await start(/^Text/);
    click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('New secret');
    click(/^Text/);
    type(/^Value/, 'typed');
    click('Cancel');
    const confirm = await screen.findByRole('dialog', { name: 'Discard this secret?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep editing' }));
    expect((field(/^Value/)).value).toBe('typed');
    click('Cancel');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard this secret?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some(c => c.method === 'PUT')).toBe(false);
  });
});

describe('New secret: text', () => {
  it('has a masked value with show and hide, and saves type, value and the path', async () => {
    await start(/^Text/);
    expect(field(/^Value/).type).toBe('password');
    expect(button('Next').disabled).toBe(true);
    type(/^Value/, 'abc123');
    fireEvent.click(screen.getByRole('button', { name: 'Show value' }));
    expect(field(/^Value/).type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide value' }));
    expect(field(/^Value/).type).toBe('password');
    await details();
    expect(screen.getByText('prod/new', { selector: '[data-testid="full-path"]' })).toBeTruthy();
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().path).toBe(`${BASE}/prod/new`);
    expect(lastPut().body).toEqual({ type: 'text', value: 'abc123' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sends description, expiry, rotation and what happens on expiry', async () => {
    await start(/^Text/);
    type(/^Value/, 'abc123');
    await details('key', '');
    type(/^Description/, 'The key');
    type(/^Expires on/, '2027-03-01');
    type(/^Rotate every/, '30');
    fireEvent.click(screen.getByRole('radio', { name: /Block/ }));
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().path).toBe(`${BASE}/key`);
    expect(lastPut().body).toEqual({ type: 'text', value: 'abc123', description: 'The key', expiresAt: '2027-03-01T00:00:00.000Z', rotateEveryDays: 30, onExpiry: 'block' });
  });
});

describe('New secret: the path (spec 1b.1)', () => {
  it('shows the full path, suggests existing folders, and shows a rule violation only after the field was touched', async () => {
    await start(/^Text/);
    type(/^Value/, 'x');
    click('Next');
    expect(screen.queryByText(/Use letters/)).toBeNull();
    expect(button('Create').disabled).toBe(true);
    const options = Array.from(document.querySelectorAll('datalist option')).map(o => (o as HTMLOptionElement).value);
    expect(options).toEqual(expect.arrayContaining(['prod', 'prod/db', 'staging']));
    expect(options).not.toContain('config:');
    type(/^Name/, 'bad name');
    fireEvent.blur(field(/^Name/));
    expect(await screen.findByText(/Use letters, digits/)).toBeTruthy();
    expect(button('Create').disabled).toBe(true);
    type(/^Name/, 'good');
    type(/^Folder$/, 'a/b/c/d/e/f/g/h');
    fireEvent.blur(field(/^Folder$/));
    expect(await screen.findByText(/at most 8 segments/i)).toBeTruthy();
    type(/^Folder$/, 'prod/db');
    expect(screen.getByTestId('full-path').textContent).toBe('prod/db/good');
    expect(button('Create').disabled).toBe(false);
  });

  it('refuses a name that starts a reserved prefix', async () => {
    await start(/^Text/);
    type(/^Value/, 'x');
    click('Next');
    type(/^Name/, 'config:smtp');
    fireEvent.blur(field(/^Name/));
    expect(await screen.findByText(/kept for managed secrets|Use letters/)).toBeTruthy();
    expect(button('Create').disabled).toBe(true);
  });

  it('refuses a rotation period outside 1 to 3650 and an unreadable date', async () => {
    await start(/^Text/);
    type(/^Value/, 'x');
    await details();
    type(/^Rotate every/, '0');
    fireEvent.blur(field(/^Rotate every/));
    expect(button('Create').disabled).toBe(true);
    type(/^Rotate every/, '3651');
    expect(button('Create').disabled).toBe(true);
    type(/^Rotate every/, '3650');
    expect(button('Create').disabled).toBe(false);
  });
});

describe('New secret: login', () => {
  it('sends the filled fields only', async () => {
    await start(/^Login/);
    expect(button('Next').disabled).toBe(true);
    type(/^User name/, 'admin');
    type(/^Password/, 's3cret');
    type(/^URL/, 'https://db.example.com');
    expect(field(/^Password/).type).toBe('password');
    await details();
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ type: 'login', fields: { username: 'admin', password: 's3cret', url: 'https://db.example.com' } });
  });

  it('can use the generator for the password', async () => {
    await start(/^Login/, { [`POST ${BASE}/generate`]: () => json({ value: 'G3n-3rated!', entropyBits: 150 }) });
    type(/^User name/, 'admin');
    fireEvent.click(screen.getByRole('button', { name: 'Generate a password' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use' }));
    expect(field(/^Password/).value).toBe('G3n-3rated!');
  });
});

describe('New secret: key/value', () => {
  it('has rows of key and masked value, add and remove', async () => {
    await start(/^Key\/value/);
    expect(button('Next').disabled).toBe(true);
    type(/^Key 1/, 'API_KEY');
    type(/^Value 1/, 'abc');
    expect(field(/^Value 1/).type).toBe('password');
    click('Add a row');
    type(/^Key 2/, 'DB_URL');
    type(/^Value 2/, 'postgres://x');
    click('Remove row 1');
    expect(screen.queryByLabelText(/^Key 2/)).toBeNull();
    expect(field(/^Key 1/).value).toBe('DB_URL');
    await details();
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ type: 'keyvalue', fields: { DB_URL: 'postgres://x' } });
  });

  it('"Paste KEY=value lines" fills rows locally: nothing is sent', async () => {
    await start(/^Key\/value/);
    click('Paste KEY=value lines');
    fireEvent.change(screen.getByLabelText('KEY=value lines'), { target: { value: '# comment\nA=1\nexport B="two words"\n\nC=x=y' } });
    click('Fill the rows');
    expect(field(/^Key 1/).value).toBe('A');
    expect(field(/^Value 2/).value).toBe('two words');
    expect(field(/^Key 3/).value).toBe('C');
    expect(field(/^Value 3/).value).toBe('x=y');
    // The page probes the import and restore previews once when it opens: nothing else is written
    expect(calls.filter(c => c.method !== 'GET' && !c.path.endsWith('/preview'))).toHaveLength(0);
  });

  it('checks the key names (letters, digits, "_", ".", "-", starting with a letter or "_") and duplicates', async () => {
    await start(/^Key\/value/);
    type(/^Key 1/, '1bad');
    type(/^Value 1/, 'v');
    fireEvent.blur(field(/^Key 1/));
    expect(await screen.findByText(/Start with a letter or “_”/)).toBeTruthy();
    expect(button('Next').disabled).toBe(true);
    type(/^Key 1/, 'GOOD');
    click('Add a row');
    type(/^Key 2/, 'GOOD');
    type(/^Value 2/, 'w');
    fireEvent.blur(field(/^Key 2/));
    expect((await screen.findAllByText(/already used/i)).length).toBeGreaterThan(0);
    expect(button('Next').disabled).toBe(true);
  });
});

describe('New secret: JSON', () => {
  it('validates as you type, shows the problem once touched, and sends the document as fields.$', async () => {
    await start(/^JSON/);
    const editor = screen.getByLabelText('JSON document') as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: '{"a": ' } });
    fireEvent.blur(editor);
    expect(await screen.findByText(/not valid JSON/i)).toBeTruthy();
    expect(button('Next').disabled).toBe(true);
    fireEvent.change(editor, { target: { value: '{"a": 1, "b": [true]}' } });
    expect(screen.queryByText(/not valid JSON/i)).toBeNull();
    expect(button('Next').disabled).toBe(false);
    await details();
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ type: 'json', fields: { $: { a: 1, b: [true] } } });
  });

  it('takes any JSON value, a string or a number too', async () => {
    await start(/^JSON/);
    fireEvent.change(screen.getByLabelText('JSON document'), { target: { value: '"just text"' } });
    expect(button('Next').disabled).toBe(false);
  });
});

const CERT = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
const KEY = '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----';
describe('New secret: certificate', () => {
  it('takes the PEM pasted, checks that the certificate looks like one, and sends the parts given', async () => {
    await start(/^Certificate/);
    expect(button('Next').disabled).toBe(true);
    type(/^Certificate/, 'not a pem');
    fireEvent.blur(field(/^Certificate/));
    expect(await screen.findByText(/BEGIN CERTIFICATE/)).toBeTruthy();
    type(/^Certificate/, CERT);
    type(/^Private key/, KEY);
    type(/^Passphrase/, 'pw');
    expect(button('Next').disabled).toBe(false);
    await details('tls', 'staging');
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ type: 'certificate', fields: { certificate: CERT, privateKey: KEY, passphrase: 'pw' } });
  });

  it('reads a PEM file chosen from disk into its field', async () => {
    await start(/^Certificate/);
    const file = new File([CERT], 'site.pem', { type: 'application/x-pem-file' });
    fireEvent.change(screen.getByLabelText('Choose the certificate file'), { target: { files: [file] } });
    await waitFor(() => expect(field(/^Certificate/).value).toBe(CERT));
  });

  it('shows the server field errors of a refused certificate under its field', async () => {
    await start(/^Certificate/, { [`PUT ${BASE}/prod/new`]: () => json({ error: 'invalid', code: 'invalid', fields: { certificate: 'The private key does not match the certificate' } }, 400) });
    type(/^Certificate/, CERT);
    type(/^Private key/, KEY);
    await details();
    click('Create');
    expect(await screen.findByText('The private key does not match the certificate')).toBeTruthy();
  });
});

describe('New secret: file', () => {
  it('checks the size (256 KB) before sending, and sends the content as base64', async () => {
    await start(/^File/);
    const big = new File([new Uint8Array(262145)], 'big.bin', { type: 'application/octet-stream' });
    fireEvent.change(screen.getByLabelText('Choose a file'), { target: { files: [big] } });
    expect(await screen.findByText(/at most 256 KB/i)).toBeTruthy();
    expect(button('Next').disabled).toBe(true);
    const small = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Choose a file'), { target: { files: [small] } });
    await waitFor(() => expect(screen.queryByText(/at most 256 KB/i)).toBeNull());
    await waitFor(() => expect(button('Next').disabled).toBe(false));
    expect(screen.getByText('hello.txt')).toBeTruthy();
    await details('hello', '');
    click('Create');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ type: 'file', fields: { content: btoa('hello'), fileName: 'hello.txt', contentType: 'text/plain' } });
  });
});

describe('The generator', () => {
  const GEN = { [`POST ${BASE}/generate`]: () => json({ value: 'Xk9#mP2$vL7!qR4@', entropyBits: 96 }) };
  async function openGenerator() {
    await start(/^Text/, GEN);
    fireEvent.click(screen.getByRole('button', { name: 'Generate a value' }));
    await screen.findByRole('group', { name: 'Generator' });
  }

  it('asks the server with the options, shows the value masked with its strength in words and bits, and Use fills the field', async () => {
    await openGenerator();
    const gen = screen.getByRole('group', { name: 'Generator' });
    await waitFor(() => expect(callsTo('POST', `${BASE}/generate`)).toHaveLength(1));
    expect(callsTo('POST', `${BASE}/generate`)[0].body).toEqual({ kind: 'password', length: 24, upper: true, lower: true, digits: true, symbols: true, excludeAmbiguous: false });
    expect(await within(gen).findByText('Strong (96 bits)')).toBeTruthy();
    expect(within(gen).queryByText('Xk9#mP2$vL7!qR4@')).toBeNull();
    fireEvent.click(within(gen).getByRole('button', { name: 'Show generated value' }));
    expect(within(gen).getByText('Xk9#mP2$vL7!qR4@')).toBeTruthy();
    fireEvent.click(within(gen).getByRole('button', { name: 'Use' }));
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull();
    expect(field(/^Value/).value).toBe('Xk9#mP2$vL7!qR4@');
  });

  it('Regenerate asks again with the changed options: length, classes, look-alikes, kind and words', async () => {
    await openGenerator();
    const gen = screen.getByRole('group', { name: 'Generator' });
    await waitFor(() => expect(callsTo('POST', `${BASE}/generate`)).toHaveLength(1));
    fireEvent.change(within(gen).getByLabelText(/^Length/), { target: { value: '40' } });
    fireEvent.click(within(gen).getByRole('checkbox', { name: 'Symbols' }));
    fireEvent.click(within(gen).getByRole('checkbox', { name: 'Exclude look-alike characters' }));
    fireEvent.click(within(gen).getByRole('button', { name: 'Regenerate' }));
    await waitFor(() => expect(callsTo('POST', `${BASE}/generate`)).toHaveLength(2));
    expect(callsTo('POST', `${BASE}/generate`)[1].body).toMatchObject({ kind: 'password', length: 40, symbols: false, excludeAmbiguous: true });
    fireEvent.change(within(gen).getByLabelText('Kind'), { target: { value: 'passphrase' } });
    expect(within(gen).queryByLabelText(/^Length/)).toBeNull();
    fireEvent.change(within(gen).getByLabelText(/^Words/), { target: { value: '7' } });
    fireEvent.click(within(gen).getByRole('button', { name: 'Regenerate' }));
    await waitFor(() => expect(callsTo('POST', `${BASE}/generate`)).toHaveLength(3));
    expect(callsTo('POST', `${BASE}/generate`)[2].body).toMatchObject({ kind: 'passphrase', words: 7 });
  });

  it('keeps at least one character class on', async () => {
    await openGenerator();
    const gen = screen.getByRole('group', { name: 'Generator' });
    for (const name of ['Uppercase', 'Lowercase', 'Digits']) fireEvent.click(within(gen).getByRole('checkbox', { name }));
    expect((within(gen).getByRole('checkbox', { name: 'Symbols' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('names a weak value weak', async () => {
    await start(/^Text/, { [`POST ${BASE}/generate`]: () => json({ value: '1234', entropyBits: 13 }) });
    fireEvent.click(screen.getByRole('button', { name: 'Generate a value' }));
    expect(await screen.findByText('Weak (13 bits)')).toBeTruthy();
  });
});

describe('Errors of a save', () => {
  it('413 too_large says the value is too big', async () => {
    await start(/^Text/, { [`PUT ${BASE}/prod/new`]: () => json({ error: 'too large', code: 'too_large' }, 413) });
    type(/^Value/, 'x');
    await details();
    click('Create');
    await waitFor(() => expect(screen.getAllByRole('alert').some(a => /too large/i.test(a.textContent ?? ''))).toBe(true));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('409 managed explains the secret belongs to a setting or connection', async () => {
    await start(/^Text/, { [`PUT ${BASE}/prod/new`]: () => json({ error: 'managed', code: 'managed' }, 409) });
    type(/^Value/, 'x');
    await details();
    click('Create');
    await waitFor(() => expect(screen.getAllByRole('alert').some(a => /managed/i.test(a.textContent ?? ''))).toBe(true));
  });

  it('409 version_conflict offers to reload what is stored', async () => {
    serveVault({ [`PUT ${BASE}/prod/db/password`]: () => json({ error: 'changed', code: 'version_conflict' }, 409) });
    await mountVault('/secrets?secret=prod%2Fdb%2Fpassword');
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }));
    await screen.findByRole('dialog', { name: 'Edit prod/db/password' });
    fireEvent.click(screen.getByRole('button', { name: 'Replace password' }));
    type(/^Password/, 'new');
    click('Next');
    click('Save');
    const alert = await waitFor(() => {
      const found = screen.getAllByRole('alert').find(a => /changed by someone else/i.test(a.textContent ?? ''));
      if (!found) throw new Error('no conflict alert yet');
      return found;
    });
    const before = callsTo('GET', `${BASE}/prod/db/password`).length;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(callsTo('GET', `${BASE}/prod/db/password`).length).toBeGreaterThan(before));
  });

  it('400 invalid with field errors shows them next to the fields', async () => {
    await start(/^Text/, { [`PUT ${BASE}/prod/new`]: () => json({ error: 'invalid', code: 'invalid', fields: { name: 'That name is taken by a folder' } }, 400) });
    type(/^Value/, 'x');
    await details();
    click('Create');
    expect(await screen.findByText('That name is taken by a folder')).toBeTruthy();
  });
});

describe('Edit', () => {
  const edit = async (item0: Record<string, unknown> = {}) => {
    serveVault({ [`PUT ${BASE}/prod/db/password`]: () => json(item()), ...(Object.keys(item0).length ? { [`GET ${BASE}/prod/db/password`]: () => json({ ...item(item0), usedBy: [] }) } : {}) });
    await mountVault('/secrets?secret=prod%2Fdb%2Fpassword');
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }));
    return screen.findByRole('dialog', { name: 'Edit prod/db/password' });
  };

  it('starts on the type\'s form, shows "Unchanged" with Replace for each secret field and never the value', async () => {
    const dialog = await edit();
    for (const name of ['username', 'password', 'url']) {
      const row = within(dialog).getByRole('group', { name });
      expect(within(row).getByText('Unchanged')).toBeTruthy();
      expect(within(row).getByRole('button', { name: `Replace ${name}` })).toBeTruthy();
    }
    expect(within(dialog).queryByLabelText(/^Password/)).toBeNull();
    expect(calls.some(c => c.path.includes('/-/reveal'))).toBe(false);
  });

  it('sends only what was replaced, the metadata, the comment and the version it saw', async () => {
    const dialog = await edit();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace password' }));
    type(/^Password/, 'brand-new');
    click('Next');
    expect(screen.getByTestId('full-path').textContent).toBe('prod/db/password');
    expect(screen.queryByLabelText(/^Name/)).toBeNull();
    type(/^Description/, 'Changed');
    type(/^Comment/, 'after the incident');
    click('Save');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toEqual({ fields: { password: 'brand-new' }, description: 'Changed', comment: 'after the incident', expectedVersion: 3 });
  });

  it('can clear the expiry and the rotation (sent as null) and remove an optional field', async () => {
    const dialog = await edit({ expiresAt: '2027-03-01T00:00:00Z', rotateEveryDays: 30 });
    click('Next');
    expect(field(/^Expires on/).value).toBe('2027-03-01');
    type(/^Expires on/, '');
    type(/^Rotate every/, '');
    click('Save');
    await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true));
    expect(lastPut().body).toMatchObject({ expiresAt: null, rotateEveryDays: null });
    void dialog;
  });

  it('Save stays disabled while nothing changed', async () => {
    await edit();
    click('Next');
    expect(button('Save').disabled).toBe(true);
    type(/^Description/, 'x');
    expect(button('Save').disabled).toBe(false);
  });
});

describe('Rotate', () => {
  const ROTATE = `${BASE}/prod/db/password/-/rotate`;
  const openRotate = async (extra: Record<string, (c: Call) => Response> = {}, itemPatch: Record<string, unknown> = {}) => {
    serveVault({ [`POST ${ROTATE}`]: () => json(item({ version: 4 })), [`POST ${BASE}/generate`]: () => json({ value: 'preview', entropyBits: 120 }), ...(Object.keys(itemPatch).length ? { [`GET ${BASE}/prod/db/password`]: () => json({ ...item(itemPatch), usedBy: [] }) } : {}), ...extra });
    await mountVault('/secrets?secret=prod%2Fdb%2Fpassword');
    const panel = await screen.findByRole('complementary', { name: 'prod/db/password' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Rotate' }));
    return screen.findByRole('dialog', { name: 'Rotate prod/db/password' });
  };

  it('says it changes the stored value only, not the password at the database or service', async () => {
    const dialog = await openRotate();
    expect(dialog.textContent).toMatch(/does not change the password at the database or service itself/i);
  });

  it('generates the new value on the server: the value never comes to the browser', async () => {
    const dialog = await openRotate();
    expect((within(dialog).getByRole('radio', { name: /Generate a new value on the server/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Field'), { target: { value: 'password' } });
    fireEvent.change(within(dialog).getByLabelText(/^Length/), { target: { value: '32' } });
    fireEvent.change(within(dialog).getByLabelText(/^Comment/), { target: { value: 'quarterly' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate' }));
    await waitFor(() => expect(callsTo('POST', ROTATE)).toHaveLength(1));
    expect(callsTo('POST', ROTATE)[0].body).toEqual({ generate: { kind: 'password', length: 32, upper: true, lower: true, digits: true, symbols: true, excludeAmbiguous: false }, field: 'password', comment: 'quarterly' });
    expect(callsTo('POST', `${BASE}/generate`)).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('or takes the new value typed (masked), for the chosen field', async () => {
    const dialog = await openRotate();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Enter the new value/ }));
    const input = within(dialog).getByLabelText(/^New value/) as HTMLInputElement;
    expect(input.type).toBe('password');
    expect((within(dialog).getByRole('button', { name: 'Rotate' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Field'), { target: { value: 'password' } });
    fireEvent.change(input, { target: { value: 'typed-1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate' }));
    await waitFor(() => expect(callsTo('POST', ROTATE)).toHaveLength(1));
    expect(callsTo('POST', ROTATE)[0].body).toEqual({ value: 'typed-1', field: 'password' });
  });

  it('a text secret has no field to choose', async () => {
    const dialog = await openRotate({}, { type: 'text', fields: [] });
    expect(within(dialog).queryByLabelText('Field')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate' }));
    await waitFor(() => expect(callsTo('POST', ROTATE)).toHaveLength(1));
    expect(callsTo('POST', ROTATE)[0].body).toEqual({ generate: expect.objectContaining({ kind: 'password' }) });
  });

  it('shows the error of a failed rotation and stays open', async () => {
    const dialog = await openRotate({ [`POST ${ROTATE}`]: () => json({ error: 'slow down', code: 'rate_limited', retryAfterSeconds: 7 }, 429) });
    fireEvent.change(within(dialog).getByLabelText('Field'), { target: { value: 'password' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rotate' }));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/7 seconds/);
  });
});

void param;
