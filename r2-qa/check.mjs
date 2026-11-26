import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const directory = path.resolve('.astro/r2-qa');
const origin = 'http://mk.local';
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};
const browser = await puppeteer.launch({
  executablePath: '/srv/ned/hermes/tools/chromium-1208/chrome-linux64/chrome',
  userDataDir: path.join(directory, 'chrome'),
  pipe: true,
  dumpio: true,
  headless: true,
  args: ['--no-sandbox', '--disable-breakpad', '--disable-crash-reporter', '--disable-crashpad-for-testing', '--disable-gpu', '--single-process', '--disable-dev-shm-usage', '--no-zygote', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
async function load(page, width, height) {
  await page.setViewport({ width, height });
  await page.setRequestInterception(true);
  page.on('request', async (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    const name = path.join(root, url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname);
    try {
      await request.respond({ status: 200, contentType: mime[path.extname(name)], body: await fs.readFile(name) });
    } catch {
      if (!request.isInterceptResolutionHandled()) await request.respond({ status: 404 });
    }
  });
  await page.goto(origin, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const img of document.images) img.loading = 'eager';
    await Promise.all([...document.images].map((img) => img.decode()));
  });
}
try {
  for (const [width, height] of [[320, 780], [390, 844], [760, 1024], [1024, 768], [1100, 768], [1300, 768], [1366, 768], [1920, 1080]]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await load(page, width, height);
    const stats = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const style = getComputedStyle(h1);
      const text = document.querySelector('.brand .logo-name b');
      const sizes = [...new Set([...document.querySelectorAll('body *')].filter((el) => el.checkVisibility() && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((el) => getComputedStyle(el).fontSize))].sort();
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        h1Lines: Math.round(h1.offsetHeight / parseFloat(style.lineHeight)),
        sizes,
        logo: { weight: getComputedStyle(text).fontWeight, tracking: getComputedStyle(text).letterSpacing },
        hero: document.querySelector('.hero-photo img').currentSrc.split('/').at(-1),
        images: document.images.length,
      };
    });
    console.log(width, JSON.stringify(stats));
    assert.equal(stats.overflow, 0);
    assert.equal(stats.h1Lines, 2);
    assert.equal(stats.sizes.length, 6);
    assert.equal(stats.logo.weight, '500');
    assert.equal(stats.logo.tracking, 'normal');
    assert.deepEqual(errors, []);
    if ([390, 1366, 1920].includes(width)) {
      await page.screenshot({ path: path.join(directory, width + '-hero.png') });
      for (const section of ['#solucoes', '#medidas', '#como-funciona', 'footer']) {
        await (await page.$(section)).screenshot({ path: path.join(directory, width + '-' + section.replace('#', '') + '.png') });
      }
    }
    if ([390, 1366].includes(width)) {
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]));
      console.log('axe', width, JSON.stringify(violations));
    }
    if (width === 390) {
      await page.click('summary.menu-btn');
      assert.equal(await page.$eval('.mobile-menu', (menu) => menu.open), true);
      assert.deepEqual(await page.$$eval('.mobile-nav a', (links) => links.map((link) => link.getAttribute('href'))), ['/servicos/', '/projetos/', '/acustica/', '/orcamento/']);
      await page.keyboard.press('Escape');
      assert.equal(await page.$eval('.mobile-menu', (menu) => menu.open), false);
      const value = (name) => page.$eval(`[name="${name}"]`, (input) => input.value);
      const change = (name, value) => page.$eval(`[name="${name}"]`, (input, value) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
      const state = () => page.evaluate(() => ({
        disabled: document.querySelector('.sketch-go').disabled,
        message: new URLSearchParams(document.querySelector('[data-sketch-destination]').search).get('text'),
      }));
      assert.deepEqual(await state(), { disabled: true, message: null });
      assert.deepEqual(await Promise.all([value('largura'), value('altura')]), ['', '']);
      assert.match(await page.$eval('[data-sketch-summary]', (el) => el.textContent), /Exemplo.*240 × 210 cm/);
      await change('largura', '10.000');
      await change('altura', '150,6');
      assert.deepEqual(await state(), { disabled: true, message: null });
      assert.match(await page.$eval('#error-largura', (el) => el.textContent), /1 a 10000 cm, sem separador de milhar/);
      await change('largura', '10000');
      assert.match((await state()).message, /Medidas: 10000 × 150,6 cm/);
      await change('largura', '0,5');
      await page.click('label:has(input[name="unidade"][value="m"])');
      assert.deepEqual(await Promise.all([value('largura'), value('altura')]), ['0,005', '1,506']);
      assert.deepEqual(await state(), { disabled: true, message: null });
      await change('largura', '2.104');
      await change('cidade', 'São Paulo');
      assert.match((await state()).message, /Medidas: 2,104 × 1,506 m\. Cidade da obra: São Paulo\./);
      await page.$eval('[data-sketch-destination]', (anchor) => anchor.addEventListener('click', (event) => {
        event.preventDefault();
        anchor.dataset.clicked = 'yes';
      }));
      await page.click('.sketch-go');
      assert.equal(await page.$eval('[data-sketch-destination]', (a) => a.dataset.clicked), 'yes');
      await page.click('input[name="sem-medidas"]');
      assert.match((await state()).message, /Gostaria de pedir uma visita técnica/);
      assert.doesNotMatch((await state()).message, /Medidas:|2,104/);
      await page.click('input[name="sem-medidas"]');
      assert.equal(await value('largura'), '2.104');
      assert.match((await state()).message, /Medidas: 2,104/);
      assert.equal(await page.$eval('.sketch-visit', (a) => new URL(a.href).searchParams.get('text')), 'Prefere que a MK meça? Peça uma visita técnica');
      console.log('Fluxo de orçamento e menu: OK');
    }
    await page.close();
  }
  const page = await browser.newPage();
  await page.setJavaScriptEnabled(false);
  await load(page, 390, 844);
  assert.equal(await page.$eval('[data-sketch]', (form) => form.hidden), true);
  assert.ok(await page.$eval('[data-quote-fallback]', (a) => a.checkVisibility() && a.href.startsWith('https://wa.me/')));
  console.log('Fallback sem JavaScript: OK');
} finally {
  await browser.close();
}
