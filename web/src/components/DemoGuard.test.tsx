import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { DISCLAIMER } from './Banner';
import { DemoGuard } from './DemoGuard';

afterEach(() => sessionStorage.clear());

describe('DemoGuard', () => {
  it('[REQ-001] blocks until acknowledged, ignores escape, then stays closed for the session', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<DemoGuard />);
    const dialog = screen.getByRole('dialog', { name: DISCLAIMER });
    expect(dialog).toHaveTextContent('Do not use it to dose a real patient.');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /I understand/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    render(<DemoGuard />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
