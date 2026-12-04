'use strict';
function roundMoney(n) { return Math.round(n * 100) / 100; }
function formatMoney(n, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
}
module.exports = { roundMoney, formatMoney };
