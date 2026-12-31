// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EmbeddedRouteDialog, acceptedMessage } from './EmbeddedRouteDialog';

afterEach(cleanup);

const post = (source: unknown, data: unknown, origin = window.location.origin) => {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as Window }));
  });
};

describe('acceptedMessage', () => {
  const frame = {} as Window;
  it('takes a qd: message of this origin from the frame', () => {
    expect(acceptedMessage({ origin: 'https://h', source: frame, data: { type: 'qd:flow-saved', id: 'f1' } }, frame, 'https://h')).toEqual({ type: 'qd:flow-saved', id: 'f1' });
  });
  it('refuses another origin, another sender, a missing frame and anything that is not a qd: message', () => {
    expect(acceptedMessage({ origin: 'https://evil', source: frame, data: { type: 'qd:x' } }, frame, 'https://h')).toBeNull();
    expect(acceptedMessage({ origin: 'https://h', source: {} as Window, data: { type: 'qd:x' } }, frame, 'https://h')).toBeNull();
    expect(acceptedMessage({ origin: 'https://h', source: frame, data: { type: 'qd:x' } }, null, 'https://h')).toBeNull();
    expect(acceptedMessage({ origin: 'https://h', source: frame, data: { type: 'other' } }, frame, 'https://h')).toBeNull();
    expect(acceptedMessage({ origin: 'https://h', source: frame, data: 'qd:flow-saved' }, frame, 'https://h')).toBeNull();
    expect(acceptedMessage({ origin: 'https://h', source: frame, data: null }, frame, 'https://h')).toBeNull();
  });
});

describe('EmbeddedRouteDialog', () => {
  const setup = () => {
    const onClose = vi.fn();
    const onMessage = vi.fn();
    render(<EmbeddedRouteDialog open onClose={onClose} onMessage={onMessage} title="New flow" route="/x/flows/new?site=s1" loadingLabel="Loading the flow editor…" />);
    const iframe = screen.getByTitle('New flow') as HTMLIFrameElement;
    return { onClose, onMessage, iframe };
  };

  it('frames the route with ?embed=1 and says it is loading until the frame loads', () => {
    const { iframe } = setup();
    expect(iframe.getAttribute('src')).toBe('/x/flows/new?site=s1&embed=1');
    expect(screen.getByRole('status').textContent).toBe('Loading the flow editor…');
    fireEvent.load(iframe);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('fills the whole body of the dialog: no padding around the frame, no frame of its own', () => {
    const { iframe } = setup();
    expect(iframe.className).toContain('absolute inset-0');
    expect(iframe.className).not.toContain('border ');
    const body = iframe.parentElement!.parentElement!;
    expect(body.className).toContain('overflow-hidden');
    expect(body.className).not.toContain('px-5');
  });

  it('passes on the messages of its frame and closes on qd:flow-closed', () => {
    const { iframe, onMessage, onClose } = setup();
    post(iframe.contentWindow, { type: 'qd:flow-saved', id: 'f1', name: 'flow-1' });
    expect(onMessage).toHaveBeenCalledWith({ type: 'qd:flow-saved', id: 'f1', name: 'flow-1' });
    expect(onClose).not.toHaveBeenCalled();
    post(iframe.contentWindow, { type: 'qd:flow-closed' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores messages from another window or another origin', () => {
    const { iframe, onMessage, onClose } = setup();
    post(window, { type: 'qd:flow-closed' });
    post(iframe.contentWindow, { type: 'qd:flow-closed' }, 'https://evil.example');
    expect(onMessage).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
