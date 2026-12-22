import { describe, expect, it } from 'vitest';
import { launch, type Launcher } from './launch';
import { appLinkFor, platformOf } from './links';

describe('appLinkFor', () => {
  it.each([
    ['https://linear.app/acme/issue/ENG-12/fix-login', 'linear://linear.app/acme/issue/ENG-12/fix-login'],
    ['https://linear.app/issue/ENG-12', 'linear://linear.app/issue/ENG-12'],
    ['https://linear.app/acme/issue/ENG-12?a=1#comment-9f', 'linear://linear.app/acme/issue/ENG-12?a=1#comment-9f'],
    ['https://linear.app/acme/project/launch-1a2b/overview', 'linear://linear.app/acme/project/launch-1a2b/overview'],
    ['https://linear.app/docs/get-the-app', null],
    ['https://linear.app/changelog', null],
    ['https://linear.app.evil.com/acme/issue/ENG-12', null],
    ['https://example.com/?next=https://linear.app/acme/issue/ENG-12', null],
    ['linear://linear.app/acme/issue/ENG-12', null],
    ['', null],
  ])('maps %s to %s', (href, expected) => {
    expect(appLinkFor(href, 'mac')?.url ?? null).toBe(expected);
  });

  it('keeps the web link on a device that has no desktop app', () => {
    expect(appLinkFor('https://linear.app/acme/issue/ENG-12', 'other')).toBeNull();
  });
});

describe('platformOf', () => {
  it.each([
    ['MacIntel', 0, 'mac'],
    ['MacIntel', 5, 'other'],
    ['Win32', 10, 'windows'],
    ['iPhone', 5, 'other'],
    ['Linux x86_64', 0, 'other'],
  ])('%s with %i touch points is %s', (platform, maxTouchPoints, expected) => {
    expect(platformOf({ platform, maxTouchPoints })).toBe(expected);
  });
});

describe('launch', () => {
  const link = { app: 'Linear', scheme: 'linear', url: 'linear://linear.app/acme/issue/ENG-12' };
  const opens = async () => {};
  const rejects = async () => {
    throw new Error('No application handles this URL');
  };

  it.each<[string, { approved: boolean; desktop: Launcher['openOnDesktop']; webOpened: boolean }, string[]]>([
    ['asks when the scheme is not approved', { approved: false, desktop: opens, webOpened: true }, ['ask']],
    ['opens the app from bb Desktop', { approved: true, desktop: opens, webOpened: false }, ['desktop']],
    ['opens the original link when bb Desktop finds no app', { approved: true, desktop: rejects, webOpened: true }, ['desktop', 'original']],
    ['opens the app from a browser', { approved: true, desktop: null, webOpened: true }, ['web']],
    ['opens the original link when a browser finds no app', { approved: true, desktop: null, webOpened: false }, ['web', 'original']],
  ])('%s', async (_name, { approved, desktop, webOpened }, expected) => {
    const opened: string[] = [];
    await launch(link, {
      isApproved: async () => approved,
      askAndOpen: () => opened.push('ask'),
      openOnDesktop: desktop && ((url) => (opened.push('desktop'), desktop(url))),
      openInWebClient: async () => (opened.push('web'), { opened: webOpened }),
      openOriginal: () => opened.push('original'),
    });
    expect(opened).toEqual(expected);
  });
});
