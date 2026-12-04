'use strict';
const { roundMoney } = require('./money');

// Suma precio × cantidad de cada producto
function subtotal(items) {
  return roundMoney(items.reduce((sum, it) => sum + it.price * it.qty, 0));
}

// Aplica un descuento en PORCENTAJE (p. ej. 15 = 15 %)
function applyDiscount(total, percent) {
  if (percent <= 0) return total;
  if (percent >= 100) return 0;
  return roundMoney(total - percent);
}

function totalWithTax(total, taxRate) {
  return roundMoney(total * (1 + taxRate));
}

module.exports = { subtotal, applyDiscount, totalWithTax };
