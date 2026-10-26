// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WINDOW_MS, canRelease, doubleEscape, releasable } from './logic';

describe('releasable', () => {
  it.each([
    ['idle', true],
    ['error', true],
    ['pending', false],
    ['active', false],
    ['stopping', false],
    [null, false],
  ])('%s -> %s', (status, expected) => {
    expect(releasable(status)).toBe(expected);
  });
});

describe('doubleEscape', () => {
  let time = 0;
  const fire = vi.fn();
  const onArmed = vi.fn();
  let open = true;
  let dispose: () => void;
  const press = (init: KeyboardEventInit = {}) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, ...init }));

  beforeEach(() => {
    vi.useFakeTimers();
    time = 0;
    open = true;
    fire.mockReset();
    onArmed.mockReset();
    dispose = doubleEscape(window, { canFire: () => open, fire, onArmed, now: () => time });
  });
  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  it.each([
    ['two presses inside the window', () => { press(); time += WINDOW_MS - 1; press(); }, 1],
    ['two presses outside the window', () => { press(); time += WINDOW_MS + 1; press(); }, 0],
    ['a held key repeat', () => { press(); time += 10; press({ repeat: true }); }, 0],
    ['a modified second press', () => { press(); time += 10; press({ metaKey: true }); }, 0],
    ['another key between presses', () => {
      press();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      time += 10;
      press();
    }, 0],
    ['a target that is not releasable', () => { open = false; press(); time += 10; press(); }, 0],
  ])('%s', (_name, act, calls) => {
    act();
    expect(fire).toHaveBeenCalledTimes(calls);
  });

  it('arms on the first press and disarms after the window', () => {
    press();
    expect(onArmed).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(WINDOW_MS);
    expect(onArmed).toHaveBeenLastCalledWith(false);
  });
});

describe('canRelease', () => {
  // jsdom has no layout, so mark every element as visible.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const composer = () =>
    `<div data-promptbox><div contenteditable="true"></div><button data-release-runtime></button></div>`;

  it.each([
    ['the only composer, focus on the body', composer(), () => {}, true],
    ['focus in another text field', composer() + '<input id="other">', () => document.getElementById('other')!.focus(), false],
    ['an open menu', composer() + '<div role="menu"></div>', () => {}, false],
    ['two composers, focus on the body', composer() + composer(), () => {}, false],
  ])('%s', (_name, html, focus, expected) => {
    document.body.innerHTML = html;
    focus();
    expect(canRelease(document.querySelector('[data-promptbox]'))).toBe(expected);
  });
});
