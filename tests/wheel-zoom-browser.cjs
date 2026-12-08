const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ browser, code }) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        await page.setContent(`<style>${fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8')}
        .viewport { position: absolute; top: 70px; height: 470px; overflow: auto; border: 2px solid; }
        #first { left: 24px; width: 800px; } #second { left: 860px; width: 200px; }
        .mm-node { position: absolute; left: 2100px; top: 1700px; padding: 16px; }
        </style><div class="viewport" id="first"></div><div class="viewport" id="second"></div>`);
        await page.addScriptTag({ content: `(() => {
            ${code}
            const obsidian = { Platform: { isDesktop: true } };
            const svg = () => ({ size() { return this; }, group() { return this; } });
            const addIcon = '', deleteIcon = '';
            const makeMap = id => new MindMap({}, document.getElementById(id), { canvasSize: 6000 });
            const map = window.map = makeMap('first');
            window.otherMap = makeMap('second');
            const node = document.createElement('div');
            node.className = 'mm-node';
            node.innerHTML = '<span id="anchor">Nested node text</span>';
            map.contentEL.append(node);
            map.setScaleOrigin(3100, 2500);
            map.scale(150);
            map.containerEL.scrollTo(1350, 1080);
            window.wheels = [];
            document.addEventListener('wheel', event => wheels.push(event.defaultPrevented));
            window.zoomGeometry = () => {
                const { left, top } = map.appEl.getBoundingClientRect();
                return { left, top, scale: map.mindScale };
            };
        })();` });
        assert.deepEqual(errors, []);
        const anchored = async (point, wheel) => {
            const before = await page.evaluate(() => zoomGeometry());
            await wheel();
            const after = await page.evaluate(() => zoomGeometry());
            const ratio = after.scale / before.scale;
            const x = after.left + (point.x - before.left) * ratio;
            const y = after.top + (point.y - before.top) * ratio;
            assert.ok(Math.abs(x - point.x) < 0.1 && Math.abs(y - point.y) < 0.1,
                JSON.stringify({ point, x, y, before, after }));
            return after.scale;
        };
        const nativeWheel = async (delta, prevented) => {
            const count = await page.evaluate(() => wheels.length);
            await page.mouse.wheel(0, delta);
            await page.waitForFunction(count => wheels.length > count, count);
            assert.equal(await page.evaluate(() => wheels.at(-1)), prevented);
        };
        const bbox = await page.locator('#anchor').boundingBox();
        const nodePoint = { x: Math.round(bbox.x + bbox.width / 3), y: Math.round(bbox.y + bbox.height / 2) };
        await page.mouse.move(nodePoint.x, nodePoint.y);
        await page.keyboard.down('Control');
        assert.ok(await anchored(nodePoint, () => nativeWheel(-100, true)) > 150);
        assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).id, nodePoint), 'anchor');
        const blankPoint = { x: 635, y: 425 };
        await page.mouse.move(blankPoint.x, blankPoint.y);
        assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.mm-node'), blankPoint), null);
        const zoomedOut = await anchored(blankPoint, () => nativeWheel(100, true));
        assert.ok(Math.abs(zoomedOut - 150) < 1e-9);
        await page.mouse.move(400, 32);
        await nativeWheel(-100, false);
        await page.keyboard.up('Control');
        assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(() => map.mindScale), zoomedOut);
        assert.equal(await page.evaluate(() => otherMap.mindScale), 100);

        const fineZoom = await anchored(blankPoint, () => page.evaluate(({ x, y }) => {
            for (let i = 0; i < 8; i++) {
                document.elementFromPoint(x, y).dispatchEvent(new WheelEvent('wheel', {
                    clientX: x, clientY: y, metaKey: true, deltaY: -0.5, bubbles: true, cancelable: true
                }));
            }
        }, blankPoint));
        assert.ok(Math.abs(fineZoom - zoomedOut * Math.pow(1.1, 4 / 100)) < 1e-9);
        assert.equal(await page.evaluate(() => wheels.at(-1)), true);
        await page.mouse.move(blankPoint.x, blankPoint.y);
        const scrollTop = await page.evaluate(() => map.containerEL.scrollTop);
        await nativeWheel(90, false);
        await page.waitForFunction(scrollTop => map.containerEL.scrollTop > scrollTop, scrollTop);
        assert.equal(await page.evaluate(() => map.mindScale), fineZoom);

        await page.keyboard.down('Control');
        assert.equal(await anchored(blankPoint, () => nativeWheel(-6000, true)), 300);
        const maxGeometry = await page.evaluate(() => zoomGeometry());
        await nativeWheel(-100, true);
        assert.deepEqual(await page.evaluate(() => zoomGeometry()), maxGeometry);
        assert.equal(await anchored(blankPoint, () => nativeWheel(6000, true)), 20);
        const minGeometry = await page.evaluate(() => zoomGeometry());
        await nativeWheel(100, true);
        assert.deepEqual(await page.evaluate(() => zoomGeometry()), minGeometry);

        await page.evaluate(() => {
            map.setScaleOrigin(3100, 2500);
            map.scale(150);
            map.containerEL.scrollTo(100000, 100000);
        });
        const edgeScroll = await page.evaluate(() => [map.containerEL.scrollLeft, map.containerEL.scrollTop]);
        const edgeZoom = await anchored(blankPoint, () => nativeWheel(100, true));
        assert.ok(edgeZoom < 150);
        assert.deepEqual(await page.evaluate(() => [map.containerEL.scrollLeft, map.containerEL.scrollTop]), edgeScroll);
        await page.evaluate(() => map.removeEvent());
        assert.equal(await page.locator('.mm-zoom-scroll-extent').count(), 0);
        await nativeWheel(-100, false);
        assert.equal(await page.evaluate(() => map.mindScale), edgeZoom);
        await page.keyboard.up('Control');
        console.log('Wheel zoom: native Ctrl wheel, nested node and blank anchors, fine Cmd delta, pane scope, normal scrolling, zoom and scroll limits, and listener cleanup passed.');
    } finally {
        await page.close();
    }
};
