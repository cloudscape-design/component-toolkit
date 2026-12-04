// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { safeJsonStringify } from '../safe-json-stringify';

test('serializes the value using the replacer', () => {
  expect(safeJsonStringify({ a: 1, b: 2 }, (key, value) => (key === 'b' ? undefined : value))).toBe('{"a":1}');
});

test('returns undefined when the value cannot be serialized', () => {
  const circular: any = {};
  circular.self = circular;
  expect(safeJsonStringify({ value: BigInt(1) })).toBeUndefined();
  expect(safeJsonStringify(circular)).toBeUndefined();
});
