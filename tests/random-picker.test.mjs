import test from 'node:test';
import assert from 'node:assert/strict';
import { parseParticipants, pickParticipant } from '../js/features/randomPicker.js';

test('participant input ignores blank lines, preserves names and rejects duplicates or invalid limits', () => {
  assert.deepEqual(parseParticipants('  Амир  Алиев\r\n\n Марат\n'), ['Амир Алиев', 'Марат']);
  for (const text of ['', 'Амир', 'Семён\nСемен', 'Амир\n амир ', 'a'.repeat(121) + '\nb', Array(501).fill('a').join('\n')]) assert.throws(() => parseParticipants(text));
});
test('each participant is reachable and out-of-range tickets are discarded', () => {
  const names = ['Амир', 'Марат', 'Вагиф'];
  for (let n = 0; n < 3; n++) assert.equal(pickParticipant(names, {getRandomValues(buffer) { buffer[0] = n; }}), names[n]);
  let calls = 0;
  assert.equal(pickParticipant(names, { getRandomValues(buffer) { buffer[0] = calls++ ? 1 : 0xffffffff; }}), names[1]);
  assert.equal(calls, 2);
});
