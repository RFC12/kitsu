'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { slugify, capitalize } = require('../src/names');
test('slugify', () => { assert.strictEqual(slugify('Hola Señor Zorro!'), 'hola-senor-zorro'); });
test('capitalize', () => { assert.strictEqual(capitalize('kitsu'), 'Kitsu'); });
