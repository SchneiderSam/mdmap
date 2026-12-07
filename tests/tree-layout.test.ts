import { expect } from 'chai';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PlainNode, XY, mapRoot, parseMarkdown } from '../src/md-tree';
import { GAP_Y, Layout, MdFlowNode, branchColor, layoutTree, nodeColor } from '../src/tree-layout';
import { countDescendants } from '../src/tree-ops';

const CANAL = [
    '# Canal',
    '',
    '## Pesquisa',
    '',
    '### Referências',
    '### Artigos',
    '',
    '## Roteiro',
    '',
    '### Introdução',
    '### Desenvolvimento',
    '',
].join('\n');

const LAYOUTS: Layout[] = ['center', 'right', 'radial'];

function find(node: PlainNode, title: string): PlainNode | undefined {
    if (node.title === title) return node;
    for (const child of node.children) {
        const hit = find(child, title);
        if (hit) return hit;
    }
    return undefined;
}

/** Canvas position of every node: the parent's canvas position plus the node's offset. */
function absolute(nodes: MdFlowNode[]): Map<string, XY> {
    const result = new Map<string, XY>();
    for (const node of nodes) {
        const parent = node.parentId ? result.get(node.parentId) : undefined;
        result.set(node.id, parent ? { x: parent.x + node.position.x, y: parent.y + node.position.y } : { ...node.position });
    }
    return result;
}

function parentOf(root: PlainNode, id: string, parent?: PlainNode): PlainNode | undefined {
    if (root.id === id) return parent;
    for (const child of root.children) {
        const hit = parentOf(child, id, root);
        if (hit) return hit;
    }
    return undefined;
}

describe('tree-layout', () => {
    const root = mapRoot(parseMarkdown(CANAL), 'Canal');
    const pesquisa = find(root, 'Pesquisa')!;
    const artigos = find(root, 'Artigos')!;
    const referencias = find(root, 'Referências')!;
    const roteiro = find(root, 'Roteiro')!;
    const introducao = find(root, 'Introdução')!;

    for (const layout of LAYOUTS) {
        it(`${layout}: the root comes first, every parent precedes its children and every child points at its parent`, () => {
            const { nodes } = layoutTree(root, layout);
            expect(nodes[0].id).to.equal(root.id);
            expect(nodes[0].parentId).to.equal(undefined);
            const seen = new Set<string>();
            for (const node of nodes) {
                if (node.id !== root.id) {
                    expect(node.parentId).to.equal(parentOf(root, node.id)!.id);
                    expect(seen.has(node.parentId!), `${node.data.title} listed before its parent`).to.equal(true);
                }
                seen.add(node.id);
            }
            expect(nodes.length).to.equal(7);
        });
    }

    it('no override reproduces the plain layout', () => {
        expect(layoutTree(root, 'center', {})).to.deep.equal(layoutTree(root, 'center'));
    });

    it('an override on a parent shifts the whole subtree by the same delta and leaves the rest alone', () => {
        const before = absolute(layoutTree(root, 'center').nodes);
        const moved = layoutTree(root, 'center', { [pesquisa.id]: { x: 500, y: 300 } });
        const after = absolute(moved.nodes);
        expect(moved.nodes.find(n => n.id === pesquisa.id)!.position).to.deep.equal({ x: 500, y: 300 });

        const delta = { x: after.get(pesquisa.id)!.x - before.get(pesquisa.id)!.x, y: after.get(pesquisa.id)!.y - before.get(pesquisa.id)!.y };
        expect(delta).to.not.deep.equal({ x: 0, y: 0 });
        for (const child of [referencias, artigos]) {
            expect(after.get(child.id)!.x - before.get(child.id)!.x).to.equal(delta.x);
            expect(after.get(child.id)!.y - before.get(child.id)!.y).to.equal(delta.y);
        }
        for (const other of [root, roteiro, introducao]) {
            expect(after.get(other.id)).to.deep.equal(before.get(other.id));
        }
    });

    it("a child override is applied relative to the parent's final position", () => {
        const { nodes } = layoutTree(root, 'center', { [pesquisa.id]: { x: 500, y: 300 }, [artigos.id]: { x: 40, y: 80 } });
        const canvas = absolute(nodes);
        expect(nodes.find(n => n.id === artigos.id)!.position).to.deep.equal({ x: 40, y: 80 });
        expect(canvas.get(artigos.id)).to.deep.equal({ x: canvas.get(pesquisa.id)!.x + 40, y: canvas.get(pesquisa.id)!.y + 80 });
    });

    it('a saved position under another box moves its node just clear of it, keeping its x', () => {
        const under = layoutTree(root, 'center').nodes.find(n => n.id === referencias.id)!.position;
        const { nodes } = layoutTree(root, 'center', { [artigos.id]: under });
        expect(overlapping(boxes(nodes))).to.deep.equal([]);
        const moved = nodes.find(n => n.id === artigos.id)!.position;
        expect(moved.x).to.equal(under.x);
        expect(Math.abs(moved.y - under.y)).to.equal(nodes.find(n => n.id === referencias.id)!.height! + GAP_Y);
    });

    it('an override on the root is ignored', () => {
        expect(layoutTree(root, 'center', { [root.id]: { x: 999, y: 999 } })).to.deep.equal(layoutTree(root, 'center'));
    });
});

interface Box { id: string; title: string; x: number; y: number; width: number; height: number; side?: string }

/** Canvas boxes of every node, from the parent chain. */
function boxes(nodes: MdFlowNode[]): Box[] {
    const canvas = absolute(nodes);
    return nodes.map(node => ({ id: node.id, title: node.data.title, ...canvas.get(node.id)!, width: node.width!, height: node.height!, side: node.data.side }));
}

function overlapping(all: Box[]): string[] {
    const hits: string[] = [];
    for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
            const a = all[i];
            const b = all[j];
            if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
                hits.push(`${a.title} / ${b.title}`);
            }
        }
    }
    return hits;
}

function subtreeIds(node: PlainNode, into: string[] = []): string[] {
    into.push(node.id);
    node.children.forEach(child => subtreeIds(child, into));
    return into;
}

/** Vertical extent of the given boxes. */
function extent(of: Box[]): number {
    return of.length === 0 ? 0 : Math.max(...of.map(b => b.y + b.height)) - Math.min(...of.map(b => b.y));
}

describe('tree-layout while a paragraph is edited', () => {
    // Sections of eight lines: a paragraph shows six, and its whole text while it is edited.
    const sections = Array.from({ length: 20 }, (_, i) => [`## Seção ${i + 1}`, ...Array.from({ length: 8 }, (_, j) => `linha ${j + 1} da seção ${i + 1}`), ''].join('\n'));
    const longa = mapRoot(parseMarkdown(['# Longa', '', ...sections].join('\n')), 'Longa');

    for (const layout of ['center', 'right'] as Layout[]) {
        it(`${layout}: editing any paragraph leaves every top-level branch on its side`, () => {
            const side = (root: PlainNode) => {
                const nodes = layoutTree(root, layout).nodes;
                return root.children.map(child => nodes.find(node => node.id === child.id)!.data.side);
            };
            const resting = side(longa);
            const edited = longa.children.map(section => {
                const paragraph = section.children[0];
                const root = { ...longa, children: longa.children.map(s => (s === section ? { ...s, children: [{ ...paragraph, editing: true }] } : s)) };
                return JSON.stringify(side(root)) === JSON.stringify(resting) ? null : section.title;
            });
            expect(edited.filter(Boolean)).to.deep.equal([]);
        });
    }
});

describe('tree-layout on real notes', () => {
    const story = mapRoot(parseMarkdown(readFileSync(join(__dirname, '../e2e/fixtures/story.md'), 'utf8'), undefined, { listItems: true }), 'story');
    const canal = mapRoot(parseMarkdown(CANAL), 'Canal');
    const notes: Array<[string, PlainNode]> = [['story fixture', story], ['Canal', canal]];

    for (const [name, root] of notes) {
        for (const layout of LAYOUTS) {
            it(`${name}, ${layout}: no two node boxes overlap`, () => {
                expect(overlapping(boxes(layoutTree(root, layout).nodes))).to.deep.equal([]);
            });

            it(`${name}, ${layout}: a collapsed branch lays out without its nodes, and no boxes overlap`, () => {
                const branch = root.children.find(child => child.children.length > 0)!;
                const nodes = layoutTree(root, layout, {}, new Set([branch.id])).nodes;
                expect(nodes.length).to.equal(layoutTree(root, layout).nodes.length - countDescendants(branch));
                expect(nodes.some(node => node.id === branch.id)).to.equal(true);
                expect(nodes.filter(node => node.parentId === branch.id)).to.deep.equal([]);
                expect(overlapping(boxes(nodes))).to.deep.equal([]);
            });

            it(`${name}, ${layout}: collapsing a branch leaves every top-level branch on its side`, () => {
                const side = (nodes: MdFlowNode[]) => root.children.map(child => nodes.find(node => node.id === child.id)!.data.side);
                for (const branch of root.children.filter(child => child.children.length > 0)) {
                    expect(side(layoutTree(root, layout, {}, new Set([branch.id])).nodes)).to.deep.equal(side(layoutTree(root, layout).nodes));
                }
            });
        }

        for (const layout of ['center', 'right'] as Layout[]) {
            it(`${name}, ${layout}: sibling leaves are exactly GAP_Y apart, whatever their height`, () => {
                const byId = new Map(boxes(layoutTree(root, layout).nodes).map(b => [b.id, b]));
                const gaps: number[] = [];
                const visit = (node: PlainNode) => {
                    node.children.forEach((child, index) => {
                        const next = node.children[index + 1];
                        if (next && child.children.length === 0 && next.children.length === 0) {
                            const a = byId.get(child.id)!;
                            gaps.push(Math.round((byId.get(next.id)!.y - (a.y + a.height)) * 1000) / 1000);
                        }
                        visit(child);
                    });
                };
                root.children.forEach(visit);
                expect(gaps.length).to.be.greaterThan(0);
                expect(Array.from(new Set(gaps))).to.deep.equal([GAP_Y]);
            });
        }

        it(`${name}, center: the two sides differ in height by no more than the tallest top-level branch`, () => {
            const all = boxes(layoutTree(root, 'center').nodes);
            const byId = new Map(all.map(b => [b.id, b]));
            const sideOf = (side: string) => all.filter(b => b.side === side);
            const tallest = Math.max(...root.children.map(branch => extent(subtreeIds(branch).map(id => byId.get(id)!))));
            expect(Math.abs(extent(sideOf('left')) - extent(sideOf('right')))).to.be.at.most(tallest + GAP_Y);
        });
    }

    it('center splits the story fixture branches by height, not by order', () => {
        const all = boxes(layoutTree(story, 'center').nodes);
        const sides = story.children.map(branch => all.find(b => b.id === branch.id)!.side);
        // Alternating by order would give right, left, right, left, ...
        const alternating = story.children.map((_, index) => (index % 2 === 0 ? 'right' : 'left'));
        expect(sides).to.not.deep.equal(alternating);
    });

    for (const layout of LAYOUTS) {
        it(`${layout}: every edge leaves its parent on the side facing the child and enters on the opposite side`, () => {
            const { nodes, edges } = layoutTree(story, layout);
            const byId = new Map(boxes(nodes).map(b => [b.id, b]));
            const opposite: Record<string, string> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
            for (const edge of edges) {
                const facing = String(edge.sourceHandle).replace('out-', '');
                expect(edge.targetHandle).to.equal(`in-${opposite[facing]}`);
                const s = byId.get(edge.source)!;
                const t = byId.get(edge.target)!;
                const dx = t.x + t.width / 2 - (s.x + s.width / 2);
                const dy = t.y + t.height / 2 - (s.y + s.height / 2);
                const toward = { left: dx < 0, right: dx > 0, top: dy < 0, bottom: dy > 0 }[facing];
                expect(toward, `${s.title} -> ${t.title} leaves on ${facing}`).to.equal(true);
            }
        });
    }
});

describe('branch colours', () => {
    it('the first six top-level branches take the palette; later ones the palette lighter each round', () => {
        expect(branchColor(0)).to.equal('var(--mdmap-color-1)');
        expect(branchColor(5)).to.equal('var(--mdmap-color-6)');
        expect(branchColor(6)).to.equal('color-mix(in srgb, var(--mdmap-color-1) 75%, white)');
        expect(branchColor(13)).to.equal('color-mix(in srgb, var(--mdmap-color-2) 50%, white)');
        expect(branchColor(24)).to.equal('var(--mdmap-color-1)');
    });

    it("the nodes under a branch take its palette colour's shades, one level each and the last for every level below", () => {
        expect(nodeColor(0, 1)).to.equal(branchColor(0));
        expect(nodeColor(6, 1)).to.equal(branchColor(6));
        expect(nodeColor(0, 2)).to.equal('var(--mdmap-pick-7, color-mix(in srgb, var(--mdmap-color-1) 75%, white))');
        expect(nodeColor(1, 3)).to.equal('var(--mdmap-pick-14, color-mix(in srgb, var(--mdmap-color-2) 50%, white))');
        expect(nodeColor(0, 4)).to.equal('var(--mdmap-pick-19, color-mix(in srgb, var(--mdmap-color-1) 25%, white))');
        expect(nodeColor(0, 6)).to.equal(nodeColor(0, 4));
        expect(nodeColor(6, 2)).to.equal(nodeColor(0, 2));
    });

    it('every layout colours each node by its top-level branch and its depth', () => {
        const root = mapRoot(parseMarkdown(['# Root', ...Array.from({ length: 8 }, (_, i) => `## B${i + 1}\n### leaf ${i + 1}\n#### twig ${i + 1}`)].join('\n')), 'Root');
        for (const layout of ['center', 'right', 'radial'] as Layout[]) {
            const colorOf = (title: string) => layoutTree(root, layout).nodes.find(node => node.data.title === title)!.data.color;
            expect(colorOf('B2'), layout).to.equal(nodeColor(1, 1));
            expect(colorOf('leaf 2'), layout).to.equal(nodeColor(1, 2));
            expect(colorOf('twig 2'), layout).to.equal(nodeColor(1, 3));
            expect(colorOf('B7'), layout).to.equal(nodeColor(6, 1));
            expect(colorOf('leaf 7'), layout).to.equal(nodeColor(6, 2));
            expect(colorOf('B8'), layout).to.equal(nodeColor(7, 1));
        }
    });
});

describe('tree-layout with clockwise branches', () => {
    const story = mapRoot(parseMarkdown(readFileSync(join(__dirname, '../e2e/fixtures/story.md'), 'utf8'), undefined, { listItems: true }), 'story');
    const canal = mapRoot(parseMarkdown(CANAL), 'Canal');
    const notes: Array<[string, PlainNode]> = [['story fixture', story], ['Canal', canal]];
    const clockwise = { clockwise: true };

    /** Angle of each top-level branch's centre around the root's centre, clockwise from the top, in [0, 2π). */
    const angles = (root: PlainNode, layout: Layout) => {
        const all = boxes(layoutTree(root, layout, {}, new Set(), clockwise).nodes);
        const byId = new Map(all.map(b => [b.id, b]));
        const centre = (id: string) => {
            const b = byId.get(id)!;
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        };
        const origin = centre(root.id);
        return root.children.map(branch => {
            const c = centre(branch.id);
            const angle = Math.atan2(c.x - origin.x, origin.y - c.y);
            return angle < 0 ? angle + 2 * Math.PI : angle;
        });
    };

    for (const [name, root] of notes) {
        for (const layout of ['center', 'radial'] as Layout[]) {
            it(`${name}, ${layout}: the top-level branches follow the document order clockwise from the top`, () => {
                const list = angles(root, layout);
                const sorted = [...list].sort((a, b) => a - b);
                expect(list).to.deep.equal(sorted);
            });

            it(`${name}, ${layout}: no two node boxes overlap`, () => {
                expect(overlapping(boxes(layoutTree(root, layout, {}, new Set(), clockwise).nodes))).to.deep.equal([]);
            });

            it(`${name}, ${layout}: collapsing a branch leaves every top-level branch on its side`, () => {
                const side = (nodes: MdFlowNode[]) => root.children.map(child => nodes.find(node => node.id === child.id)!.data.side);
                const resting = side(layoutTree(root, layout, {}, new Set(), clockwise).nodes);
                for (const branch of root.children.filter(child => child.children.length > 0)) {
                    expect(side(layoutTree(root, layout, {}, new Set([branch.id]), clockwise).nodes)).to.deep.equal(resting);
                }
            });
        }

        it(`${name}, center: the first branches go to the right side, the rest to the left`, () => {
            const nodes = layoutTree(root, 'center', {}, new Set(), clockwise).nodes;
            const sides = root.children.map(child => nodes.find(node => node.id === child.id)!.data.side);
            const firstLeft = sides.indexOf('left');
            expect(sides[0]).to.equal('right');
            expect(sides.slice(firstLeft === -1 ? sides.length : firstLeft).every(side => side === 'left')).to.equal(true);
        });
    }

    it('right: the clockwise option changes nothing', () => {
        expect(layoutTree(story, 'right', {}, new Set(), clockwise)).to.deep.equal(layoutTree(story, 'right'));
    });
});

describe('tree-layout with a branch dragged to the other side', () => {
    const canal = mapRoot(parseMarkdown(CANAL), 'Canal');
    const branchOn = (nodes: MdFlowNode[], side: string) => canal.children.find(child => nodes.find(node => node.id === child.id)!.data.side === side)!;

    for (const clockwise of [false, true]) {
        it(`${clockwise ? 'clockwise' : 'balanced'}: the branch hangs from its new side and its children grow away from the root`, () => {
            const before = layoutTree(canal, 'center', {}, new Set(), { clockwise }).nodes;
            const branch = branchOn(before, 'right');
            const rootNode = before[0];
            // Far left of the root's top-left corner.
            const nodes = layoutTree(canal, 'center', { [branch.id]: { x: -400, y: 0 } }, new Set(), { clockwise }).nodes;
            const all = absolute(nodes);
            const moved = nodes.find(node => node.id === branch.id)!;
            expect(moved.data.side).to.equal('left');
            expect(all.get(branch.id)!.x).to.be.below(all.get(rootNode.id)!.x);
            for (const child of branch.children) {
                const node = nodes.find(n => n.id === child.id)!;
                expect(node.data.side).to.equal('left');
                expect(all.get(child.id)!.x + node.width!).to.be.at.most(all.get(branch.id)!.x);
            }
            expect(overlapping(boxes(nodes))).to.deep.equal([]);
        });
    }

    it('a branch dragged along its own side keeps its side', () => {
        const before = layoutTree(canal, 'center').nodes;
        const branch = branchOn(before, 'right');
        const offset = before.find(node => node.id === branch.id)!.position;
        const nodes = layoutTree(canal, 'center', { [branch.id]: { x: offset.x + 50, y: offset.y + 80 } }).nodes;
        expect(nodes.find(node => node.id === branch.id)!.data.side).to.equal('right');
    });
});

describe('tree-layout with node widths', () => {
    const long = mapRoot(parseMarkdown('# Talk\n\n## A rather long heading that would make a very wide node\n\n## Short\n'), 'Talk');
    const branch = long.children[0];

    for (const layout of LAYOUTS) {
        it(`${layout}: a node with a width is that wide, taller for its wrapped title, and no boxes overlap`, () => {
            const free = layoutTree(long, layout).nodes.find(n => n.id === branch.id)!;
            const nodes = layoutTree(long, layout, {}, new Set(), { widths: { [branch.id]: 120 } }).nodes;
            const narrow = nodes.find(n => n.id === branch.id)!;
            expect(free.width).to.be.greaterThan(120);
            expect(narrow.width).to.equal(120);
            expect(narrow.height).to.be.greaterThan(free.height!);
            expect(overlapping(boxes(nodes))).to.deep.equal([]);
        });
    }
});

describe('tree-layout with clockwise branches on the left side', () => {
    const talk = mapRoot(parseMarkdown(['# Talk', '', '## One', '- E', '- L', '- E', '- V', '- A', '', '## Two', '- E', '- L', '- E', '- V', '- A', ''].join('\n'), undefined, { listItems: true }), 'Talk');
    const ys = (options: { clockwise?: boolean }, branch: string) => {
        const all = new Map(boxes(layoutTree(talk, 'center', {}, new Set(), options).nodes).map(b => [b.id, b]));
        return find(talk, branch)!.children.map(child => all.get(child.id)!.y);
    };
    const descending = (list: number[]) => list.every((y, index) => index === 0 || y < list[index - 1]);
    const ascending = (list: number[]) => list.every((y, index) => index === 0 || y > list[index - 1]);

    it('the children of a branch on the left stack upwards in the note order, so they read clockwise', () => {
        expect(descending(ys({ clockwise: true }, 'Two'))).to.equal(true);
    });

    it('the children of a branch on the right still stack downwards', () => {
        expect(ascending(ys({ clockwise: true }, 'One'))).to.equal(true);
    });

    it('without clockwise branches the left side stacks downwards as before', () => {
        expect(ascending(ys({}, 'Two'))).to.equal(true);
    });
});

describe('tree-layout with the compact layout', () => {
    const story = mapRoot(parseMarkdown(readFileSync(join(__dirname, '../e2e/fixtures/story.md'), 'utf8'), undefined, { listItems: true }), 'story');
    const wide = mapRoot(parseMarkdown([
        '# Talk',
        '',
        '## A rather long first branch title that makes a wide box',
        '',
        '### Short',
        '',
        '#### Leaf',
        '',
        '## B',
        '',
        '### Under B',
        '',
        '#### Under under B',
        '',
    ].join('\n')), 'Talk');
    const notes: Array<[string, PlainNode]> = [['story fixture', story], ['wide branch', wide]];

    for (const [name, root] of notes) {
        for (const layout of ['center', 'right'] as Layout[]) {
            for (const options of [{ compact: true }, { compact: true, clockwise: true }]) {
                it(`${name}, ${layout}, ${JSON.stringify(options)}: no two node boxes overlap`, () => {
                    expect(overlapping(boxes(layoutTree(root, layout, {}, new Set(), options).nodes))).to.deep.equal([]);
                });
            }

            it(`${name}, ${layout}: no node sits farther from its parent than in the column layout`, () => {
                const gap = (options: { compact?: boolean }) => {
                    const all = new Map(boxes(layoutTree(root, layout, {}, new Set(), options).nodes).map(b => [b.id, b]));
                    const result = new Map<string, number>();
                    const visit = (node: PlainNode) => node.children.forEach(child => {
                        const p = all.get(node.id)!;
                        const c = all.get(child.id)!;
                        result.set(child.id, c.x >= p.x ? c.x - (p.x + p.width) : p.x - (c.x + c.width));
                        visit(child);
                    });
                    visit(root);
                    return result;
                };
                const columns = gap({});
                for (const [id, distance] of gap({ compact: true })) expect(distance).to.be.at.most(columns.get(id)! + 1e-6);
            });
        }
    }

    it('a level does not move away because a sibling branch has a wide box', () => {
        const x = (options: { compact?: boolean }) => {
            const all = new Map(boxes(layoutTree(wide, 'right', {}, new Set(), options).nodes).map(b => [b.id, b]));
            const b = all.get(find(wide, 'B')!.id)!;
            return all.get(find(wide, 'Under B')!.id)!.x - (b.x + b.width);
        };
        expect(x({ compact: true })).to.be.lessThan(x({}));
    });
});
