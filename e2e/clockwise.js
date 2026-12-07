// Clockwise branches: switched on for the open map, the branches on the centre follow the note's order clockwise from
// the top in the Center root layout and in the Radial layout, and the children of a branch on the left side grow to the
// left. Switching it changes nothing in the note. The setting and the note are put back.
const { connect, sleep, openEditor, shot, md, view } = require('./lib');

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
