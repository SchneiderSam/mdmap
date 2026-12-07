// Node widths: dragging a node's outer edge makes it narrower, its title wraps and the box grows taller; the note
// gets the width in its positions block. The undo button takes it back and redo brings it again. A double-click on the
// edge drops the width. The note is deleted at the end.
const { connect, sleep, openEditor, shot, md, view } = require('./lib');

const FILE = 'Widths-e2e.md';
const LONG = 'A rather long list item that makes a very wide node in the map';
const NOTE = ['# Talk', '', '## Point', `- ${LONG}`, '- short', ''].join('\n');

/** Screen box of the node whose title is `title`, and of its resize edge. */
const boxes = (page, title) => page.evaluate(title => {
  const node = Array.from(document.querySelectorAll('.react-flow__node')).find(n => n.querySelector('.mdmap-title')?.textContent === title);
  if (!node) return null;
  const r = node.getBoundingClientRect();
  const edge = node.querySelector('.mdmap-resize')?.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, edge: edge ? { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 } : null };
}, title);
const widthLine = text => (text.match(/^.*: (?:-?\d+,-?\d+ )?width (\d+)$/m) || [])[1];

(async () => {
  const { browser, page } = await connect();
  try {
    await page.evaluate(async ([file, note]) => {
      const existing = app.vault.getAbstractFileByPath(file);
      if (existing) await app.vault.modify(existing, note); else await app.vault.create(file, note);
    }, [FILE, NOTE]);
    await openEditor(page, FILE);
    await page.evaluate(`(${view})().contentEl.querySelector('[data-layout="center"]').click()`);
    await sleep(1200);
    const before = await boxes(page, LONG);
    console.log('before:', JSON.stringify(before));
    console.log('the long node has a resize edge:', !!before?.edge);

    // Drag the outer edge about 60 % of the way in.
    const from = before.edge;
    const toX = from.x - before.w * 0.6;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) { await page.mouse.move(from.x + (toX - from.x) * i / 15, from.y); await sleep(30); }
    await page.mouse.up();
    await sleep(1200);
    const after = await boxes(page, LONG);
    const text = await md(page, FILE);
    console.log('after:', JSON.stringify(after));
    console.log('narrower:', after.w < before.w * 0.6, '| taller for the wrapped title:', after.h > before.h);
    console.log('the note has the width:', JSON.stringify(widthLine(text)), '| it matches the box:', Math.abs(Number(widthLine(text)) - after.w / (await page.evaluate(`(${view})().editor.instance.getZoom()`))) < 3);
    console.log('the list item itself is unchanged:', text.includes(`- ${LONG}\n`));
    console.log(await shot(page, 'widths-01-narrow'));

    await page.evaluate(`(${view})().contentEl.querySelector('[data-tool="undo"]').click()`);
    await sleep(1000);
    console.log('undo drops the width:', widthLine(await md(page, FILE)) === undefined, '| as wide as before:', Math.abs((await boxes(page, LONG)).w - before.w) < 3);
    await page.evaluate(`(${view})().contentEl.querySelector('[data-tool="redo"]').click()`);
    await sleep(1000);
    console.log('redo brings it back:', widthLine(await md(page, FILE)) === widthLine(text));

    const edge = (await boxes(page, LONG)).edge;
    await page.mouse.click(edge.x, edge.y, { clickCount: 2 });
    await sleep(1000);
    const reset = await boxes(page, LONG);
    console.log('double-click on the edge drops the width:', widthLine(await md(page, FILE)) === undefined, '| as wide as before:', Math.abs(reset.w - before.w) < 3);
    console.log(await shot(page, 'widths-02-reset'));
  } finally {
    await page.evaluate(async file => {
      app.workspace.detachLeavesOfType('mdmap');
      const f = app.vault.getAbstractFileByPath(file);
      if (f) await app.vault.delete(f);
    }, FILE);
    browser.disconnect();
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
