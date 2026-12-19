import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Contact, { LIMITS, retryAfterSeconds, validate } from './Contact';

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function stub(impl: () => Promise<Response>) {
  const f = vi.fn(impl);
  vi.stubGlobal('fetch', f);
  return f;
}

async function fill(user: ReturnType<typeof userEvent.setup>, msg = 'The chart legend overlaps on my phone.') {
  await user.type(screen.getByLabelText('Name'), 'Ada');
  await user.type(screen.getByLabelText('Email'), 'ada@example.com');
  await user.type(screen.getByLabelText('Message'), msg);
}

describe('Contact', () => {
  it('[REQ-053] validate matches contract limits', () => {
    const ok = { name: 'A', email: 'a@b.co', message: 'x'.repeat(10) };
    expect(validate(ok)).toEqual({});
    expect(validate({ ...ok, name: '  ' }).name).toBeDefined();
    expect(validate({ ...ok, name: 'n'.repeat(LIMITS.name) }).name).toBeUndefined();
    expect(validate({ ...ok, name: 'n'.repeat(LIMITS.name + 1) }).name).toBeDefined();
    expect(validate({ ...ok, email: 'not-an-email' }).email).toBeDefined();
    expect(validate({ ...ok, email: `${'e'.repeat(250)}@b.co` }).email).toMatch(/254/);
    expect(validate({ ...ok, message: 'x'.repeat(9) }).message).toMatch(/at least 10/);
    expect(validate({ ...ok, message: ` ${'x'.repeat(9)} ` }).message).toBeDefined();
    expect(validate({ ...ok, message: 'x'.repeat(5000) }).message).toBeUndefined();
    expect(validate({ ...ok, message: 'x'.repeat(5001) }).message).toMatch(/5000/);
  });

  it('[REQ-053] warns about patient information, labels fields and hides the honeypot', () => {
    const { container } = render(<Contact />);
    expect(screen.getByRole('heading', { level: 1, name: 'Contact' })).toBeInTheDocument();
    expect(screen.getByRole('note', { name: /patient information/i })).toHaveTextContent('Do not include patient information.');
    expect(screen.getByLabelText('Name')).toHaveAttribute('autocomplete', 'name');
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    expect(screen.getByText('0 / 5000')).toBeInTheDocument();
    const hp = container.querySelector('input[name="website"]')!;
    expect(hp).toHaveAttribute('tabindex', '-1');
    expect(hp).toHaveAttribute('autocomplete', 'off');
    expect(hp.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole('textbox', { name: /website/i })).toBeNull();
  });

  it('[REQ-053] client validation blocks submit and links errors to fields', async () => {
    const f = stub(() => Promise.resolve(json(202, {})));
    const user = userEvent.setup();
    render(<Contact />);
    await user.type(screen.getByLabelText('Message'), 'short');
    expect(screen.getByText('5 / 5000')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('3 fields need attention');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(f).not.toHaveBeenCalled();
    const msg = screen.getByLabelText('Message');
    expect(msg).toHaveAttribute('aria-invalid', 'true');
    expect(msg.getAttribute('aria-describedby')).toContain('contact-message-err');
    await user.click(screen.getByRole('link', { name: /Email:/ }));
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('[REQ-053] posts json with csrf header and empty honeypot, then shows focused confirmation', async () => {
    const f = stub(() => Promise.resolve(json(202, { message: 'server text <b>x</b>' })));
    const user = userEvent.setup();
    render(<Contact />);
    await fill(user, '  <img src=x onerror=alert(1)> please check  ');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    const panel = await screen.findByTestId('contact-sent');
    expect(panel).toHaveTextContent('Message sent.');
    await waitFor(() => expect(panel).toHaveFocus());
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the calculator' })).toHaveAttribute('href', '/app');
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/contact');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toMatchObject({ 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      message: '<img src=x onerror=alert(1)> please check',
      website: '',
    });
    expect(document.querySelector('img')).toBeNull();
  });

  it('[REQ-053] maps 422 field errors from the server', async () => {
    stub(() =>
      Promise.resolve(
        json(422, {
          detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address', type: 'value_error' }],
          disclaimer: 'Educational demo. Not for clinical use.',
        }),
      ),
    );
    const user = userEvent.setup();
    render(<Contact />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('1 field needs attention');
    expect(alert).toHaveTextContent('value is not a valid email address');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Message')).toHaveValue('The chart legend overlaps on my phone.');
  });

  it('[REQ-053] 429 shows retry message with Retry-After', async () => {
    stub(() => Promise.resolve(json(429, { detail: 'Too many requests' }, { 'Retry-After': '600' })));
    const user = userEvent.setup();
    render(<Contact />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many messages from this connection. Please try again in 10 minutes.');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
  });

  it('[REQ-053] Retry-After accepts delta-seconds or an http date', () => {
    expect(retryAfterSeconds('1')).toBe(1);
    expect(retryAfterSeconds('2.2')).toBe(3);
    expect(retryAfterSeconds(null)).toBeNull();
    expect(retryAfterSeconds('soon')).toBeNull();
    expect(retryAfterSeconds(new Date(Date.now() + 90_000).toUTCString())).toBeGreaterThan(80);
  });

  it('[REQ-053] network failure keeps typed text and allows retry', async () => {
    const f = stub(() => Promise.reject(new TypeError('Failed to fetch')));
    const user = userEvent.setup();
    render(<Contact />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not send. Check your connection and try again.');
    expect(screen.getByLabelText('Name')).toHaveValue('Ada');
    expect(screen.getByLabelText('Email')).toHaveValue('ada@example.com');
    expect(screen.getByLabelText('Message')).toHaveValue('The chart legend overlaps on my phone.');
    f.mockImplementation(() => Promise.resolve(json(202, {})));
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByTestId('contact-sent')).toBeInTheDocument();
  });

  it('[REQ-053] disables the button while sending', async () => {
    let resolve!: (r: Response) => void;
    const f = stub(() => new Promise<Response>((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<Contact />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    const btn = screen.getByRole('button', { name: 'Sending…' });
    expect(btn).toBeDisabled();
    await user.click(btn);
    expect(f).toHaveBeenCalledTimes(1);
    resolve(json(202, {}));
    expect(await screen.findByTestId('contact-sent')).toBeInTheDocument();
  });
});
