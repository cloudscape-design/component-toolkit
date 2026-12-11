// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import { findUpUntil } from '../../dom/index.js';
import { createSingletonHandler } from '../singleton-handler/index.js';
import { useStableCallback } from '../stable-callback/index.js';
import { isDevelopment } from '../is-development.js';
import { warnOnce } from '../logging.js';
import { awsuiVisualRefreshFlag, getGlobal, getGlobalFlag } from '../global-flags/index.js';
import { safeMatchMedia } from '../utils/safe-match-media.js';

// Ancestor lookups resolved during the current observer fan-out, keyed by mode and then by element.
// Subscribers often share most of their ancestors, so this lets each shared node be checked once
// per fan-out instead of once per subscriber. It is null outside a fan-out, since the DOM can change
// between mutation batches.
let fanOutCache: null | Map<string, Map<HTMLElement, boolean>> = null;

function hasMatchingAncestor(mode: string, element: HTMLElement, test: (node: HTMLElement) => boolean): boolean {
  if (!fanOutCache) {
    return !!findUpUntil(element, test);
  }
  let cache = fanOutCache.get(mode);
  if (!cache) {
    cache = new Map();
    fanOutCache.set(mode, cache);
  }
  const visited: Array<HTMLElement> = [];
  const match = findUpUntil(element, node => {
    if (cache.has(node)) {
      return true;
    }
    visited.push(node);
    return test(node);
  });
  // A cached node records whether it or any of its ancestors matched, not whether it matched itself.
  const result = match ? (cache.get(match) ?? true) : false;
  for (const node of visited) {
    cache.set(node, result);
  }
  return result;
}

const hasMotionDisabledClass = (node: HTMLElement) => node.classList.contains('awsui-motion-disabled');

// Reads the live DOM rather than the fan-out cache. A fan-out runs inside unstable_batchedUpdates,
// so with legacy roots React runs layout effects before it ends, and an effect may change a mode
// class and then call this. The detectors tolerate a stale cached result, since the class change
// schedules a fresh fan-out, but a direct caller gets no second chance.
export function isMotionDisabled(element: HTMLElement): boolean {
  return !!findUpUntil(element, hasMotionDisabledClass) || safeMatchMedia(element, '(prefers-reduced-motion: reduce)');
}

function detectReducedMotion(element: HTMLElement): boolean {
  return (
    hasMatchingAncestor('motion', element, hasMotionDisabledClass) ||
    safeMatchMedia(element, '(prefers-reduced-motion: reduce)')
  );
}

// Generic hook for detecting mode changes via DOM mutation observation.
// Prevents unnecessary re-renders by only updating state when the value actually changes.
function useModeDetector<T>(
  elementRef: React.RefObject<HTMLElement>,
  detector: (node: HTMLElement) => T,
  initialValue: T
): T {
  const [value, setValue] = useState<T>(initialValue);
  useMutationObserver(elementRef, node => {
    const newValue = detector(node);
    /**
     * React has a behavior that triggers a re-render even if the same value is provided in the setState, while it does not
     * commit any changes to the DOM (commit phase) the function rerenders. This causes a false react act warnings in testing
     * and any component using the Transition component which in return uses this hook will possibly have false react warnings.
     *
     * To fix this, we manually stop setting the state ourselves if we see the same value.
     * References:  https://www.reddit.com/r/reactjs/comments/1ej505e/why_does_it_rerender_even_when_state_is_same/#:~:text=If%20the%20new%20value%20you,shouldn't%20affect%20your%20code
     */
    if (newValue !== value) {
      setValue(newValue);
    }
  });
  return value;
}

function detectCurrentMode(node: HTMLElement): 'light' | 'dark' {
  const isDark = hasMatchingAncestor(
    'dark',
    node,
    node => node.classList.contains('awsui-polaris-dark-mode') || node.classList.contains('awsui-dark-mode')
  );
  return isDark ? 'dark' : 'light';
}

function detectDensityMode(node: HTMLElement): 'comfortable' | 'compact' {
  const isCompact = hasMatchingAncestor(
    'compact',
    node,
    node => node.classList.contains('awsui-polaris-compact-mode') || node.classList.contains('awsui-compact-mode')
  );
  return isCompact ? 'compact' : 'comfortable';
}

// Note that this hook doesn't take into consideration @media print (unlike the dark mode CSS),
// due to challenges with cross-browser implementations of media/print state change listeners.
// This means that components using this hook will render in dark mode even when printing.
export function useCurrentMode(elementRef: React.RefObject<HTMLElement>) {
  return useModeDetector(elementRef, detectCurrentMode, 'light');
}

export function useDensityMode(elementRef: React.RefObject<HTMLElement>) {
  return useModeDetector(elementRef, detectDensityMode, 'comfortable');
}

export function useReducedMotion(elementRef: React.RefObject<HTMLElement>) {
  return useModeDetector(elementRef, detectReducedMotion, false);
}

const useMutationSingleton = createSingletonHandler<void>(handler => {
  const observer = new MutationObserver(() => {
    // handler() runs every subscribed detector, and each walks from its own element to the root,
    // so they share one cache for this batch of mutations.
    fanOutCache = new Map();
    try {
      handler();
    } finally {
      fanOutCache = null;
    }
  });
  // Modes are only expressed as classes, so other attribute changes (such as the focus-visible
  // attribute that is written to <body> on every keydown) don't need to wake any subscriber.
  // Observe from <html>, since mode classes there apply too.
  observer.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
});

function useMutationObserver(elementRef: React.RefObject<HTMLElement>, onChange: (element: HTMLElement) => void) {
  const handler = useStableCallback(() => {
    if (elementRef.current) {
      onChange(elementRef.current);
    }
  });
  useMutationSingleton(handler);

  useEffect(() => {
    handler();
  }, [handler]);
}

export enum Theme {
  VisualRefresh = 'visual-refresh',
  OneTheme = 'one-theme',
}

// When multiple theme flags are enabled, only the highest-priority (lower index) theme's body class is applied.
const themePrecedence: Array<Theme> = [Theme.OneTheme, Theme.VisualRefresh];
interface ThemeDefinition {
  className: string;
  isFlagActive: () => boolean;
}

const themeDefinitions: Record<Theme, ThemeDefinition> = {
  [Theme.VisualRefresh]: {
    className: 'awsui-visual-refresh',
    isFlagActive: () => !!getGlobal()?.[awsuiVisualRefreshFlag]?.(),
  },
  [Theme.OneTheme]: {
    className: 'awsui-one-theme',
    isFlagActive: () => !!getGlobalFlag('oneTheme'),
  },
};

const allThemes = Object.values(Theme);

// Results of document-wide theme class lookups, shared until the current synchronous work finishes.
// Components check the theme on every render, and some jsdom versions walk the whole DOM on every
// query, so a render pass shares one lookup per theme instead.
let documentLookups: null | Map<Theme, boolean> = null;

function hasThemeClassName(theme: Theme) {
  if (typeof document === 'undefined') {
    return false;
  }
  const className = themeDefinitions[theme].className;
  if (document.body?.classList.contains(className) || document.documentElement.classList.contains(className)) {
    return true;
  }
  if (!documentLookups) {
    documentLookups = new Map();
    // Not queueMicrotask, which Jest's fake timers replace.
    Promise.resolve().then(() => {
      documentLookups = null;
    });
  }
  let found = documentLookups.get(theme);
  if (found === undefined) {
    found = !!document.querySelector(`.${className}`);
    documentLookups.set(theme, found);
  }
  return found;
}

// A theme is active if its global flag is set or its class is set (usually on <body>).
export function isThemeActive(theme: Theme): boolean {
  return themeDefinitions[theme].isFlagActive() || hasThemeClassName(theme);
}

function applyThemeClassName(theme: Theme) {
  if (typeof document !== 'undefined' && !hasThemeClassName(theme) && themeDefinitions[theme].isFlagActive()) {
    document.body?.classList.add(themeDefinitions[theme].className);
  }
}

export interface InitThemesOptions {
  /**
   * When true, skip applying the visual-refresh body class.
   * Use this for packages where visual refresh styles are always active (ALWAYS_VISUAL_REFRESH mode),
   * so the body class is unnecessary — only one-theme class will be applied.
   */
  skipVisualRefresh?: boolean;
}

export function initThemes(options?: InitThemesOptions) {
  const flaggedThemes = themePrecedence.filter(theme => {
    if (options?.skipVisualRefresh && theme === Theme.VisualRefresh) {
      return false;
    }
    return themeDefinitions[theme].isFlagActive();
  });
  if (isDevelopment && flaggedThemes.length > 1) {
    warnOnce(
      'Theme',
      `Multiple theme flags are enabled (${flaggedThemes.join(', ')}). ` +
        `Only the highest-priority theme (${flaggedThemes[0]}) is applied.`
    );
  }
  if (flaggedThemes.length > 0) {
    applyThemeClassName(flaggedThemes[0]);
  }
}

let runtimeVisualRefresh: undefined | boolean = undefined;

// Resets applied theme state: removes every theme's body class and clears the memoized state.
export function clearThemeState() {
  runtimeVisualRefresh = undefined;
  documentLookups = null;
  if (typeof document !== 'undefined') {
    for (const theme of allThemes) {
      document.body?.classList.remove(themeDefinitions[theme].className);
    }
  }
}

// @deprecated Use `clearThemeState` instead.
export function clearVisualRefreshState() {
  clearThemeState();
}

export function useRuntimeVisualRefresh() {
  if (runtimeVisualRefresh === undefined) {
    initThemes();
    // One Theme needs to activate the same visual refresh behavior as the
    // Visual Refresh theme, so both themes count as visual refresh here.
    runtimeVisualRefresh = isThemeActive(Theme.VisualRefresh) || isThemeActive(Theme.OneTheme);
  }
  if (isDevelopment) {
    const visualRefreshActive = isThemeActive(Theme.VisualRefresh) || isThemeActive(Theme.OneTheme);
    if (visualRefreshActive !== runtimeVisualRefresh) {
      warnOnce(
        'Visual Refresh',
        'Dynamic theme change detected. This is not supported. ' +
          'Make sure the theme class (e.g. `awsui-visual-refresh` or `awsui-one-theme`) is attached to ' +
          'the `<body>` element before the initial React render.'
      );
    }
  }
  return runtimeVisualRefresh;
}
