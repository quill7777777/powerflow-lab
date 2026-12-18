const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 930 },
      deviceScaleFactor: 1.5,
    });
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    await page.goto(process.env.URL || 'http://127.0.0.1:8877/');
    const text = (sel) => page.textContent(sel);
    const click = (sel) => page.click(sel, { timeout: 2500 });
    const snap = (sel) => page.locator(sel).evaluate((c) => c.toDataURL());
    const wait = (ms) => page.waitForTimeout(ms);
    await wait(200);
    assert.match(await text('#loss'), /13.39/);
    assert.match(await text('#size'), /22 × 22/);
    assert.equal(await page.locator('tbody tr').count(), 14);
    const old = await snap('#network');
    await wait(180);
    assert.notEqual(old, await snap('#network'));
    const save = process.argv.includes('--screenshots');
    if (save) await page.screenshot({ path: 'assets/topology.png' });
    await click('#motion');
    const after = await snap('#network');
    await wait(200);
    assert.equal(after, await snap('#network'));
    await click('#motion');
    console.log('PASS 14 节点首屏，拓扑动画、暂停与恢复');
    const base = await snap('#chart');
    const b = await page.locator('#load').boundingBox();
    await page.mouse.move(b.x + (b.width * 50) / 110, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 9 + ((b.width - 18) * 80) / 110, b.y + b.height / 2, { steps: 15 });
    await page.mouse.up();
    assert.equal(await text('#percent'), '130%');
    assert.match(await text('#mw'), /336.7/);
    assert.match(await text('#size'), /26 × 26/);
    assert.notEqual(base, await snap('#chart'));
    await click('#events button:first-child');
    assert.match(await text('#events'), /Q2.*50/);
    assert.match(await text('#size'), /22 × 22/);
    await page.mouse.move(1, 1);
    await wait(200);
    if (save) await page.locator('.iteration').screenshot({ path: 'assets/iteration.png' });
    await click('#next');
    assert.match(await text('#size'), /25 × 25/);
    await click('#events button:last-child');
    await click('#next');
    assert.match(await text('#size'), /26 × 26/);
    await page.locator('#jac').hover();
    assert.match(await text('#cell'), /∂/);
    await click('#chart');
    assert.equal(await text('#step'), '5 / 12');
    await click('#replay');
    await wait(900);
    await click('#replay');
    assert.equal(await text('#step'), '6 / 12');
    await click('#limits');
    assert.match(await text('#size'), /22 × 22/);
    console.log(
      'PASS 真实滑杆 100% → 130%，曲线更新、事件与步进 22 → 25 → 26 阶，偏导探查、回放与关闭限值',
    );
    await click('#reset');
    await page.selectOption('#cut', '0');
    assert.equal(await text('#status'), '未收敛');
    assert.equal(await text('#loss'), '—');
    await page.selectOption('#cut', '13');
    assert.equal(await text('#status'), '孤岛');
    assert.ok(await page.isHidden('#chart'));
    await page.selectOption('#cut', '1');
    await click('[data-tab="line"]');
    assert.match(await text('tbody tr:nth-child(2)'), /断开/);
    assert.equal(await page.locator('tbody tr').count(), 20);
    await click('[data-case="9"]');
    assert.equal(await page.locator('tbody tr').count(), 9);
    assert.match(await text('#loss'), /4.64/);
    await click('#guide');
    assert.ok(await page.isVisible('dialog'));
    await click('#close');
    await click('#demo');
    await click('[data-tab="trace"]');
    assert.equal(await page.locator('tbody tr').count(), 13);
    console.log('PASS 未收敛、孤岛、成功断线、切换算例、手册、越限示例和数据表');
    for (let width of [320, 360, 390, 600, 768, 960, 961, 1024, 1151, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await wait(100);
      let layout = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll('.controls,.iteration,.topo,.title'),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
      );
      assert.deepEqual(layout, [], String(width) + ' ' + JSON.stringify(layout));
    }
    assert.deepEqual(errors, []);
    console.log('PASS 320 – 1600 CSS px 共 11 个宽度，无页面横向溢出、脚本异常或资源加载错误');
    console.log('Chromium', browser.version());
  } finally {
    await browser.close();
  }
})();
