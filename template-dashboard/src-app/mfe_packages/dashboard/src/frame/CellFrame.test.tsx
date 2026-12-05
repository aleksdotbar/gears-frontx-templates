import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CellFrame, DEFAULT_FRAME_TEXTS, type CellState } from './CellFrame';

describe('CellFrame', () => {
  it('announces the loader as a status and marks the cell busy', () => {
    const { container } = render(<CellFrame title="Orders" state="loading" />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows the cannot-be-shown text with its own wording', () => {
    render(<CellFrame title="Orders" state="cannot-be-shown" />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    ['a card', true],
    ['a frameless cell', false],
  ])('shows the host text of the failure kind in %s, and the plain text for a kind without one', (_name, frame) => {
    const texts = { ...DEFAULT_FRAME_TEXTS, cannotBeShownFor: { request: 'This widget could not be loaded.', data: '  ' } };
    const { rerender } = render(<CellFrame title="Orders" frame={frame} state="cannot-be-shown" failure="request" texts={texts} />);
    expect(screen.getByText('This widget could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('This widget cannot be shown')).toBeNull();
    for (const failure of ['data', 'transform', undefined] as const) {
      rerender(<CellFrame title="Orders" frame={frame} state="cannot-be-shown" failure={failure} texts={texts} />);
      expect(screen.getByText('This widget cannot be shown'), `should show the plain text for ${String(failure)}`).toBeTruthy();
    }
  });

  it('keeps the retry button under the host text of a failed request', () => {
    const texts = { ...DEFAULT_FRAME_TEXTS, cannotBeShownFor: { request: 'This widget could not be loaded.' } };
    render(<CellFrame title="Orders" state="cannot-be-shown" failure="request" texts={texts} onRetry={() => undefined} />);
    expect(screen.getByText('This widget could not be loaded.').nextElementSibling?.textContent).toBe('Try again');
  });

  it('shows the widget with the title and no larger-view button when the cell has no larger view', () => {
    render(
      <CellFrame title="Orders" state="shown">
        <p>chart</p>
      </CellFrame>,
    );
    expect(screen.getByText('Orders')).toBeTruthy();
    expect(screen.getByText('chart')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the larger view as a dialog named by its title and returns focus to its button on close', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p>, onOpenChange }}>
        <p>chart</p>
      </CellFrame>,
    );
    const button = screen.getByRole('button', { name: 'Open Orders larger' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('large chart');
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(button);
  });

  it('closes the larger view with its close button', async () => {
    const user = userEvent.setup();
    render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p> }} />);
    const button = screen.getByRole('button', { name: 'Open Orders larger' });
    await user.click(button);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('shows the description as a badge beside the cell actions, on the title row, with the full text in its title attribute', () => {
    const line = 'Merged into the default branch, last 7 days';
    render(<CellFrame title="Orders" description={line} state="shown" largerView={{ title: 'Orders by day', state: 'shown' }} />);
    const badge = screen.getByTitle(line);
    expect(badge.textContent).toBe(line);
    expect(badge.className).toContain('description');
    // The badge and the larger-view button stand in one group after the title, so the description takes no line of its own.
    const larger = screen.getByRole('button', { name: 'Open Orders larger' });
    expect(badge.parentElement).toBe(larger.parentElement);
    expect(badge.nextElementSibling).toBe(larger);
    expect(badge.parentElement!.previousElementSibling?.textContent).toBe('Orders');
    expect(badge.parentElement!.parentElement!.children).toHaveLength(2);
  });

  it('draws the subtitle in the line under the title, as the cell\'s accessible description, and keeps the description badge beside the actions', () => {
    const line = 'Merge commits are left out, and a repository counts from the day of its first sync';
    render(<CellFrame title="Orders" description="All time" subtitle={line} state="shown" largerView={{ title: 'Orders by day', state: 'shown' }} />);
    const cell = screen.getByRole('group', { name: 'Orders', description: line });
    const subtitle = screen.getByText(line);
    expect(cell.contains(subtitle)).toBe(true);
    expect(subtitle.previousElementSibling?.textContent).toBe('Orders');
    const larger = screen.getByRole('button', { name: 'Open Orders larger' });
    expect(larger.parentElement!.contains(subtitle)).toBe(false);
    expect(screen.getByTitle('All time').nextElementSibling).toBe(larger);
  });

  it('makes a subtitle that overflows its two lines a collapsed button that click, Enter and Space toggle', async () => {
    const user = userEvent.setup();
    const line = 'Merge commits are left out, and a repository counts from the day of its first sync';
    const scroll = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(60);
    const client = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(40);
    try {
      render(<CellFrame title="Orders" subtitle={line} state="shown" />);
      const toggle = screen.getByRole('button', { name: line, expanded: false });
      await user.tab();
      expect(document.activeElement).toBe(toggle);
      await user.keyboard('{Enter}');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      await user.keyboard(' ');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      await user.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('group', { name: 'Orders', description: line })).toBeTruthy();
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('makes a truncated subtitle that overflows its one line a collapsed button that shows the full text, with the full text on hover', async () => {
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const here = import.meta.url;
    document.head.append(Object.assign(document.createElement('style'), { textContent: fs.readFileSync(new URL('./frame.module.css', here), 'utf8') }));
    const user = userEvent.setup();
    const line = 'Counts every person who pushed a commit or reviewed a pull request in the range';
    // One line cut by its width: the text is wider than the line, and exactly as high.
    const sizes = [
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(600),
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(200),
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(20),
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(20),
    ];
    try {
      render(<CellFrame title="Active contributors" subtitle={line} subtitleOverflow="truncate" state="shown" />);
      const toggle = screen.getByRole('button', { name: line, expanded: false });
      expect(toggle.getAttribute('title')).toBe(line);
      expect(getComputedStyle(toggle).whiteSpace).toBe('nowrap');
      await user.tab();
      expect(document.activeElement).toBe(toggle);
      await user.keyboard('{Enter}');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(getComputedStyle(toggle).whiteSpace).toBe('normal');
      await user.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    } finally {
      for (const size of sizes) size.mockRestore();
      document.head.replaceChildren();
    }
  });

  it('keeps a subtitle that fits its two lines plain text with no tab stop', () => {
    const line = 'Merge commits are left out';
    render(<CellFrame title="Orders" subtitle={line} state="shown" />);
    expect(screen.queryByRole('button', { name: line })).toBeNull();
    expect(screen.getByText(line).hasAttribute('tabindex')).toBe(false);
  });

  it('gives a cell without a subtitle no accessible description', () => {
    render(<CellFrame title="Orders" description="All time" state="shown" />);
    expect(screen.getByRole('group', { name: 'Orders', description: '' })).toBeTruthy();
  });

  it('shows the description badge of a cell without a larger view in the same place', () => {
    render(<CellFrame title="Orders" description="All time" state="shown" />);
    const badge = screen.getByTitle('All time');
    expect(badge.parentElement!.children).toHaveLength(1);
    expect(badge.parentElement!.previousElementSibling?.textContent).toBe('Orders');
  });

  it('keeps the header of a titled cell without a description exactly as the title alone', () => {
    // The header markup of a titled cell is the title element alone, with or without an empty description.
    const headerOf = (description?: string) => {
      const { unmount } = render(<CellFrame title="Orders" description={description} state="shown" />);
      const header = screen.getByText('Orders').parentElement!;
      const markup = { children: header.children.length, html: header.innerHTML };
      unmount();
      return markup;
    };
    const alone = headerOf();
    expect(alone.children).toBe(1);
    expect(headerOf('')).toEqual(alone);
    expect(headerOf('A line').children).toBe(2);
  });

  it('keeps a title on one line ended in an ellipsis under title_overflow truncate, the full title on hover and as the cell name, and wraps it otherwise', async () => {
    // jsdom loads no stylesheet, so the test reads the frame's styles from disk.
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const here = import.meta.url;
    document.head.append(Object.assign(document.createElement('style'), { textContent: fs.readFileSync(new URL('./frame.module.css', here), 'utf8') }));
    const title = 'Median review turnaround across every repository';
    const drawn = (titleOverflow?: 'wrap' | 'truncate') => {
      const { unmount } = render(<CellFrame title={title} titleOverflow={titleOverflow} state="shown" />);
      const shown = screen.getByText(title);
      const style = getComputedStyle(shown);
      const result = { lines: style.whiteSpace === 'nowrap' ? 'one' : 'many', end: style.textOverflow, hover: shown.getAttribute('title'), name: screen.getByRole('group').getAttribute('aria-label') };
      unmount();
      return result;
    };

    expect(drawn('truncate')).toEqual({ lines: 'one', end: 'ellipsis', hover: title, name: title });
    for (const overflow of [undefined, 'wrap'] as const) expect(drawn(overflow), `title_overflow ${String(overflow)}`).toEqual({ lines: 'many', end: '', hover: null, name: title });
    document.head.replaceChildren();
  });

  it('keeps a subtitle on one line ended in an ellipsis under subtitle_overflow truncate, the full text on hover and as the cell description, and clamps it to two lines otherwise', async () => {
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const here = import.meta.url;
    document.head.append(Object.assign(document.createElement('style'), { textContent: fs.readFileSync(new URL('./frame.module.css', here), 'utf8') }));
    const subtitle = 'Counts every person who pushed a commit or reviewed a pull request in the range';
    const drawn = (subtitleOverflow?: 'clamp' | 'truncate') => {
      const { unmount } = render(<CellFrame title="Active contributors" subtitle={subtitle} subtitleOverflow={subtitleOverflow} state="shown" />);
      const shown = screen.getByText(subtitle);
      const style = getComputedStyle(shown);
      const result = { lines: style.whiteSpace === 'nowrap' ? 'one' : 'clamped', end: style.textOverflow, hover: shown.getAttribute('title'), description: screen.getByRole('group').getAttribute('aria-describedby') === shown.id };
      unmount();
      return result;
    };

    expect(drawn('truncate')).toEqual({ lines: 'one', end: 'ellipsis', hover: subtitle, description: true });
    for (const overflow of [undefined, 'clamp'] as const) expect(drawn(overflow), `subtitle_overflow ${String(overflow)}`).toEqual({ lines: 'clamped', end: '', hover: subtitle, description: true });
    document.head.replaceChildren();
  });

  it('writes no hover title for a subtitle when the cell has none', () => {
    render(<CellFrame title="Active contributors" subtitleOverflow="truncate" state="shown" />);
    expect(screen.getByRole('group').querySelector('[title]')).toBeNull();
  });

  it('shows the description of a cell without a title, with no empty title element', () => {
    render(<CellFrame description="Only a line" state="shown" />);
    const badge = screen.getByTitle('Only a line');
    // The header holds the badge's group alone: no title element, empty or not, sits before it.
    expect(badge.parentElement!.parentElement!.children).toHaveLength(1);
    expect(badge.className).toContain('description');
  });

  it('shows the larger-view subtitle under the overlay title, as the dialog\'s description, and its description in a badge before the overlay actions', async () => {
    const user = userEvent.setup();
    const largerView = { title: 'Orders by day', description: 'All time', subtitle: 'Overlay line', state: 'shown' as const, actions: [{ label: 'Rows', onSelect: () => undefined }] };
    render(<CellFrame title="Orders" state="shown" largerView={largerView} />);
    await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
    const dialog = await screen.findByRole('dialog', { name: 'Orders by day', description: 'Overlay line' });
    expect(within(dialog).getByTitle('All time').nextElementSibling).toBe(within(dialog).getByRole('button', { name: 'Rows' }));
  });

  it('shows the larger-view widget\'s own description under the overlay title', async () => {
    const user = userEvent.setup();
    render(<CellFrame title="Orders" description="Cell line" state="shown" largerView={{ title: 'Orders by day', description: 'Overlay line', state: 'shown' }} />);
    await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
    const dialog = await screen.findByRole('dialog', { name: 'Orders by day', description: 'Overlay line' });
    expect(within(dialog).queryByText('Cell line')).toBeNull();
  });

  describe('the retry button', () => {
    it('shows under the cannot-be-shown text only with onRetry, is reached by Tab and runs on Enter and a click', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" />);
      expect(screen.queryByRole('button')).toBeNull();
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={onRetry} />);
      const button = screen.getByRole('button', { name: 'Try again to load Orders' });
      expect(button.textContent).toBe('Try again');
      expect(button.previousElementSibling?.textContent).toBe('This widget cannot be shown');
      await user.tab();
      expect(document.activeElement).toBe(button);
      await user.keyboard('{Enter}');
      await user.click(button);
      expect(onRetry).toHaveBeenCalledTimes(2);
    });

    it('shows no button in the loading or shown state even with onRetry', () => {
      const { rerender } = render(<CellFrame state="loading" onRetry={() => undefined} />);
      expect(screen.queryByRole('button')).toBeNull();
      rerender(<CellFrame state="shown" onRetry={() => undefined} />);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('takes its text and name from the host texts, and the default when host texts written before it have none', () => {
      const { retry: _retry, ...older } = DEFAULT_FRAME_TEXTS;
      const { rerender } = render(<CellFrame state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retry: 'Erneut versuchen' }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
      rerender(<CellFrame state="cannot-be-shown" onRetry={() => undefined} texts={older} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it('names the button by the cell title, and plainly in a cell without one', () => {
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again to load Orders' })).toBeTruthy();
      rerender(<CellFrame state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again' }).getAttribute('aria-label')).toBeNull();
    });

    it('falls back to the default for blank host texts, and names by the host text alone when the host gives no retryNamed', () => {
      const { retryNamed: _named, ...withoutNamed } = DEFAULT_FRAME_TEXTS;
      const { rerender } = render(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...withoutNamed, retry: '  ' }} />);
      expect(screen.getByRole('button', { name: 'Try again to load Orders' }).textContent).toBe('Try again');
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...withoutNamed, retry: 'Erneut versuchen' }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retry: 'Erneut versuchen', retryNamed: (title) => `Erneut versuchen: ${title}` }} />);
      expect(screen.getByRole('button', { name: 'Erneut versuchen: Orders' }).textContent).toBe('Erneut versuchen');
      rerender(<CellFrame title="Orders" state="cannot-be-shown" onRetry={() => undefined} texts={{ ...DEFAULT_FRAME_TEXTS, retryNamed: () => ' ' }} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it.each([
      ['framed', true],
      ['frameless', false],
    ])('keeps focus in the %s cell across a retry: on the cell while it loads, then on the new button when it fails again', async (_name, frame) => {
      const user = userEvent.setup();
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        return (
          <>
            <CellFrame frame={frame} title={frame ? 'Orders' : undefined} state={state} onRetry={() => setState('loading')} />
            <button type="button" onClick={() => setState('cannot-be-shown')}>
              fail
            </button>
          </>
        );
      };
      const { container } = render(<Harness />);
      const cell = container.querySelector<HTMLElement>('[data-cell-frame]')!;
      await user.tab();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
      expect(document.activeElement).toBe(cell);
      if (frame) expect(cell.getAttribute('aria-label')).toBe('Orders');
      // The failure arrives while focus is still on the cell: it moves to the new button.
      fireEvent.click(screen.getByRole('button', { name: 'fail' }));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: frame ? 'Try again to load Orders' : 'Try again' }));
    });

    it('keeps focus on the cell when the retry shows the widget, and leaves focus the viewer moved elsewhere', async () => {
      const user = userEvent.setup();
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return (
          <>
            <CellFrame title="Orders" state={state} onRetry={() => setState('loading')}>
              <p>chart</p>
            </CellFrame>
            <button type="button">elsewhere</button>
          </>
        );
      };
      const { container } = render(<Harness />);
      const cell = container.querySelector<HTMLElement>('[data-cell-frame]')!;
      await user.click(screen.getByRole('button', { name: 'Try again to load Orders' }));
      expect(document.activeElement).toBe(cell);
      act(() => set('shown'));
      expect(screen.getByText('chart')).toBeTruthy();
      expect(document.activeElement).toBe(cell);
      // A second round where the viewer moves on before the failure: focus stays where they put it.
      act(() => set('cannot-be-shown'));
      await user.click(screen.getByRole('button', { name: 'Try again to load Orders' }));
      screen.getByRole('button', { name: 'elsewhere' }).focus();
      act(() => set('cannot-be-shown'));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'elsewhere' }));
    });

    it('leaves focus on a host-page control when the dashboard sits in a shadow root', async () => {
      const host = document.createElement('div');
      const outside = document.createElement('button');
      outside.textContent = 'host control';
      document.body.append(host, outside);
      const mount = document.createElement('div');
      host.attachShadow({ mode: 'open' }).append(mount);
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return <CellFrame title="Orders" state={state} onRetry={() => setState('loading')} />;
      };
      const { unmount } = render(<Harness />, { container: mount });
      try {
        const cell = mount.querySelector<HTMLElement>('[data-cell-frame]')!;
        fireEvent.click(within(mount).getByRole('button', { name: 'Try again to load Orders' }));
        outside.focus();
        expect(document.activeElement).toBe(outside);
        act(() => set('cannot-be-shown'));
        expect(document.activeElement).toBe(outside);
        expect(cell.isConnected).toBe(true);
      } finally {
        unmount();
        host.remove();
        outside.remove();
      }
    });

    it('forgets a retry that changed nothing, so a later change of the cell leaves focus alone', () => {
      let set: (state: CellState) => void = () => undefined;
      const Harness = () => {
        const [state, setState] = useState<CellState>('cannot-be-shown');
        set = setState;
        return <CellFrame title="Orders" state={state} onRetry={() => undefined} />;
      };
      render(<Harness />);
      const button = screen.getByRole('button', { name: 'Try again to load Orders' });
      button.focus();
      fireEvent.click(button);
      button.blur();
      expect(document.activeElement).toBe(document.body);
      // A change the retry did not cause: a re-run after a variable change, then its widget.
      act(() => set('loading'));
      act(() => set('shown'));
      expect(document.activeElement).toBe(document.body);
    });

    it('shows in a frameless cell too', () => {
      render(<CellFrame frame={false} state="cannot-be-shown" onRetry={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });
  });

  describe('frame false', () => {
    it('draws the widget with no card, no header and no larger-view button', () => {
      const { container } = render(
        <CellFrame frame={false} title="Orders" description="Line" state="shown" largerView={{ title: 'Orders by day', state: 'shown' }}>
          <h2>Section</h2>
        </CellFrame>,
      );
      const outer = container.firstElementChild!;
      expect(outer.getAttribute('data-cell-frame')).toBe('none');
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
      expect(screen.queryByText('Orders')).toBeNull();
      expect(screen.queryByText('Line')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByRole('heading', { level: 2, name: 'Section' })).toBeTruthy();
    });

    it('keeps the loader, announced as a status, with the cell busy', () => {
      const { container } = render(<CellFrame frame={false} state="loading" />);
      expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
      expect(container.firstElementChild!.getAttribute('aria-busy')).toBe('true');
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
    });

    it('keeps the cannot-be-shown text', () => {
      const { container } = render(<CellFrame frame={false} state="cannot-be-shown" />);
      expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
      expect(container.querySelector('[data-cell-frame="card"]')).toBeNull();
    });

    it('draws the card as before when frame is true', () => {
      const { container } = render(<CellFrame frame title="Orders" state="shown" />);
      expect(container.querySelector('[data-cell-frame="card"]')).not.toBeNull();
      expect(screen.getByText('Orders')).toBeTruthy();
    });
  });

  it('shows the cannot-be-shown state in the overlay only', async () => {
    const user = userEvent.setup();
    render(
      <CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'cannot-be-shown' }}>
        <p>chart</p>
      </CellFrame>,
    );
    await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('This widget cannot be shown');
    expect(screen.getByText('chart')).toBeTruthy();
  });

  describe('the host actions', () => {
    const namesOf = (buttons: HTMLElement[]) => buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent);

    it('draws each action as a button named by its label before the larger-view button, reached by Tab and run by Enter, Space and a click', async () => {
      const user = userEvent.setup();
      const details = vi.fn();
      const rows = vi.fn();
      render(
        <CellFrame title="Orders" state="shown" actions={[{ label: 'Details', onSelect: details }, { label: 'Rows', onSelect: rows }]} largerView={{ title: 'Orders by day', state: 'shown' }}>
          <p>chart</p>
        </CellFrame>,
      );
      const cell = screen.getByRole('group', { name: 'Orders' });
      expect(namesOf(within(cell).getAllByRole('button'))).toEqual(['Details', 'Rows', 'Open Orders larger']);
      await user.tab();
      expect(document.activeElement).toBe(within(cell).getByRole('button', { name: 'Details' }));
      await user.keyboard('{Enter}');
      await user.tab();
      expect(document.activeElement).toBe(within(cell).getByRole('button', { name: 'Rows' }));
      await user.keyboard(' ');
      await user.click(within(cell).getByRole('button', { name: 'Rows' }));
      expect(details).toHaveBeenCalledTimes(1);
      expect(rows).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('draws the larger view\'s own actions in the overlay, reached by Shift+Tab from its close button, and keeps the overlay open after one runs', async () => {
      const user = userEvent.setup();
      const rows = vi.fn();
      render(<CellFrame title="Orders" state="shown" largerView={{ title: 'Orders by day', state: 'shown', content: <p>large chart</p>, actions: [{ label: 'Rows', onSelect: rows }] }} />);
      expect(namesOf(screen.getAllByRole('button'))).toEqual(['Open Orders larger']);
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      const action = within(dialog).getByRole('button', { name: 'Rows' });
      // The dialog takes focus after it opens; focus moved before that would be taken back.
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      act(() => within(dialog).getByRole('button', { name: 'Close' }).focus());
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(action);
      await user.keyboard('{Enter}');
      expect(rows).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('dialog', { name: 'Orders by day' })).toBeTruthy();
    });

    it('draws an action with an icon as an icon-only button named by its label, in the cell and in the larger view, run by the keyboard', async () => {
      const user = userEvent.setup();
      const details = vi.fn();
      const actions = [{ label: 'Details', icon: <svg data-testid="details-icon" />, onSelect: details }];
      render(
        <CellFrame title="Orders" state="shown" actions={actions} largerView={{ title: 'Orders by day', state: 'shown', actions }}>
          <p>chart</p>
        </CellFrame>,
      );
      const cell = screen.getByRole('group', { name: 'Orders' });
      const button = within(cell).getByRole('button', { name: 'Details' });
      expect(button.textContent).toBe('');
      expect(within(button).getByTestId('details-icon')).toBeTruthy();
      expect(namesOf(within(cell).getAllByRole('button'))).toEqual(['Details', 'Open Orders larger']);
      await user.tab();
      expect(document.activeElement).toBe(button);
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
      expect(details).toHaveBeenCalledTimes(2);

      await user.click(within(cell).getByRole('button', { name: 'Open Orders larger' }));
      const dialog = await screen.findByRole('dialog', { name: 'Orders by day' });
      const overlayButton = within(dialog).getByRole('button', { name: 'Details' });
      expect(overlayButton.textContent).toBe('');
      expect(within(overlayButton).getByTestId('details-icon')).toBeTruthy();
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      act(() => within(dialog).getByRole('button', { name: 'Close' }).focus());
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(overlayButton);
      await user.keyboard('{Enter}');
      expect(details).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('dialog', { name: 'Orders by day' })).toBeTruthy();
    });

    it('gives the host the button of an action, and says the button opens a menu and whether it is open only when the action asks', () => {
      let button: HTMLButtonElement | null = null;
      const menuAction = (open: boolean) => ({
        label: 'More',
        icon: <svg />,
        onSelect: () => undefined,
        buttonRef: (element: HTMLButtonElement | null) => {
          button = element;
        },
        menu: { open },
      });
      const { rerender } = render(<CellFrame title="Orders" state="shown" actions={[menuAction(false), { label: 'Rows', onSelect: () => undefined }]} />);
      const more = screen.getByRole('button', { name: 'More' });
      expect(button).toBe(more);
      expect(more.getAttribute('aria-haspopup')).toBe('menu');
      expect(more.getAttribute('aria-expanded')).toBe('false');
      const rows = screen.getByRole('button', { name: 'Rows' });
      expect(rows.hasAttribute('aria-haspopup')).toBe(false);
      expect(rows.hasAttribute('aria-expanded')).toBe(false);

      rerender(<CellFrame title="Orders" state="shown" actions={[menuAction(true), { label: 'Rows', onSelect: () => undefined }]} />);
      expect(screen.getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe('true');
    });

    it.each([
      ['no actions', undefined],
      ['an empty list', []],
    ])('draws no control of the host for %s', async (_case, actions) => {
      const user = userEvent.setup();
      render(<CellFrame title="Orders" state="shown" actions={actions} largerView={{ title: 'Orders by day', state: 'shown', actions }} />);
      expect(namesOf(screen.getAllByRole('button'))).toEqual(['Open Orders larger']);
      expect(screen.getByRole('group', { name: 'Orders' }).textContent).toBe('Orders');
      await user.click(screen.getByRole('button', { name: 'Open Orders larger' }));
      expect(namesOf(within(await screen.findByRole('dialog')).getAllByRole('button'))).toEqual(['Close']);
    });

    it('draws the actions of a cell with no title, description or larger view, and none in a frameless cell', () => {
      const actions = [{ label: 'Rows', onSelect: () => undefined }];
      const { rerender } = render(<CellFrame state="shown" actions={actions} />);
      expect(namesOf(screen.getAllByRole('button'))).toEqual(['Rows']);
      rerender(<CellFrame frame={false} state="shown" actions={actions} />);
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});
