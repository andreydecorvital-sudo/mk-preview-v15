import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { parse } from 'parse5';

const walk = (node) => [node, ...((node.childNodes ?? []).flatMap(walk))];
const read = (file) => readFileSync('dist/' + file, 'utf8');
const nodes = (file) => walk(parse(read(file)));
const attr = (node, name) => node.attrs?.find((entry) => entry.name === name)?.value;
const has = (node, name) => attr(node, name) !== undefined;
const find = (collection, name) => collection.find((node) => has(node, name));
const byClass = (node, name) => attr(node, 'class')?.split(' ').includes(name);
const home = nodes('index.html');
const inputNodes = home.filter((node) => ['input', 'select'].includes(node.tagName));
const routePaths = ['/servicos/', '/projetos/', '/acustica/', '/orcamento/'];

for (const c of ['desktop-nav', 'mobile-nav', 'footer-links']) {
  const nav = home.find((node) => byClass(node, c));
  assert.deepEqual(walk(nav).filter((node) => node.tagName === 'a').map((node) => attr(node, 'href')), routePaths);
}
for (const [name, placeholder] of [['largura', '240'], ['altura', '210']]) {
  const input = inputNodes.find((node) => attr(node, 'name') === name);
  assert.equal(attr(input, 'placeholder'), placeholder);
  assert.equal(has(input, 'value'), false);
  for (const desc of attr(input, 'aria-describedby').split(' ')) {
    assert.ok(home.some((node) => attr(node, 'id') === desc));
  }
}
const fallback = find(home, 'data-quote-fallback');
assert.ok(attr(fallback, 'href').startsWith('https://wa.me/'));
assert.ok(has(find(home, 'data-sketch'), 'hidden'));
assert.ok(has(home.find((node) => byClass(node, 'sketch-go')), 'disabled'));
const hero = walk(home.find((node) => byClass(node, 'hero-photo'))).filter((node) => node.tagName === 'img');
assert.equal(hero.length, 1);
assert.ok(attr(hero[0], 'src').includes('hero-06-wide'));
assert.equal(attr(hero[0], 'fetchpriority'), 'high');
assert.equal(home.filter((node) => byClass(node, 'solution-card--featured')).length, 3);
assert.equal(home.filter((node) => byClass(node, 'solution-drawing')).length, 2);
assert.ok(home.every((node) => !['video', 'linearGradient'].includes(node.tagName)));
for (const node of home) {
  const src = attr(node, 'src');
  if (src?.startsWith('/')) assert.ok(statSync('dist' + src).isFile());
  for (const candidate of attr(node, 'srcset')?.split(', ') ?? []) {
    assert.ok(statSync('dist' + candidate.split(' ')[0]).isFile());
  }
  if (node.tagName !== 'a') continue;
  const href = attr(node, 'href');
  if (!href?.startsWith('/') && !href?.startsWith('#')) continue;
  const [route, anchor] = href.split('#');
  const document = route ? nodes(route.slice(1) + 'index.html') : home;
  if (anchor) assert.ok(document.some((child) => attr(child, 'id') === anchor), href);
}
assert.deepEqual(readdirSync('dist').filter((name) => /^(revisao|curadoria|proposta)/.test(name)), []);
console.log('HTML publicado, navegação, ativos responsivos, fallback e rotas privadas: OK');

function element(init = {}) {
  const attrs = new Map();
  return {
    textContent: '', dataset: {}, ...init,
    setAttribute: (key, value) => attrs.set(key, String(value)),
    getAttribute: (key) => attrs.get(key) ?? null,
    removeAttribute: (key) => attrs.delete(key),
    hasAttribute: (key) => attrs.has(key),
  };
}
const fields = Object.fromEntries(['produto', 'largura', 'altura', 'cidade', 'sem-medidas'].map((name) => {
  const info = inputNodes.find((node) => attr(node, 'name') === name);
  return [name, element({ name, placeholder: attr(info, 'placeholder'), value: name === 'produto' ? 'Porta' : attr(info, 'value') ?? '' })];
}));
const makeRadio = (name, radioInfo) => {
  const label = element();
  return element({ name, value: attr(radioInfo, 'value'), checked: has(radioInfo, 'checked'), closest: () => label });
};
const radios = (name) => inputNodes.filter((node) => attr(node, 'name') === name).map((node) => makeRadio(name, node));
const units = radios('unidade');
const openings = radios('abertura');
const finishes = radios('acabamento');
const suffixes = [element(), element()];
const errors = { 'error-largura': element(), 'error-altura': element() };
const button = element({ disabled: true });
const destination = element({ clicks: 0, click() { this.clicks++; } });
const svg = element();
const summary = element();
const product = element();
const listeners = new Map();
const fallbackLink = element();
const section = {
  querySelector: (selector) => ({
    '[data-sketch-svg]': svg, '[data-sketch-product]': product, '[data-sketch-summary]': summary, '[data-quote-fallback]': fallbackLink,
  })[selector],
};
const form = {
  hidden: true,
  elements: { namedItem: (name) => fields[name] },
  closest: () => section,
  querySelectorAll: (selector) => ({
    'input[name="unidade"]': units, 'input[name="abertura"]': openings, '[data-quote-unit]': suffixes,
  })[selector],
  querySelector: (selector) => ({
    'button[type="submit"]': button, '[data-sketch-destination]': destination,
    'input[name="acabamento"]:checked': finishes.find((radio) => radio.checked),
  })[selector],
  addEventListener: (event, callback) => listeners.set(event, callback),
};
globalThis.document = { querySelector: () => form, getElementById: (name) => errors[name] };
const entry = readdirSync('dist/_astro').find((name) => name.startsWith('MeasureSketch.astro_'));
await import('../../dist/_astro/' + entry);
const text = () => destination.hasAttribute('href') ? new URL(destination.getAttribute('href')).searchParams.get('text') : null;
const update = (name, value) => {
  fields[name].value = value;
  listeners.get('input')({ target: fields[name] });
};
const changeUnit = (unit) => {
  for (const radio of units) radio.checked = radio.value === unit;
  listeners.get('change')();
};
assert.equal(form.hidden, false);
assert.equal(fallbackLink.hidden, true);
assert.equal(button.disabled, true);
assert.equal(text(), null);
assert.equal(summary.textContent, 'Exemplo · 240 × 210 cm');
update('largura', '10.000');
update('altura', '150,6');
assert.equal(button.disabled, true);
assert.match(errors['error-largura'].textContent, /1 a 10000 cm, sem separador de milhar/);
changeUnit('m');
assert.equal(fields.largura.value, '');
assert.equal(fields.altura.value, '1,506');
assert.equal(fields.largura.placeholder, '2,40');
assert.equal(button.disabled, true);
assert.match(errors['error-largura'].textContent, /0,01 a 100 m/);
assert.ok(suffixes.every((suffix) => suffix.textContent === 'm'));
changeUnit('cm');
update('largura', '10000');
assert.match(text(), /Medidas: 10000 × 150,6 cm\./);
update('largura', '0,5');
changeUnit('m');
assert.equal(fields.largura.value, '0,005');
assert.equal(fields.altura.value, '1,506');
assert.equal(text(), null);
assert.equal(button.disabled, true);
listeners.get('submit')({ preventDefault() {} });
assert.equal(destination.clicks, 0);
update('largura', '2.104');
update('cidade', 'São Paulo');
assert.match(text(), /Medidas: 2,104 × 1,506 m\. Cidade da obra: São Paulo\./);
listeners.get('submit')({ preventDefault() {} });
assert.equal(destination.clicks, 1);
fields['sem-medidas'].checked = true;
listeners.get('change')();
assert.equal(button.disabled, false);
assert.match(text(), /Gostaria de pedir uma visita técnica/);
assert.doesNotMatch(text(), /Medidas:|2,104/);
fields['sem-medidas'].checked = false;
listeners.get('change')();
assert.match(text(), /Medidas: 2,104 × 1,506 m/);
console.log('Módulo compilado do orçamento, duas unidades, CTA, cidade e visita técnica: OK');
