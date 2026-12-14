// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LoginPage from './LoginPage';
import { I18nProvider } from '../../i18n';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: null, loading: false, authMode: { mode: 'password' }, login: vi.fn(), mustChangePassword: false }),
}));

afterEach(cleanup);

describe('sign-in form', () => {
  it('links the Username and Password labels to their inputs', () => {
    render(<MemoryRouter><I18nProvider><LoginPage /></I18nProvider></MemoryRouter>);
    const username = screen.getByLabelText('Username') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(username.type).toBe('text');
    expect(password.type).toBe('password');
  });
});
