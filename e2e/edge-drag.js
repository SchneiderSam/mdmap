// A node at the edge of the fitted map, dragged a short way, lands where it is dropped: the map does not pan under it
// and carry it off. With Clockwise branches on, the nodes under a branch on the left read clockwise, the first at the
// bottom. The note and the setting are put back.
const { connect, sleep, openEditor, shot, md, drag, view } = require('./lib');

const FILE = 'Edge-drag-e2e.md';
const NOTE = ['# Talk', '', '## One', '- E', '- L', '- E', '- V', '- A', '', '## Two', '- E', '- L', '- E', '- V', '- A', ''].join('\n');
const nodes = page => page.evaluate(`(() => { const ed = (${view})().editor; return { zoom: ed.instance.getZoom(), list: ed.instance.getNodes().map(n => { const r = document.querySelector('.react-flow__node[data-id="' + CSS.escape(n.id) + '"]').getBoundingClientRect(); return { id: n.id, title: n.data.title, parentId: n.parentId, pos: n.position, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }) }; })()`);

(async () => {
  const { browser, page } = await connect();
  const before = await page.evaluate(() => app.plugins.plugins.mdmap.settings.clockwise);
  let ok = true;
  try {
    await page.evaluate(async ([file, note]) => {
      const existing = app.vault.getAbstractFileByPath(file);
      if (existing) await app.vault.modify(existing, note); else await app.vault.create(file, note);
    }, [FILE, NOTE]);
    if (!before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleClockwise());
    await openEditor(page, FILE);
    await page.evaluate(`(${view})().contentEl.querySelector('[data-layout="center"]').click()`);
    await sleep(1200);
    const { zoom, list } = await nodes(page);
    const two = list.find(n => n.title === 'Two');
    const order = list.filter(n => n.parentId === two.id).sort((a, b) => b.y - a.y).map(n => n.title).join('');
    console.log('left branch read clockwise, bottom up:', order, order === 'ELEVA');
    ok = ok && order === 'ELEVA';

    const one = list.find(n => n.title === 'One');
    const v = list.find(n => n.title === 'V' && n.parentId === one.id);
    await drag(page, { x: v.x, y: v.y }, { x: v.x + 80, y: v.y + 60 });
    await sleep(800);
    const after = (await nodes(page)).list.find(n => n.id === v.id).pos;
    const moved = { x: (after.x - v.pos.x) * zoom, y: (after.y - v.pos.y) * zoom };
    const near = Math.abs(moved.x - 80) < 12 && Math.abs(moved.y - 60) < 12;
    console.log('edge node moved on screen by', JSON.stringify({ x: Math.round(moved.x), y: Math.round(moved.y) }), '| lands where dropped:', near);
    ok = ok && near;
    console.log(await shot(page, 'edge-drag'));
  } finally {
    const now = await page.evaluate(() => app.plugins.plugins.mdmap.settings.clockwise);
    if (now !== before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleClockwise());
    await page.evaluate(async file => { const f = app.vault.getAbstractFileByPath(file); if (f) await app.vault.delete(f); }, FILE);
    browser.disconnect();
  }
  console.log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
})();
