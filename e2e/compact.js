// Compact layout: switched on for the open map, a level no longer starts after the widest box of the level before; each
// node sits a gap after its own parent, so the gap from a short branch to its children shrinks. The note stays the same.
// The setting and the note are put back.
const { connect, sleep, openEditor, shot, md, view } = require('./lib');

const FILE = 'Compact-e2e.md';
const NOTE = ['# Talk', '', '## A rather long first branch title that makes a wide box', '- short', '', '## B', '- under B', '', '## C', '- under C', ''].join('\n');

/** Screen box of each node by title. */
const boxes = page => page.evaluate(`(() => {
  const editor = (${view})().editor;
  return editor.instance.getNodes().map(n => {
    const r = document.querySelector('.react-flow__node[data-id="' + CSS.escape(n.id) + '"]').getBoundingClientRect();
    return { title: n.data.title, x: r.x, right: r.right };
  });
})()`);
const gap = (list, parent, child) => {
  const p = list.find(n => n.title === parent);
  const c = list.find(n => n.title === child);
  return Math.round(c.x >= p.x ? c.x - p.right : p.x - c.right);
};

(async () => {
  const { browser, page } = await connect();
  const before = await page.evaluate(() => app.plugins.plugins.mdmap.settings.compact);
  let ok = true;
  try {
    await page.evaluate(async ([file, note]) => {
      const existing = app.vault.getAbstractFileByPath(file);
      if (existing) await app.vault.modify(existing, note); else await app.vault.create(file, note);
    }, [FILE, NOTE]);
    if (before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleCompact());
    await openEditor(page, FILE);
    await page.evaluate(`(${view})().contentEl.querySelector('[data-layout="right"]').click()`);
    await sleep(1200);
    const off = await boxes(page);
    console.log(await shot(page, 'compact-00-off'));
    await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleCompact());
    await sleep(1200);
    const on = await boxes(page);
    console.log(await shot(page, 'compact-01-on'));
    for (const [parent, child] of [['B', 'under B'], ['C', 'under C']]) {
      const [a, b] = [gap(off, parent, child), gap(on, parent, child)];
      console.log(`${parent} -> ${child}: columns ${a}px, compact ${b}px`);
      ok = ok && b < a;
    }
    const note = await md(page, FILE);
    ok = ok && !note.includes('mindmap-positions');
    console.log('note unchanged:', !note.includes('mindmap-positions'));
  } finally {
    const now = await page.evaluate(() => app.plugins.plugins.mdmap.settings.compact);
    if (now !== before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleCompact());
    await page.evaluate(async file => { const f = app.vault.getAbstractFileByPath(file); if (f) await app.vault.delete(f); }, FILE);
    browser.disconnect();
  }
  console.log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
})();
