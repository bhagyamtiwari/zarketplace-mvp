// A Shopping title is the strongest ranking signal Google has for an item, so
// this strips only what is unarguably not part of the product's name. These
// tests are mostly about the words that must survive.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingTitle } from '../api/merchant-feed.ts';

test('strips a seller advertising themselves', () => {
  assert.equal(
    shoppingTitle('Kardo @thisiskardo kardo.co Blue Denim Dual Zip Jacket'),
    'Kardo Blue Denim Dual Zip Jacket',
  );
});

test('leaves every real product word alone', () => {
  const keep = [
    'Manchester United 1990s Umbro Home Jersey',
    'Red T-Shirt USA America Flag Denim & Supply Ralph Lauren',
    'ASKET The Black Denim Jeans MADE IN ITALY',
    'Air Jordan 1 Mid SE “Orange Wear Away”',
    'Yeezy Boost 380 ‘Onyx Non Reflective’',
    'RM Williams T-Shirt',
    'FA (F*cking Awesome) F*cking Awesome Fecke',
    'Birkenstock Arizona BS Tabacco Brown',
  ];
  for (const t of keep) assert.equal(shoppingTitle(t), t, `must not alter: ${t}`);
});

test('an email address is not mistaken for a domain', () => {
  // "zarketplace.com" here is part of an address, and the handle rule takes
  // the local part, so the whole thing must not survive as a stray fragment.
  assert.equal(shoppingTitle('Jacket contact@zarketplace.com'), 'Jacket');
});

test('collapses the gap the removal leaves', () => {
  assert.equal(shoppingTitle('Nike  @nike   Air Max'), 'Nike Air Max');
  assert.equal(shoppingTitle('@brand Tee'), 'Tee');
});
