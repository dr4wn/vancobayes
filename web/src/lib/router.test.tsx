import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Link, navigate, safeNext, takeQueryParam, useLocation } from './router';

describe('safeNext [REQ-061]', () => {
  it.each(['/home', '/account', '/app?sample=aki', '/a/b#c', '/a%2Fb'])('accepts same-origin path %s', (p) => expect(safeNext(p)).toBe(p));

  it.each([
    null,
    '',
    'home',
    '//evil.example',
    '///evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    'data:text/html,x',
    '%2F%2Fevil.example',
    '/%2F%2Fevil.example',
    '/%5Cevil.example',
    '%252F%252Fevil.example',
    '/%252F%252Fevil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/ /evil.example',
    '/%E0%A4%A',
  ])('rejects %j', (p) => expect(safeNext(p)).toBe('/home'));
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

describe('router', () => {
  it('navigate pushes history and re-renders subscribers; popstate updates too', async () => {
    window.history.replaceState(null, '', '/');
    render(<Where />);
    act(() => navigate('/login?next=%2Fhome'));
    expect(screen.getByTestId('where')).toHaveTextContent('/login?next=%2Fhome');
    act(() => navigate('/x', { replace: true }));
    expect(window.location.pathname).toBe('/x');
    await act(async () => {
      window.history.back();
      await new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    });
    expect(screen.getByTestId('where')).toHaveTextContent('/');
  });

  it('Link intercepts plain left clicks on internal paths only', async () => {
    window.history.replaceState(null, '', '/');
    const user = userEvent.setup();
    render(
      <>
        <Where />
        <Link href="/contact">contact</Link>
        <Link href="https://example.org/">external</Link>
      </>,
    );
    await user.click(screen.getByText('contact'));
    expect(screen.getByTestId('where')).toHaveTextContent('/contact');
    const ext = screen.getByText('external');
    let prevented = false;
    ext.addEventListener('click', (e) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    });
    await user.click(ext);
    expect(prevented).toBe(false);
  });

  it('takeQueryParam returns value and removes only that param', () => {
    window.history.replaceState(null, '', '/verify-email?token=abc&x=1');
    expect(takeQueryParam('token')).toBe('abc');
    expect(window.location.pathname + window.location.search).toBe('/verify-email?x=1');
    expect(takeQueryParam('token')).toBeNull();
  });
});
