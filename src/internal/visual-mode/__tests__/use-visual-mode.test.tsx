// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { useRef } from 'react';
import { useCurrentMode, useDensityMode, useReducedMotion } from '../index';
import { render, screen } from '@testing-library/react';
import { mutate } from './utils';

describe('useCurrentMode', () => {
  function ModeRender() {
    const ref = useRef(null);
    const mode = useCurrentMode(ref);
    return (
      <div ref={ref} data-testid="current-mode">
        {mode}
      </div>
    );
  }

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {
      /*do not print anything to browser logs*/
    });
  });

  afterEach(() => {
    // ensure there are no react warnings
    expect(console.error).not.toHaveBeenCalled();
  });

  test('should detect light mode by default', () => {
    render(<ModeRender />);
    expect(screen.getByTestId('current-mode')).toHaveTextContent('light');
  });

  test('should detect dark mode', () => {
    render(
      <div className="awsui-polaris-dark-mode">
        <ModeRender />
      </div>
    );
    expect(screen.getByTestId('current-mode')).toHaveTextContent('dark');
  });

  test('should detect alternative dark mode class name', () => {
    render(
      <div className="awsui-dark-mode">
        <ModeRender />
      </div>
    );
    expect(screen.getByTestId('current-mode')).toHaveTextContent('dark');
  });

  test('should detect mode switch both ways', async () => {
    const { container } = render(<ModeRender />);
    expect(screen.getByTestId('current-mode')).toHaveTextContent('light');
    await mutate(() => container.classList.add('awsui-dark-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('dark');
    await mutate(() => container.classList.remove('awsui-dark-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('light');
  });

  test('should unmount properly', async () => {
    const { rerender, container } = render(<ModeRender />);
    rerender(<>empty content</>);
    await mutate(() => container.classList.add('awsui-dark-mode'));
  });
});

// The above suites cover majority of cases
describe('useDensityMode', () => {
  function ModeRender() {
    const ref = useRef(null);
    const mode = useDensityMode(ref);
    return (
      <div ref={ref} data-testid="current-mode">
        {mode}
      </div>
    );
  }

  test('should detect density modes', async () => {
    const { container } = render(<ModeRender />);

    // Default
    expect(screen.getByTestId('current-mode')).toHaveTextContent('comfortable');

    // External class
    await mutate(() => container.classList.add('awsui-compact-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('compact');
    await mutate(() => container.classList.remove('awsui-compact-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('comfortable');

    // Internal class
    await mutate(() => container.classList.add('awsui-polaris-compact-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('compact');
    await mutate(() => container.classList.remove('awsui-polaris-compact-mode'));
    expect(screen.getByTestId('current-mode')).toHaveTextContent('comfortable');
  });
});

describe('useReducedMotion', () => {
  function ModeRender() {
    const ref = useRef(null);
    const isReduced = useReducedMotion(ref);
    return (
      <div ref={ref} data-testid="target">
        {isReduced ? 'reduced' : 'full'}
      </div>
    );
  }

  test('should detect motion modes', async () => {
    const { container } = render(<ModeRender />);

    expect(screen.getByTestId('target')).toHaveTextContent('full');

    await mutate(() => container.classList.add('awsui-motion-disabled'));
    expect(screen.getByTestId('target')).toHaveTextContent('reduced');
    await mutate(() => container.classList.remove('awsui-motion-disabled'));
    expect(screen.getByTestId('target')).toHaveTextContent('full');
  });
});

describe('when document.body is missing', () => {
  function ModeRender() {
    const ref = useRef(null);
    const mode = useCurrentMode(ref);
    return (
      <div ref={ref} data-testid="current-mode">
        {mode}
      </div>
    );
  }

  let body: HTMLElement;
  beforeEach(() => {
    body = document.body;
    document.documentElement.removeChild(body);
  });
  afterEach(() => {
    document.documentElement.appendChild(body);
  });

  test('does not throw when the first subscriber mounts', () => {
    const container = document.createElement('div');
    expect(() => render(<ModeRender />, { container })).not.toThrow();
  });

  test('detects the initial mode without an observer', () => {
    const container = document.createElement('div');
    container.className = 'awsui-dark-mode';
    render(<ModeRender />, { container });
    expect(container).toHaveTextContent('dark');
  });

  test('does not observe mutations while the body is missing', async () => {
    const container = document.createElement('div');
    document.documentElement.appendChild(container);
    render(<ModeRender />, { container });
    expect(container).toHaveTextContent('light');
    await mutate(() => container.classList.add('awsui-dark-mode'));
    expect(container).toHaveTextContent('light');
    container.remove();
  });

  test('observes mutations again for subscribers mounted after the body is restored', async () => {
    const { unmount } = render(<ModeRender />, { container: document.createElement('div') });
    unmount();
    document.documentElement.appendChild(body);

    const { container } = render(<ModeRender />);
    expect(container).toHaveTextContent('light');
    await mutate(() => container.classList.add('awsui-dark-mode'));
    expect(container).toHaveTextContent('dark');
  });
});
