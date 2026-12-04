'use strict';
function slugify(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function capitalize(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
module.exports = { slugify, capitalize };
