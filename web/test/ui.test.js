import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMoney } from '../src/ui.js';

test('amounts mean the same whichever way people write them', () => {
  const euros = (text) => { const n = parseMoney(text); return n === null ? null : Number(n) / 1e7; };
  for (const text of ['1200', '1,200', '1.200', '1 200', '€1200', '1,200.00', '1.200,00']) assert.equal(euros(text), 1200, text);
  for (const text of ['12.5', '12,5', '12.50', '12,50 €']) assert.equal(euros(text), 12.5, text);
  assert.equal(euros('1.234.567,89'), 1234567.89);
  assert.equal(euros('0.50'), 0.5);
  for (const text of ['', '-5', 'ten', '1,2,3', '1.2345', '1,200,50', '12.345.6', '1e3', '.', '0,001']) assert.equal(euros(text), null, text);
});
