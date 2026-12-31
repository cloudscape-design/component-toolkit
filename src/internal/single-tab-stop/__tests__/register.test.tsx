// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { createRef, useContext, useRef } from 'react';
import { act, render, waitFor } from '@testing-library/react';

import {
  SingleTabStopNavigationAPI,
  SingleTabStopNavigationContext,
  SingleTabStopNavigationProvider,
  useSingleTabStopNavigation,
} from '../';

function Button(props: React.HTMLAttributes<HTMLButtonElement>) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { tabIndex } = useSingleTabStopNavigation(buttonRef, { tabIndex: props.tabIndex });
  return <button {...props} ref={buttonRef} tabIndex={tabIndex} />;
}

function ButtonGroup({
  buttons,
  getNextFocusTarget,
  onRegisterFocusable,
  onUnregisterActive,
  isElementSuppressed,
  apiRef,
}: {
  buttons: string[];
  getNextFocusTarget: () => null | HTMLElement;
  onRegisterFocusable?: (element: Element) => void;
  onUnregisterActive?: (element: Element) => void;
  isElementSuppressed?: (element: Element) => boolean;
  apiRef: React.Ref<SingleTabStopNavigationAPI>;
}) {
  return (
    <SingleTabStopNavigationProvider
      ref={apiRef}
      navigationActive={true}
      getNextFocusTarget={getNextFocusTarget}
      onRegisterFocusable={onRegisterFocusable}
      onUnregisterActive={onUnregisterActive}
      isElementSuppressed={isElementSuppressed}
    >
      <div>
        {buttons.map(id => (
          <Button key={id} data-testid={id}>
            {id}
          </Button>
        ))}
        <button data-testid="X" tabIndex={0}>
          X
        </button>
      </div>
    </SingleTabStopNavigationProvider>
  );
}

function getButton(testId: string) {
  return document.querySelector(`[data-testid="${testId}"]`) as null | HTMLElement;
}

test('registers focusable elements', () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const { rerender } = render(
    <ButtonGroup buttons={['A', 'B', 'C']} getNextFocusTarget={() => getButton('A')} apiRef={apiRef} />
  );
  const buttons = [getButton('A')!, getButton('B')!, getButton('C')!, getButton('X')!];

  expect(apiRef.current!.isRegistered(buttons[0])).toBe(true);
  expect(apiRef.current!.isRegistered(buttons[1])).toBe(true);
  expect(apiRef.current!.isRegistered(buttons[2])).toBe(true);
  expect(apiRef.current!.isRegistered(buttons[3])).toBe(false);

  rerender(<ButtonGroup buttons={['A', 'B']} getNextFocusTarget={() => getButton('A')} apiRef={apiRef} />);

  expect(apiRef.current!.isRegistered(buttons[0])).toBe(true);
  expect(apiRef.current!.isRegistered(buttons[1])).toBe(true);
  expect(apiRef.current!.isRegistered(buttons[2])).toBe(false);
  expect(apiRef.current!.isRegistered(buttons[3])).toBe(false);
});

test('updates and retrieves focus target', () => {
  const focusTarget = { current: 'A' };
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  render(
    <ButtonGroup buttons={['A', 'B']} getNextFocusTarget={() => getButton(focusTarget.current)} apiRef={apiRef} />
  );

  expect(getButton('A')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('B')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('X')).toHaveAttribute('tabIndex', '0');

  apiRef.current!.updateFocusTarget();
  expect(apiRef.current!.getFocusTarget()).toBe(getButton('A'));
  expect(getButton('A')).toHaveAttribute('tabIndex', '0');
  expect(getButton('B')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('X')).toHaveAttribute('tabIndex', '0');

  focusTarget.current = 'B';
  apiRef.current!.updateFocusTarget();
  expect(apiRef.current!.getFocusTarget()).toBe(getButton('B'));
  expect(getButton('A')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('B')).toHaveAttribute('tabIndex', '0');
  expect(getButton('X')).toHaveAttribute('tabIndex', '0');

  focusTarget.current = 'X';
  apiRef.current!.updateFocusTarget();
  expect(apiRef.current!.getFocusTarget()).toBe(getButton('X'));
  expect(getButton('A')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('B')).toHaveAttribute('tabIndex', '-1');
  expect(getButton('X')).toHaveAttribute('tabIndex', '0');
});

test('ignores elements that are suppressed', () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const { rerender } = render(
    <ButtonGroup buttons={['A', 'B']} getNextFocusTarget={() => getButton('A')} apiRef={apiRef} />
  );

  apiRef.current!.updateFocusTarget();
  expect(getButton('A')).toHaveAttribute('tabIndex', '0');
  expect(getButton('B')).toHaveAttribute('tabIndex', '-1');

  const isElementSuppressed = (element: Element) => element === getButton('B') || element === getButton('C');
  rerender(
    <ButtonGroup
      buttons={['A', 'B', 'C']}
      getNextFocusTarget={() => getButton('A')}
      isElementSuppressed={isElementSuppressed}
      apiRef={apiRef}
    />
  );
  // Newly registered elements are checked right away.
  expect(getButton('C')).toHaveAttribute('tabIndex', '0');
  // Already registered elements are checked when the focus target is updated.
  expect(getButton('B')).toHaveAttribute('tabIndex', '-1');
  apiRef.current!.updateFocusTarget();
  expect(getButton('A')).toHaveAttribute('tabIndex', '0');
  expect(getButton('B')).toHaveAttribute('tabIndex', '0');
  expect(getButton('C')).toHaveAttribute('tabIndex', '0');
});

test('calls onUnregisterActive when the focused element is unregistered', async () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const initialOnUnregisterActive = jest.fn();
  const onUnregisterActive = jest.fn();
  const { rerender } = render(
    <ButtonGroup
      buttons={['A', 'B']}
      getNextFocusTarget={() => getButton('A')}
      onUnregisterActive={initialOnUnregisterActive}
      apiRef={apiRef}
    />
  );

  const buttonA = getButton('A')!;
  buttonA.focus();

  rerender(
    <ButtonGroup
      buttons={['B']}
      getNextFocusTarget={() => getButton('B')}
      onUnregisterActive={onUnregisterActive}
      apiRef={apiRef}
    />
  );
  await waitFor(() => {
    expect(onUnregisterActive).toHaveBeenCalledWith(buttonA);
  });
  expect(initialOnUnregisterActive).not.toHaveBeenCalled();
});

test('does not re-register focusables on re-render', async () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const onRegisterFocusable = jest.fn();
  const onUnregisterActive = jest.fn();
  const props = { buttons: ['A', 'B'], getNextFocusTarget: () => getButton('A'), apiRef };
  const { rerender } = render(
    <ButtonGroup {...props} onRegisterFocusable={onRegisterFocusable} onUnregisterActive={onUnregisterActive} />
  );
  expect(onRegisterFocusable).toHaveBeenCalledTimes(2);

  getButton('A')!.focus();
  // New callback identities must not cause re-registration either.
  rerender(
    <ButtonGroup
      {...props}
      onRegisterFocusable={x => onRegisterFocusable(x)}
      onUnregisterActive={x => onUnregisterActive(x)}
    />
  );
  rerender(
    <ButtonGroup
      {...props}
      onRegisterFocusable={x => onRegisterFocusable(x)}
      onUnregisterActive={x => onUnregisterActive(x)}
    />
  );

  expect(onRegisterFocusable).toHaveBeenCalledTimes(2);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(onUnregisterActive).not.toHaveBeenCalled();
  expect(apiRef.current!.isRegistered(getButton('A')!)).toBe(true);
  expect(apiRef.current!.isRegistered(getButton('B')!)).toBe(true);
});

test('re-registers when the ref points to a new element', () => {
  function SwappableButton({ variant }: { variant: 'button' | 'link' }) {
    const ref = useRef<HTMLElement>(null);
    const { tabIndex } = useSingleTabStopNavigation(ref);
    return variant === 'button' ? (
      <button ref={ref as React.RefObject<HTMLButtonElement>} tabIndex={tabIndex} data-testid="target" />
    ) : (
      <a ref={ref as React.RefObject<HTMLAnchorElement>} href="#" tabIndex={tabIndex} data-testid="target" />
    );
  }
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const renderWith = (variant: 'button' | 'link') => (
    <SingleTabStopNavigationProvider
      ref={apiRef}
      navigationActive={true}
      getNextFocusTarget={() => getButton('target')}
    >
      <SwappableButton variant={variant} />
    </SingleTabStopNavigationProvider>
  );
  const { rerender } = render(renderWith('button'));
  const button = getButton('target')!;
  act(() => apiRef.current!.updateFocusTarget());
  expect(apiRef.current!.isRegistered(button)).toBe(true);

  rerender(renderWith('link'));
  const link = getButton('target')!;
  expect(link.tagName).toBe('A');
  expect(apiRef.current!.isRegistered(button)).toBe(false);
  expect(apiRef.current!.isRegistered(link)).toBe(true);

  act(() => apiRef.current!.updateFocusTarget());
  expect(link).toHaveAttribute('tabIndex', '0');
});

test('unregisters when navigation becomes inactive', () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const renderWith = (tabIndex?: number) => (
    <SingleTabStopNavigationProvider ref={apiRef} navigationActive={true} getNextFocusTarget={() => getButton('A')}>
      <Button data-testid="A" tabIndex={tabIndex} />
    </SingleTabStopNavigationProvider>
  );
  const { rerender } = render(renderWith());
  const button = getButton('A')!;
  expect(apiRef.current!.isRegistered(button)).toBe(true);

  rerender(renderWith(-1));
  expect(apiRef.current!.isRegistered(button)).toBe(false);

  rerender(renderWith());
  expect(apiRef.current!.isRegistered(button)).toBe(true);
});

test('stays registered in strict mode', () => {
  const apiRef = createRef<SingleTabStopNavigationAPI>();
  const onRegisterFocusable = jest.fn();
  const { unmount } = render(
    <React.StrictMode>
      <ButtonGroup
        buttons={['A']}
        getNextFocusTarget={() => getButton('A')}
        onRegisterFocusable={onRegisterFocusable}
        apiRef={apiRef}
      />
    </React.StrictMode>
  );
  const button = getButton('A')!;
  expect(apiRef.current!.isRegistered(button)).toBe(true);
  act(() => apiRef.current!.updateFocusTarget());
  expect(button).toHaveAttribute('tabIndex', '0');

  const api = apiRef.current!;
  unmount();
  expect(api.isRegistered(button)).toBe(false);
});

test('context defaults', () => {
  function Button() {
    const context = useContext(SingleTabStopNavigationContext);
    // Checking the default registerFocusable is defined.
    context.registerFocusable(document.createElement('div'), () => {})();
    return <button>{context.navigationActive ? 'active' : 'inactive'}</button>;
  }

  render(<Button />);

  expect(document.querySelector('button')!.textContent).toBe('inactive');
});
