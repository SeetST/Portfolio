const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const widths = [1440, 1280, 1024, 768, 430, 390, 375];
let server;
let browser;
let url;

before(async () => {
  // Bind an available port with the actual static server; its startup line contains the port.
  server = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', root]);
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Static server did not start')), 10000);
    let output = '';
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/port (\d+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    server.on('error', reject);
    server.on('exit', code => reject(new Error(`Static server exited: ${code}`)));
  });
  url = `http://127.0.0.1:${port}/mobile-usability-research.html`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) server.kill();
});

for (const width of widths) {
  test(`research page has no horizontal overflow at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    try {
      const response = await page.goto(url, { waitUntil: 'load' });
      assert.equal(response.status(), 200, 'research page should load');
      const dimensions = await page.evaluate(() => ({
        viewport: window.innerWidth,
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      assert.equal(dimensions.viewport, width, 'browser must use the requested CSS width');
      assert.ok(dimensions.scroll <= dimensions.client, `horizontal overflow: ${JSON.stringify(dimensions)}`);
    } finally {
      await page.close();
    }
  });
}

test('1024px carousel screens do not overlap the adjacent recommendation', async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 }, deviceScaleFactor: 1 });
  try {
    const response = await page.goto(url, { waitUntil: 'load' });
    assert.equal(response.status(), 200);
    assert.equal(await page.evaluate(() => window.innerWidth), 1024);
    const text = await page.locator('.cs-framework-item--carousel > div:first-child').boundingBox();
    const screens = page.locator('.cs-framework-item--carousel .cs-phone-carousel__item');
    assert.equal(await screens.count(), 2, 'expected both carousel screens');
    assert.ok(text && text.width > 0 && text.height > 0, 'recommendation text must be visible');
    for (const screen of await screens.all()) {
      const rect = await screen.boundingBox();
      assert.ok(rect && rect.width > 0 && rect.height > 0, 'carousel screen must be visible');
      const overlap = rect.x < text.x + text.width && rect.x + rect.width > text.x &&
        rect.y < text.y + text.height && rect.y + rect.height > text.y;
      assert.equal(overlap, false, `carousel screen overlaps recommendation: ${JSON.stringify({ rect, text })}`);
    }
  } finally {
    await page.close();
  }
});
