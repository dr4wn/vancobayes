import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Link, navigate, takeQueryParam, useLocation } from './router';

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

describe('router', () => {
  it('navigate pushes history and re-renders subscribers; popstate updates too', async () => {
    window.history.replaceState(null, '', '/');
    render(<Where />);
    act(() => navigate('/app?sample=aki'));
    expect(screen.getByTestId('where')).toHaveTextContent('/app?sample=aki');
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
    window.history.replaceState(null, '', '/app?sample=aki&x=1');
    expect(takeQueryParam('sample')).toBe('aki');
    expect(window.location.pathname + window.location.search).toBe('/app?x=1');
    expect(takeQueryParam('sample')).toBeNull();
  });
});
