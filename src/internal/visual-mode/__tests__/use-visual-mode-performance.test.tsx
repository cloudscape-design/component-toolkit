// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { useLayoutEffect, useRef } from 'react';
import { isMotionDisabled, useCurrentMode, useDensityMode, useReducedMotion } from '../index';
import { render, screen } from '@testing-library/react';
import { mutate } from './utils';

function ModeRender({ testId }: { testId: string }) {
  const ref = useRef(null);
  const colorMode = useCurrentMode(ref);
  const densityMode = useDensityMode(ref);
  return (
    <div ref={ref} data-testid={testId}>
      {colorMode}-{densityMode}
    </div>
  );
}

/** Renders `count` detectors under a shared ancestor chain of the given depth. */
function ManyDetectors({ count, depth }: { count: number; depth: number }) {
  let tree = (
    <>
      {Array.from({ length: count }, (_, i) => (
        <ModeRender key={i} testId={`detector-${i}`} />
      ))}
    </>
  );
  for (let i = 0; i < depth; i++) {
    tree = <div className={`level-${i}`}>{tree}</div>;
  }
  return tree;
}

function spyOnClassListReads() {
  const spy = jest.fn();
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'classList')!;
  jest.spyOn(Element.prototype, 'classList', 'get').mockImplementation(function (this: Element) {
    spy();
    return descriptor.get!.call(this);
  });
  return spy;
}

afterEach(() => {
  jest.restoreAllMocks();
  // Reset shared state explicitly rather than in each test, so that one failing assertion
  // cannot leave a mode class behind and cascade into unrelated failures.
  document.documentElement.className = '';
  document.body.className = '';
  document.body.replaceChildren();
});

describe('mode detection cost', () => {
  test('does not wake subscribers for attribute changes that cannot affect a mode', async () => {
    render(<ManyDetectors count={5} depth={3} />);

    const reads = spyOnClassListReads();
    await mutate(() => document.body.setAttribute('data-awsui-focus-visible', 'true'));
    expect(reads).not.toHaveBeenCalled();

    await mutate(() => document.body.removeAttribute('data-awsui-focus-visible'));
    expect(reads).not.toHaveBeenCalled();
  });

  test('shares ancestor lookups between subscribers within a single flush', async () => {
    const depth = 20;
    async function countReadsForOneFlush(detectorCount: number) {
      const { container, unmount } = render(<ManyDetectors count={detectorCount} depth={depth} />);
      const reads = spyOnClassListReads();
      await mutate(() => container.classList.add('unrelated-class'));
      const total = reads.mock.calls.length;
      jest.restoreAllMocks();
      unmount();
      return total;
    }

    const withForty = await countReadsForOneFlush(40);
    const withEighty = await countReadsForOneFlush(80);

    // Assert the marginal cost of one more subscriber, which is what memoization bounds.
    // Each additional subscriber should only read its own element's classList, once per
    // detected mode, because its ancestors were already resolved by an earlier subscriber.
    // Without memoization each one re-walks the shared chain instead, so the marginal cost
    // would scale with `depth`.
    const marginalReadsPerSubscriber = (withEighty - withForty) / 40;
    expect(marginalReadsPerSubscriber).toBeLessThan(depth / 2);
  });

  test('does not reuse cached lookups across separate flushes', async () => {
    const { container } = render(<ModeRender testId="detector" />);
    expect(screen.getByTestId('detector')).toHaveTextContent('light-comfortable');

    await mutate(() => container.classList.add('awsui-dark-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('dark-comfortable');

    await mutate(() => container.classList.add('awsui-compact-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('dark-compact');

    await mutate(() => container.classList.remove('awsui-dark-mode', 'awsui-compact-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('light-comfortable');
  });

  test('resolves each subscriber independently when modes differ by subtree', async () => {
    const { container } = render(
      <>
        <div className="dark-root">
          <ModeRender testId="in-dark" />
        </div>
        <div className="compact-root">
          <ModeRender testId="in-compact" />
        </div>
        <ModeRender testId="in-neither" />
      </>
    );

    await mutate(() => {
      container.querySelector('.dark-root')!.classList.add('awsui-dark-mode');
      container.querySelector('.compact-root')!.classList.add('awsui-compact-mode');
    });

    expect(screen.getByTestId('in-dark')).toHaveTextContent('dark-comfortable');
    expect(screen.getByTestId('in-compact')).toHaveTextContent('light-compact');
    expect(screen.getByTestId('in-neither')).toHaveTextContent('light-comfortable');
  });

  test('detects a mode class applied above body', async () => {
    render(<ModeRender testId="detector" />);
    expect(screen.getByTestId('detector')).toHaveTextContent('light-comfortable');

    await mutate(() => document.documentElement.classList.add('awsui-dark-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('dark-comfortable');

    await mutate(() => document.documentElement.classList.remove('awsui-dark-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('light-comfortable');
  });

  test('isMotionDisabled reads the live DOM when called during a fan-out', async () => {
    const wrapper = document.createElement('div');
    document.body.appendChild(wrapper);
    let observedDuringFlush: boolean | undefined = undefined;

    function MotionSubscriber() {
      const ref = useRef(null);
      useReducedMotion(ref);
      return <div ref={ref} />;
    }

    // This effect runs inside the fan-out, after MotionSubscriber has already resolved (and
    // cached) the motion lookup for the shared ancestor chain.
    function MutatingDuringFlush() {
      const ref = useRef<HTMLDivElement>(null);
      const colorMode = useCurrentMode(ref);
      useLayoutEffect(() => {
        if (colorMode === 'dark' && ref.current) {
          wrapper.classList.add('awsui-motion-disabled');
          observedDuringFlush = isMotionDisabled(ref.current);
        }
      }, [colorMode]);
      return <div ref={ref} />;
    }

    render(
      <>
        <MotionSubscriber />
        <MutatingDuringFlush />
      </>,
      { container: wrapper }
    );
    await mutate(() => wrapper.classList.add('awsui-dark-mode'));

    expect(observedDuringFlush).toBe(true);
  });

  test('resolves subscribers that share a non-matching ancestor below the mode class', async () => {
    const { container } = render(
      <div className="outer">
        <div className="inner">
          <ModeRender testId="first" />
          <ModeRender testId="second" />
        </div>
      </div>
    );

    await mutate(() => container.querySelector('.outer')!.classList.add('awsui-dark-mode'));
    expect(screen.getByTestId('first')).toHaveTextContent('dark-comfortable');
    expect(screen.getByTestId('second')).toHaveTextContent('dark-comfortable');
  });

  test('detects a mode applied to an intermediate ancestor rather than body', async () => {
    const { container } = render(
      <div className="outer">
        <div className="inner">
          <ModeRender testId="detector" />
        </div>
      </div>
    );
    const inner = container.querySelector('.inner')!;

    await mutate(() => inner.classList.add('awsui-dark-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('dark-comfortable');

    await mutate(() => inner.classList.remove('awsui-dark-mode'));
    expect(screen.getByTestId('detector')).toHaveTextContent('light-comfortable');
  });
});
