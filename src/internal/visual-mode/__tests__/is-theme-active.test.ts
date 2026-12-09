// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { clearThemeState, isThemeActive, Theme } from '../index';
import { awsuiGlobalFlagsSymbol, awsuiVisualRefreshFlag, FlagsHolder } from '../../global-flags';

declare const window: Window & FlagsHolder;

afterEach(() => {
  document.body.classList.remove('awsui-visual-refresh');
  document.body.classList.remove('awsui-one-theme');
  delete window[awsuiVisualRefreshFlag];
  delete window[awsuiGlobalFlagsSymbol];
});

describe('Theme.VisualRefresh', () => {
  test('returns false when nothing is set', () => {
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
  });

  test('returns true when the awsui-visual-refresh class is present', () => {
    document.body.classList.add('awsui-visual-refresh');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });

  test('returns true when awsui-visual-refresh-flag returns true', () => {
    window[awsuiVisualRefreshFlag] = () => true;
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });

  test('returns false when awsui-visual-refresh-flag returns false', () => {
    window[awsuiVisualRefreshFlag] = () => false;
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
  });

  test('class presence wins over a flag returning false', () => {
    document.body.classList.add('awsui-visual-refresh');
    window[awsuiVisualRefreshFlag] = () => false;
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });
});

describe('Theme.OneTheme', () => {
  test('returns false when nothing is set', () => {
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('returns true when the awsui-one-theme class is present', () => {
    document.body.classList.add('awsui-one-theme');
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });

  test('returns true when the oneTheme global flag is true', () => {
    window[awsuiGlobalFlagsSymbol] = { oneTheme: true };
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });

  test('returns false when the oneTheme global flag is false', () => {
    window[awsuiGlobalFlagsSymbol] = { oneTheme: false };
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('returns false when awsui-global-flags exists but oneTheme is unset', () => {
    window[awsuiGlobalFlagsSymbol] = {};
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('class presence wins over a flag set to false', () => {
    document.body.classList.add('awsui-one-theme');
    window[awsuiGlobalFlagsSymbol] = { oneTheme: false };
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });
});

describe('theme class outside body', () => {
  // Lookups beyond <body> and <html> are shared until the current synchronous work finishes.
  const nextTick = () => Promise.resolve();
  const addRoot = (className: string) => {
    const root = document.createElement('div');
    root.className = className;
    document.body.appendChild(root);
  };

  afterEach(async () => {
    document.documentElement.classList.remove('awsui-visual-refresh', 'awsui-one-theme');
    document.body.replaceChildren();
    await nextTick();
  });

  test('counts a class on the html element', () => {
    document.documentElement.classList.add('awsui-visual-refresh');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('counts a class on an element inside body', () => {
    addRoot('awsui-one-theme');
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
  });

  test('reuses a lookup until the current synchronous work finishes', async () => {
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    addRoot('awsui-visual-refresh');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);

    await nextTick();
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });

  test.each([
    ['body', () => document.body],
    ['html', () => document.documentElement],
  ])('checks the %s class without waiting for a cached lookup to expire', (_, getElement) => {
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    getElement().classList.add('awsui-visual-refresh');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });

  test('refreshes a lookup after synchronous work under fake timers', async () => {
    jest.useFakeTimers();
    try {
      expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
      addRoot('awsui-visual-refresh');

      await nextTick();
      expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test('clearThemeState discards cached lookups', () => {
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    addRoot('awsui-visual-refresh');
    clearThemeState();
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
  });

  test('runs one document-wide query per theme within synchronous work', () => {
    const querySelector = jest.spyOn(document, 'querySelector');
    for (let i = 0; i < 10; i++) {
      isThemeActive(Theme.VisualRefresh);
      isThemeActive(Theme.OneTheme);
    }
    expect(querySelector).toHaveBeenCalledTimes(2);
    querySelector.mockRestore();
  });

  test('skips the document-wide query when the global flag is set', () => {
    window[awsuiVisualRefreshFlag] = () => true;
    window[awsuiGlobalFlagsSymbol] = { oneTheme: true };
    const querySelector = jest.spyOn(document, 'querySelector');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
    expect(querySelector).not.toHaveBeenCalled();
    querySelector.mockRestore();
  });
});

describe('without a body element', () => {
  let body: HTMLElement;
  beforeEach(() => {
    body = document.body;
    body.remove();
  });
  afterEach(() => {
    document.documentElement.appendChild(body);
  });

  test('returns false when no flag is set', () => {
    expect(document.body).toBeNull();
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('falls back to the global flags', () => {
    window[awsuiVisualRefreshFlag] = () => true;
    window[awsuiGlobalFlagsSymbol] = { oneTheme: true };
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });
});

describe('theme isolation', () => {
  test('activating one theme via class does not activate visual refresh', () => {
    document.body.classList.add('awsui-one-theme');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });

  test('activating visual refresh via class does not activate one theme', () => {
    document.body.classList.add('awsui-visual-refresh');
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });

  test('activating one theme via flag does not activate visual refresh', () => {
    window[awsuiGlobalFlagsSymbol] = { oneTheme: true };
    expect(isThemeActive(Theme.VisualRefresh)).toBe(false);
    expect(isThemeActive(Theme.OneTheme)).toBe(true);
  });

  test('activating visual refresh via symbol does not activate one theme', () => {
    window[awsuiVisualRefreshFlag] = () => true;
    expect(isThemeActive(Theme.VisualRefresh)).toBe(true);
    expect(isThemeActive(Theme.OneTheme)).toBe(false);
  });
});
