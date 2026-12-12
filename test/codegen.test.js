import test from 'node:test';
import assert from 'node:assert/strict';
import { coalesceRecordedEvents } from '../src/codegen.js';

test('coalesceRecordedEvents merges click+type on inputs and coalesces scrolls', () => {
  const steps = coalesceRecordedEvents([
    { type: 'click', selector: 'input[name="q"]', isTextInput: true, ts: 1000 },
    { type: 'type', selector: 'input[name="q"]', text: 'hello', ts: 1450 },
    { type: 'press', key: 'Enter', ts: 1900 },
    { type: 'scroll', y: 120, ts: 2300 },
    { type: 'scroll', y: 180, ts: 2700 },
    { type: 'click', selector: '#save', isTextInput: false, ts: 3400 },
  ]);

  assert.deepEqual(steps, [
    { wait: 500 },
    { type: { selector: 'input[name="q"]', text: 'hello', delay: 55 } },
    { wait: 450 },
    { press: 'Enter' },
    { wait: 800 },
    { scroll: { y: 300, duration: 500 } },
    { wait: 700 },
    { click: '#save' },
    { wait: 1000 },
  ]);
});

test('coalesceRecordedEvents returns a safe starter sequence when empty', () => {
  const steps = coalesceRecordedEvents([]);
  assert.deepEqual(steps, [{ wait: 600 }, { hover: 'body' }, { wait: 800 }]);
});
