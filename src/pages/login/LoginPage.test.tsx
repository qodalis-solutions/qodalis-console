// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LoginPage from './LoginPage';
import { I18nProvider } from '../../i18n';

const login = vi.fn();
const retry = vi.fn();
const changeOwnPassword = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: null, loading: false, authMode: { mode: 'password' }, login, retry, mustChangePassword: false }),
}));
vi.mock('../../api/auth', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/auth')>()),
  changeOwnPassword: (...args: unknown[]) => changeOwnPassword(...args),
}));

beforeEach(() => {
  localStorage.setItem('qcli_admin_locale', 'en');
  login.mockReset();
  retry.mockReset();
  changeOwnPassword.mockReset();
});
afterEach(cleanup);

const renderPage = () => render(<MemoryRouter><I18nProvider><LoginPage /></I18nProvider></MemoryRouter>);
const buttonOf = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('sign-in form', () => {
  it('links the Username and Password labels to their inputs', () => {
    renderPage();
    const username = screen.getByLabelText('Username') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(username.type).toBe('text');
    expect(password.type).toBe('password');
  });

  it('keeps Sign in off, with the reason, until both fields are filled, then sends them unchanged', async () => {
    login.mockResolvedValue({ passwordChangeRequired: false });
    renderPage();
    expect(buttonOf('Sign in').disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Username, Password');

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    expect(buttonOf('Sign in').disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: Password');

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    expect(buttonOf('Sign in').disabled).toBe(false);
    fireEvent.click(buttonOf('Sign in'));
    await waitFor(() => expect(login).toHaveBeenCalledWith('ann', 'secret'));
  });

  it('shows an error under a field once it was left empty', () => {
    renderPage();
    fireEvent.blur(screen.getByLabelText('Username'));
    expect(screen.getByRole('alert').textContent).toBeTruthy();
  });

  it('shows the invalid credentials banner when sign-in fails', async () => {
    login.mockRejectedValue(new Error('401'));
    renderPage();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'bad' } });
    fireEvent.click(buttonOf('Sign in'));
    expect(await screen.findByText(/invalid/i)).toBeTruthy();
  });
});

describe('new password step', () => {
  async function toNewPassword() {
    login.mockResolvedValue({ passwordChangeRequired: true });
    renderPage();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'oldpass' } });
    fireEvent.click(buttonOf('Sign in'));
    await screen.findByLabelText('New password');
  }

  it('keeps Set password off until the passwords match and differ from the current one', async () => {
    await toNewPassword();
    const set = () => screen.getByRole('button', { name: /set password/i }) as HTMLButtonElement;
    expect(set().disabled).toBe(true);
    expect(screen.getByTestId('submit-reason').textContent).toBe('Fill in: New password, Confirm the new password');

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'oldpass' } });
    fireEvent.blur(screen.getByLabelText('New password'));
    expect(set().disabled).toBe(true);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'other' } });
    fireEvent.blur(screen.getByLabelText('Confirm the new password'));
    expect(set().disabled).toBe(true);
    expect(screen.getByLabelText('Confirm the new password').getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    expect(set().disabled).toBe(false);
  });

  it('changes the password with the typed values and goes on', async () => {
    changeOwnPassword.mockResolvedValue(undefined);
    retry.mockResolvedValue(true);
    await toNewPassword();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: /set password/i }));
    await waitFor(() => expect(changeOwnPassword).toHaveBeenCalledWith('ann', 'oldpass', 'newpass1'));
  });

  it('shows the failure of the change in a banner', async () => {
    changeOwnPassword.mockRejectedValue(new Error('too short'));
    await toNewPassword();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm the new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: /set password/i }));
    expect((await screen.findByText(/too short/)).textContent).toContain('too short');
  });
});
