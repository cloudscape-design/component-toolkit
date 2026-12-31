// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

'use client';
import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useEffectOnUpdate } from '../use-effect-on-update/index.js';
import nodeBelongs from '../../dom/node-belongs.js';

export type FocusableChangeHandler = (isFocusable: boolean) => void;

type RegisterFocusable = (focusable: HTMLElement, handler: FocusableChangeHandler) => () => void;

const defaultValue: {
  navigationActive: boolean;
  registerFocusable: RegisterFocusable;
  resetFocusTarget(): void;
} = {
  navigationActive: false,
  registerFocusable: () => () => {},
  resetFocusTarget: () => {},
};

/**
 * Single tab stop navigation context is used together with keyboard navigation that requires a single tab stop.
 * It instructs interactive elements to override tab indices for just a single one to remain user-focusable.
 */
export const SingleTabStopNavigationContext = createContext(defaultValue);

export function useSingleTabStopNavigation(
  focusable: null | React.RefObject<HTMLElement>,
  options?: { tabIndex?: number }
) {
  const { navigationActive: contextNavigationActive, registerFocusable } = useContext(SingleTabStopNavigationContext);
  const [focusTargetActive, setFocusTargetActive] = useState(false);
  const navigationDisabled = options?.tabIndex && options?.tabIndex < 0;
  const navigationActive = contextNavigationActive && !navigationDisabled;

  // Registration is relatively costly, so it is only renewed when the element or the context changes.
  // The effect still runs after every render to notice when the ref points to a new element.
  const registration = useRef<null | {
    element: HTMLElement;
    registerFocusable: RegisterFocusable;
    unregister: () => void;
  }>(null);
  useLayoutEffect(() => {
    const element = (navigationActive && focusable?.current) || null;
    const current = registration.current;
    if (current ? current.element === element && current.registerFocusable === registerFocusable : !element) {
      return;
    }
    current?.unregister();
    registration.current = element
      ? {
          element,
          registerFocusable,
          unregister: registerFocusable(element, isFocusable => setFocusTargetActive(isFocusable)),
        }
      : null;
  });
  useLayoutEffect(
    () => () => {
      registration.current?.unregister();
      registration.current = null;
    },
    []
  );

  let tabIndex = options?.tabIndex;
  if (navigationActive) {
    tabIndex = !focusTargetActive ? -1 : (options?.tabIndex ?? 0);
  }

  return { navigationActive, tabIndex };
}

interface SingleTabStopNavigationProviderProps {
  navigationActive: boolean;
  children: React.ReactNode;
  getNextFocusTarget: () => null | HTMLElement;
  isElementSuppressed?(focusableElement: Element): boolean;
  onRegisterFocusable?(focusableElement: Element): void;
  /**
   * Called after a focusable unregisters while focus is inside it, so that the provider can restore focus.
   * Focusables unregister when they unmount, stop being the hook's ref target, or leave navigation. Elements
   * removed from the DOM outside of React do not unregister, so this is not called for them.
   */
  onUnregisterActive?(focusableElement: Element): void;
}

export interface SingleTabStopNavigationAPI {
  updateFocusTarget(): void;
  getFocusTarget(): null | HTMLElement;
  isRegistered(element: Element): boolean;
}

export function SingleTabStopNavigationReset({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <SingleTabStopNavigationContext.Provider value={defaultValue}>{children}</SingleTabStopNavigationContext.Provider>
  );
}

export const SingleTabStopNavigationProvider = forwardRef(
  (
    {
      navigationActive,
      children,
      getNextFocusTarget,
      isElementSuppressed,
      onRegisterFocusable,
      onUnregisterActive,
    }: SingleTabStopNavigationProviderProps,
    ref: React.Ref<SingleTabStopNavigationAPI>
  ) => {
    // A set of registered focusable elements that can use keyboard navigation.
    const focusables = useRef(new Set<Element>());
    // A map of registered focusable element handlers to update the respective tab indices.
    const focusHandlers = useRef(new Map<Element, FocusableChangeHandler>());
    // A map of focusable element states to avoid issuing unnecessary updates to registered elements.
    const focusablesState = useRef(new WeakMap<Element, boolean>());
    // A reference to the currently focused element.
    const focusTarget = useRef<null | HTMLElement>(null);
    // Registrations outlive the render they were made in, so they read the latest callbacks from here.
    const callbacks = useRef({ isElementSuppressed, onRegisterFocusable, onUnregisterActive });
    callbacks.current = { isElementSuppressed, onRegisterFocusable, onUnregisterActive };

    const parentContext = useContext(SingleTabStopNavigationContext);
    const parentRegisterFocusable = parentContext.registerFocusable;

    // Register a focusable element to allow navigating into it.
    // The focusable element tabIndex is only set to 0 if the element matches the focus target.
    // The function is kept stable so that focusables do not re-register on every render.
    const registerFocusable = useCallback(
      (focusableElement: HTMLElement, changeHandler: FocusableChangeHandler) => {
        // In case the contexts are nested, we must ensure that components register to all of them,
        // so that switching between contexts dynamically is possible.
        const parentUnregister = parentRegisterFocusable(focusableElement, changeHandler);

        focusables.current.add(focusableElement);
        focusHandlers.current.set(focusableElement, changeHandler);
        const isFocusable = !!focusablesState.current.get(focusableElement);
        const newIsFocusable =
          focusTarget.current === focusableElement || !!callbacks.current.isElementSuppressed?.(focusableElement);
        if (newIsFocusable !== isFocusable) {
          focusablesState.current.set(focusableElement, newIsFocusable);
          changeHandler(newIsFocusable);
        }
        callbacks.current.onRegisterFocusable?.(focusableElement);

        return () => {
          parentUnregister();
          focusables.current.delete(focusableElement);
          focusHandlers.current.delete(focusableElement);
          if (nodeBelongs(focusableElement, document.activeElement)) {
            // Wait for unmounted node to get removed from the DOM.
            setTimeout(() => callbacks.current.onUnregisterActive?.(focusableElement), 0);
          }
        };
      },
      [parentRegisterFocusable]
    );

    // Update focus target with next single focusable element and notify all registered focusables of a change.
    function updateFocusTarget(forceUpdate = false) {
      focusTarget.current = getNextFocusTarget();
      for (const focusableElement of focusables.current) {
        const isFocusable = focusablesState.current.get(focusableElement) ?? false;
        const newIsFocusable = focusTarget.current === focusableElement || !!isElementSuppressed?.(focusableElement);
        if (newIsFocusable !== isFocusable || forceUpdate) {
          focusablesState.current.set(focusableElement, newIsFocusable);
          focusHandlers.current.get(focusableElement)!(newIsFocusable);
        }
      }
    }
    function resetFocusTarget() {
      updateFocusTarget(true);
    }
    function getFocusTarget() {
      return focusTarget.current;
    }
    function isRegistered(element: Element) {
      return focusables.current.has(element);
    }
    useImperativeHandle(ref, () => ({ updateFocusTarget, getFocusTarget, isRegistered }));

    // Only one STSN context should be active at a time.
    // The outer context is preferred over the inners. The components using STSN
    // must either work with either outer or inner context, or an explicit switch mechanism
    // needs to be implemented (that turns the outer context on and off based on user interaction).
    const value = parentContext.navigationActive
      ? parentContext
      : { navigationReset: false, navigationActive, registerFocusable, updateFocusTarget, resetFocusTarget };

    // When contexts switching occurs, it is essential that the now-active one updates the focus target
    // to ensure the tab indices are correctly set.
    useEffectOnUpdate(() => {
      if (parentContext.navigationActive) {
        parentContext.resetFocusTarget();
      } else {
        resetFocusTarget();
      }
      // The updateFocusTarget and its dependencies must be pure.
    }, [parentContext.navigationActive]);

    return <SingleTabStopNavigationContext.Provider value={value}>{children}</SingleTabStopNavigationContext.Provider>;
  }
);
