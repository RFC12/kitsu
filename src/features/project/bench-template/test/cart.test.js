'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { subtotal, applyDiscount, totalWithTax } = require('../src/cart');

test('subtotal suma precio por cantidad', () => {
  assert.strictEqual(subtotal([{ price: 10, qty: 2 }, { price: 2.5, qty: 4 }]), 30);
});
test('applyDiscount aplica el porcentaje', () => {
  assert.strictEqual(applyDiscount(200, 15), 170);
  assert.strictEqual(applyDiscount(80, 50), 40);
});
test('applyDiscount sin descuento deja el total igual', () => {
  assert.strictEqual(applyDiscount(99.99, 0), 99.99);
});
test('totalWithTax suma el impuesto', () => {
  assert.strictEqual(totalWithTax(100, 0.19), 119);
});
