import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { billPaiseError, parseBillAmount } from './bill';

const EMPTY = 'Enter a bill amount.';
const SMALL = 'Enter a bill amount greater than ₹1.';
const INVALID = 'Enter a valid bill amount.';

describe('Bill amount rule', () => {
  it('accepts anything above ₹1 with at most two decimals, however large', () => {
    const ok: Array<[unknown, number]> = [
      ['1.01', 101], ['1.1', 110], ['2', 200], [' 1200 ', 120000], ['1200.5', 120050], ['10.29', 1029],
      ['₹1,234.50', 123450], ['1,20,000', 12000000], ['120,000', 12000000], [1200.5, 120050],
      ['10000000', 1000000000], ['10000001', 1000000100], ['250000000000.75', 25000000000075],
      ['90071992547409.91', Number.MAX_SAFE_INTEGER],
    ];
    for (const [typed, paise] of ok) assert.deepEqual(parseBillAmount(typed), { paise, error: '' }, String(typed));
  });

  it('gives the right message for everything else', () => {
    const bad: Array<[unknown, string]> = [
      ['', EMPTY], ['   ', EMPTY], [null, EMPTY], [undefined, EMPTY],
      ['1', SMALL], ['1.00', SMALL], ['0.99', SMALL], ['.5', SMALL], ['0', SMALL], ['-1', SMALL], ['-500.25', SMALL],
      ['abc', INVALID], ['12abc', INVALID], ['1.001', INVALID], ['1.', INVALID], ['1.2.3', INVALID], ['1e5', INVALID], ['--5', INVALID], ['+5', INVALID],
      ['-', INVALID], ['.', INVALID], ['₹', INVALID], ['1 200', INVALID], ['1,2', INVALID], [',100', INVALID], ['0x10', INVALID], ['१२०', INVALID],
      ['NaN', INVALID], ['Infinity', INVALID], [NaN, INVALID], [Infinity, INVALID], [1e21, INVALID],
      ['90071992547409.92', INVALID], ['9'.repeat(400), INVALID],
    ];
    for (const [typed, error] of bad) assert.deepEqual(parseBillAmount(typed), { paise: 0, error }, String(typed));
  });

  it('checks totals that are already in paise', () => {
    assert.equal(billPaiseError(101), '');
    assert.equal(billPaiseError(Number.MAX_SAFE_INTEGER), '');
    for (const v of [100, 0, -5]) assert.equal(billPaiseError(v), SMALL);
    for (const v of [150.5, 2 ** 53, NaN, Infinity]) assert.equal(billPaiseError(v), INVALID);
  });
});
