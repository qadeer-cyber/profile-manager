import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etaText, parseNotes, speedText } from '../web/src/lib/update-format.js';

test('speed and time left read naturally', () => {
  assert.equal(speedText(2.5 * 1048576), '2.5 MB/s');
  assert.equal(speedText(300 * 1024), '300 KB/s');
  assert.equal(speedText(0), '');
  assert.equal(etaText(42), '42 sec baqi');
  assert.equal(etaText(600), '10 min baqi');
  assert.equal(etaText(3900), '1 ghanta 5 min baqi');
  assert.equal(etaText(null), '');
});

test('release notes show the Roman Urdu summary when there is one', () => {
  const notes = 'AZWAH 2.0.0-beta.8\n\nKya naya hai:\n- Update khud download hota hai\n- Ruka download wahin se chalta hai\n\n- English detail\nVerify: ...';
  assert.deepEqual(parseNotes(notes).summary, ['Update khud download hota hai', 'Ruka download wahin se chalta hai']);
  assert.equal(parseNotes(notes).urdu, true);
  assert.deepEqual(parseNotes('Intro\n- one\n- two').summary, ['one', 'two']);
  assert.deepEqual(parseNotes('').summary, []);
});
