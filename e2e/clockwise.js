// Clockwise branches: switched on for the open map, the branches on the centre follow the note's order clockwise from
// the top in the Center root layout and in the Radial layout, and the children of a branch on the left side grow to the
// left. Switching it changes nothing in the note. A branch dragged across the centre hangs from its new side. The setting and the note are put back.
const { connect, sleep, openEditor, shot, md, rect, drag, view } = require('./lib');

const FILE = 'Clockwise-e2e.md';
const NOTE = ['# Talk', '', '## One', '- a', '- b', '', '## Two', '- a', '- b', '', '## Three', '- a', '- b', '', '## Four', '- a', '- b', '', '## Five', '- a', '- b', '', '## Six', '- a', '- b', ''].join('\n');
const BRANCHES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];

/** Screen centre of each node by its React Flow id, with its title and parent. */
const centres = page => page.evaluate(`(() => {
  const editor = (${view})().editor;
  return editor.instance.getNodes().map(n => {
    const r = document.querySelector('.react-flow__node[data-id="' + CSS.escape(n.id) + '"]').getBoundingClientRect();
    return { id: n.id, parentId: n.parentId, title: n.data.title, x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
})()`);

/** Angle of each branch around the centre, clockwise from the top, in hours on a clock face. */
function hours(nodes) {
  const centre = nodes.find(n => !n.parentId);
  return BRANCHES.map(title => {
    const n = nodes.find(m => m.title === title && m.parentId === centre.id);
    const angle = Math.atan2(n.x - centre.x, centre.y - n.y);
    return Math.round(((angle < 0 ? angle + 2 * Math.PI : angle) / (2 * Math.PI)) * 120) / 10;
  });
}
const ascending = list => list.every((value, index) => index === 0 || value > list[index - 1]);

/** Whether every child of a branch left of the centre lies left of its branch. */
function leftChildrenGrowLeft(nodes) {
  const centre = nodes.find(n => !n.parentId);
  const left = nodes.filter(n => n.parentId === centre.id && n.x < centre.x);
  return left.length > 0 && left.every(branch => nodes.filter(n => n.parentId === branch.id).every(child => child.x < branch.x));
}

async function organize(page, layout) {
  await page.evaluate(`(${view})().contentEl.querySelector('[data-layout="${layout}"]').click()`);
  await sleep(1200);
}

(async () => {
  const { browser, page } = await connect();
  const before = await page.evaluate(() => app.plugins.plugins.mdmap.settings.clockwise);
  try {
    await page.evaluate(async ([file, note]) => {
      const existing = app.vault.getAbstractFileByPath(file);
      if (existing) await app.vault.modify(existing, note); else await app.vault.create(file, note);
    }, [FILE, NOTE]);
    if (before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleClockwise());
    await openEditor(page, FILE);
    await organize(page, 'center');
    console.log('off, center:', JSON.stringify(hours(await centres(page))));
    console.log(await shot(page, 'clockwise-00-off'));

    await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleClockwise());
    await sleep(1200);
    const center = await centres(page);
    console.log('on, center, hours:', JSON.stringify(hours(center)), '| clockwise in note order:', ascending(hours(center)));
    console.log('on, center: children of the left branches grow to the left:', leftChildrenGrowLeft(center));
    console.log(await shot(page, 'clockwise-01-center'));

    await organize(page, 'radial');
    const radial = await centres(page);
    console.log('on, radial, hours:', JSON.stringify(hours(radial)), '| clockwise in note order:', ascending(hours(radial)));
    console.log('on, radial: first branch in the first quarter from the top:', hours(radial)[0] < 3);
    console.log(await shot(page, 'clockwise-02-radial'));

    console.log('the note is unchanged:', (await md(page, FILE)) === NOTE);

    // A branch on the right dragged far to the left of the centre hangs from the left side, children included.
    await organize(page, 'center');
    const start = await rect(page, 'One');
    const laid = await centres(page);
    const centre = laid.find(n => !n.parentId);
    // Empty canvas above every node, left of the centre: a drop on a node would move One under it instead.
    await drag(page, start, { x: centre.x - 260, y: Math.min(...laid.map(n => n.y)) - 90 });
    await sleep(800);
    const dragged = await page.evaluate(`(${view})().editor.instance.getNodes().filter(n => n.data.title === 'One' || n.data.side).map(n => ({ title: n.data.title, side: n.data.side, parentId: n.parentId, id: n.id }))`);
    const one = dragged.find(n => n.title === 'One');
    const after = await centres(page);
    const oneAt = after.find(n => n.id === one.id);
    console.log('dragged to the left: One still hangs from the centre:', one.parentId === centre.id);
    console.log('dragged to the left: One hangs from the left side:', one.side === 'left');
    console.log('dragged to the left: its children grow to the left:', after.filter(n => n.parentId === one.id).every(child => child.x < oneAt.x));
    await page.evaluate(`(${view})().editor.fit()`);
    await sleep(800);
    console.log(await shot(page, 'clockwise-03-dragged'));
  } finally {
    const now = await page.evaluate(() => app.plugins.plugins.mdmap.settings.clockwise);
    if (now !== before) await page.evaluate(() => app.plugins.plugins.mdmap.settingsActions.toggleClockwise());
    await page.evaluate(async file => {
      app.workspace.detachLeavesOfType('mdmap');
      const f = app.vault.getAbstractFileByPath(file);
      if (f) await app.vault.delete(f);
    }, FILE);
    console.log('setting put back:', (await page.evaluate(() => app.plugins.plugins.mdmap.settings.clockwise)) === before);
    browser.disconnect();
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
