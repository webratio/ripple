/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { once } = require('node:events');
const { waitFor, withChrome } = require('./chrome.cjs');

const hosted = path.resolve(process.env.RIPPLE_HOSTED_DIR || path.join(__dirname, '../../../pkg/hosted'));
const pixel = 'GooglePixel8';
const iphone = 'iPhone17e';
const assetPrefix = '/ripple/assets/';
const mediaTypes = {
    '.css': 'text/css', '.gif': 'image/gif', '.js': 'text/javascript', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.wasm': 'application/wasm'
};

function installFixture() {
    const ripple = window.top.ripple;
    ripple('bootstrap').inject(window, document);
    const { exec } = ripple('platform/cordova/2.0.0/bridge');
    const ios = ripple('devices').getCurrentDevice().osName === 'iOS';

    // Supply the app-side Cordova Entry methods that Ripple adapts on deviceready.
    // The test uses the real emulated Camera and File bridges and Chromium filesystem.
    window.Entry = function (entry) {
        this.entry = entry;
    };
    window.Entry.prototype.toInternalURL = function () {
        return 'cdvfile://localhost/temporary' + this.entry.fullPath;
    };
    window.Entry.prototype.toURL = function () {
        return ios ? 'file://localhostundefined' : this.entry.toURL();
    };
    document.dispatchEvent(new Event('deviceready'));

    const choose = document.querySelector('#take-photo');
    const image = document.querySelector('#app-image');
    function failure(error) {
        choose.dataset.error = String(error);
    }

    image.addEventListener('error', () => failure('Failed to load ' + image.src));
    choose.addEventListener('click', () => {
        exec(file => {
            exec(() => {
                exec(entry => {
                    image.src = new window.Entry(entry).toURL();
                }, failure, 'File', 'resolveLocalFileSystemURI', [file]);
            }, failure, 'File', 'requestFileSystem', [0, 0]);
        }, failure, 'Camera', 'takePicture', [80, 1]);
    });
    choose.disabled = false;
}

async function serveBundle(request, response) {
    const url = new URL(request.url, 'http://127.0.0.1');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    response.setHeader('Cache-Control', 'no-store');
    function send(type, content) {
        response.writeHead(200, { 'Content-Type': type }).end(content);
    }

    if (url.pathname === '/') {
        if (url.searchParams.has('enableripple')) {
            const html = await fs.readFile(path.join(hosted, 'index.html'), 'utf8');
            // Use Ripple's localStorage fallback so clearing state cannot race a WebSQL worker.
            const entry = '<script src="/ripple/assets/ripple.js"';
            const storage = '<script>Object.defineProperty(window, "openDatabase", { value: undefined, configurable: true });</script>';
            assert.ok(html.includes(entry), 'The hosted page should load the Ripple bundle');
            return send('text/html; charset=utf-8', html.replace(entry, () => storage + entry));
        }
        return send('text/html; charset=utf-8', `<!doctype html><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <button type="button" id="take-photo" disabled>Choose image</button>
            <img id="app-image" alt="Selected image">
            <script>try { (${installFixture.toString()})(); }
                catch (error) { window.fixtureError = error.stack; }</script>`);
    }
    if (url.pathname === '/config.xml') {
        return send('application/xml', `<widget xmlns="http://www.w3.org/ns/widgets" id="com.example.rippletst">
            <name>Ripple regression fixture</name>
            <preference name="SplashScreenDelay" value="0"/>
            <platform name="android"/>
            <platform name="ios"/>
        </widget>`);
    }
    if (url.pathname === '/ripple/user-agent' && request.method === 'POST') {
        request.resume();
        return send('text/plain', '');
    }
    if (url.pathname.startsWith(assetPrefix)) {
        const file = path.resolve(hosted, url.pathname.slice(assetPrefix.length));
        if (file.startsWith(hosted + path.sep)) {
            try {
                return send(mediaTypes[path.extname(file)] || 'application/octet-stream', await fs.readFile(file));
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
        }
    }
    response.writeHead(404).end();
}

async function launchDevice(page, origin, device, scenario) {
    const url = origin + '/?enableripple=cordova-3.0.0-' + device + '&scenario=' + scenario;
    await page.command('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    await page.command('Page.navigate', { url });
    await waitForDevice(page, device, url);
}

async function waitForDevice(page, device, url) {
    let state;
    await waitFor(async () => {
        state = await page.evaluate(() => {
            const app = document.querySelector('#document')?.contentWindow;
            return {
                url: location.href,
                device: document.querySelector('#device-select')?.value,
                splash: !!document.querySelector('#emulator-booting'),
                frame: app?.location.href,
                fixtureReady: app?.document.querySelector('#take-photo')?.disabled === false,
                error: window.fixtureError || app?.fixtureError
            };
        });
        if (state.error) throw new Error(state.error);
        return (!url || state.url === url) && state.device === device && !state.splash && state.fixtureReady;
    }, 'Ripple and the test app to start on ' + device).catch(error => {
        throw new Error(error.message + ': ' + JSON.stringify(state), { cause: error });
    });
}

async function checkSidebarAndDevice(page) {
    const sidebar = () => page.evaluate(() => {
        const preview = document.querySelector('#ui > .middle');
        const panel = document.querySelector('#ui > .right');
        return {
            closed: getComputedStyle(panel).visibility === 'hidden',
            arrowVisible: document.querySelector('.right-panel-collapse').getBoundingClientRect().width > 0,
            bars: [document.documentElement, document.body, preview].map(element => getComputedStyle(element).scrollbarWidth),
            deviceTop: document.querySelector('#device-container').getBoundingClientRect().top + preview.scrollTop
        };
    });

    assert.ok(await page.evaluate(() => document.querySelector('#devices-container').classList.contains('ui-box-open')));
    assert.match(await page.evaluate(() => document.querySelector('#device-os').textContent), /Android/);
    const opened = await sidebar();
    assert.deepEqual(opened.bars, ['auto', 'auto', 'auto']);
    await page.evaluate(() => document.querySelector('.right-panel-collapse').click());
    await waitFor(async () => (await sidebar()).closed, 'the sidebar to collapse');
    const closed = await sidebar();
    assert.ok(closed.arrowVisible);
    assert.deepEqual(closed.bars, ['none', 'none', 'none']);
    assert.ok(Math.abs(closed.deviceTop - opened.deviceTop) < 1, 'Closing the sidebar should preserve the vertical device position');
    assert.ok(await page.evaluate(() => {
        const preview = document.querySelector('#ui > .middle');
        preview.scrollTop = 100;
        const moved = preview.scrollTop > 0;
        preview.scrollTop = 0;
        return moved;
    }), 'The device preview should still scroll with the sidebar closed');
    await waitFor(() => page.evaluate(() => !window.jQuery('#ui > .right, #ui > .right-panel-collapse').is(':animated')),
        'the sidebar controller to finish its collapse animation');
    await page.evaluate(() => document.querySelector('.right-panel-collapse').click());
    await waitFor(async () => !(await sidebar()).closed, 'the sidebar to reopen');
    assert.deepEqual((await sidebar()).bars, opened.bars);

    for (const orientation of ['landscape', 'portrait']) {
        await page.evaluate(orientation => document.querySelector('#layout-' + orientation).click(), orientation);
        assert.ok(await page.evaluate(orientation => {
            const { width, height } = document.querySelector('#device-container').getBoundingClientRect();
            return document.querySelector('#layout-' + orientation).classList.contains('layout-selected') &&
                (orientation === 'landscape' ? width > height : height > width);
        }, orientation), 'The device should rotate to ' + orientation);
    }

    await page.evaluate(() => document.querySelector('#devices-container .collapse-handle').click());
    await waitFor(() => page.evaluate(() => {
        const state = window.ripple('db').retrieveObject('ui-application-state-cordova');
        return state?.find(section => section.domId === 'devices-container')?.collapsed === true;
    }), 'the closed Devices section to be persisted');
    await page.command('Page.reload');
    await waitFor(() => page.evaluate(() => {
        return !document.querySelector('#emulator-booting') &&
            document.querySelector('#devices-container')?.classList.contains('ui-box-open');
    }), 'Devices to start open even with a saved closed state');

    await page.evaluate(profile => {
        const device = document.querySelector('#device-select');
        device.value = profile;
        device.dispatchEvent(new Event('change', { bubbles: true }));
    }, iphone);
    await waitForDevice(page, iphone);
    assert.match(await page.evaluate(() => document.querySelector('#device-os').textContent), /iOS/);
}

async function checkDialogs(page) {
    const execDialog = '#exec-dialog';
    const open = selector => page.evaluate(selector => window.jQuery(selector).dialog('isOpen'), selector);
    await page.evaluate(() => {
        window.ripple('platform/cordova/2.0.0/bridge').exec(result => {
            window.pluginResult = result;
        }, null, 'UnemulatedFixturePlugin', 'load', []);
    });
    assert.ok(await open(execDialog));
    const dialog = await page.evaluate(() => {
        const root = document.querySelector('#exec-dialog').closest('.ui-dialog');
        const rect = root.getBoundingClientRect();
        return {
            distanceFromCenter: Math.abs(rect.left + rect.width / 2 - document.documentElement.clientWidth / 2),
            hasFocus: root.contains(document.activeElement),
            closeSize: root.querySelector('.ui-dialog-titlebar-close').getBoundingClientRect().width,
            failureDisabled: document.querySelector('#exec-fail').disabled
        };
    });
    assert.ok(dialog.distanceFromCenter < 10, 'The dialog should be horizontally centered');
    assert.ok(dialog.hasFocus && dialog.closeSize > 0 && dialog.failureDisabled);
    await page.evaluate(() => {
        document.querySelector('#exec-response').value = '{"status":"ok"}';
        document.querySelector('#exec-success').click();
    });
    assert.deepEqual(await page.evaluate(() => window.pluginResult), { status: 'ok' });
    assert.equal(await open(execDialog), false);

    await page.evaluate(() => {
        window.ripple('ui/plugins/exec-dialog').show('UnemulatedFixturePlugin', 'load', () => {});
        document.querySelector('.ui-dialog:has(#exec-dialog) .ui-dialog-titlebar-close').click();
    });
    assert.equal(await open(execDialog), false, 'The title bar close button should dismiss the dialog');
    await page.evaluate(() => window.ripple('ui/plugins/exec-dialog').show('UnemulatedFixturePlugin', 'load', () => {}));
    await page.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    assert.equal(await open(execDialog), false, 'Escape should dismiss the dialog');

    await page.evaluate(() => {
        window.ripple('notifications').confirmNotification('Continue?', result => {
            window.confirmResult = result;
        }, 'Confirm', ['Cancel', 'Continue']);
        const buttons = document.querySelectorAll('.ui-dialog:has(#confirm-dialog) .ui-dialog-buttonpane button');
        [...buttons].find(button => button.textContent.trim() === 'Continue').click();
    });
    assert.equal(await page.evaluate(() => window.confirmResult), 2);
    assert.equal(await open('#confirm-dialog'), false);

    const alert = await page.evaluate(() => {
        window.ripple('platform/cordova/2.0.0/bridge').exec(() => {
            window.alertAcknowledged = true;
        }, null, 'Notification', 'alert', ['Fixture error', 'Unexpected error', 'OK']);
        const dialog = document.querySelector('.ui-dialog:has(#confirm-dialog)');
        return {
            title: dialog.querySelector('.ui-dialog-title').textContent.trim(),
            message: dialog.querySelector('#confirm-message').textContent.trim(),
            buttons: [...dialog.querySelectorAll('.ui-dialog-buttonpane button')].map(button => button.textContent.trim())
        };
    });
    assert.deepEqual(alert, { title: 'Unexpected error', message: 'Fixture error', buttons: ['OK'] });
    await page.evaluate(() => document.querySelector('.ui-dialog:has(#confirm-dialog) .ui-dialog-buttonpane button').click());
    assert.ok(await page.evaluate(() => window.alertAcknowledged));
    assert.equal(await open('#confirm-dialog'), false);

    await page.evaluate(() => window.ripple('ui/plugins/settings-dialog').show());
    assert.ok(await open('#settings-dialog'));
    assert.ok(await page.evaluate(() => {
        const tabs = document.querySelector('#settings-tabs');
        const packageTab = tabs.querySelector('a[href="#settings-tabs-build"]');
        packageTab.click();
        return tabs.classList.contains('ui-tabs') && tabs.querySelector('#settings-tabs-build').getBoundingClientRect().height > 0;
    }), 'The Package tab should stay visible after selection');
}

async function checkLanguageSelection(page, origin) {
    const locale = () => page.evaluate(() => {
        const select = document.getElementById('device-settings-globalization.locale');
        const options = Array.from(select.options);
        const separator = options.findIndex(option => option.disabled);
        let applied;
        window.ripple('platform/cordova/2.0.0/bridge/globalization').getLocaleName(result => {
            applied = result.value;
        });
        return {
            selected: select.value,
            applied,
            options: options.filter(option => !option.disabled).map(option => option.value),
            suggested: separator < 0 ? [] : options.slice(0, separator).map(option => option.value)
        };
    });

    await page.evaluate(() => {
        const app = document.querySelector('#document').contentWindow;
        const languages = ['it_IT', 'en_US', 'eo', 'EO'];
        app.wr = { mvc: { mgmt: { Locale: {
            getAll: () => languages.map(code => ({ getCode: () => code })),
            refreshApp: () => {}
        } } } };
        document.querySelector('#devicesettings-panel-container .collapse-handle').click();
        const select = document.getElementById('device-settings-globalization.locale');
        select.value = 'it-it';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        select.click();
    });

    const italian = await locale();
    assert.equal(italian.selected, 'it-it', 'Opening the list should preserve the selected language');
    assert.equal(italian.applied, 'it-IT');
    assert.deepEqual(italian.suggested.slice().sort(), ['en-us', 'eo', 'it-it']);
    assert.equal(italian.options.filter(code => code === 'eo').length, 1, 'An app-only locale should appear once');
    assert.ok(italian.options.includes('de'), 'Existing Ripple locales should remain available');

    await page.evaluate(() => {
        const select = document.getElementById('device-settings-globalization.locale');
        select.value = 'eo';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        select.click();
    });
    const esperanto = await locale();
    assert.equal(esperanto.selected, 'eo');
    assert.equal(esperanto.applied, 'eo', 'Cordova should report the language selected in Ripple');

    const url = origin + '/?enableripple=cordova-3.0.0-' + pixel + '&scenario=language-reload';
    await page.command('Page.navigate', { url });
    await waitForDevice(page, pixel, url);
    const reloaded = await locale();
    assert.equal(reloaded.selected, 'eo', 'Restore the app-only locale before the app language API becomes available');
    assert.equal(reloaded.applied, 'eo');
}

async function checkGeoLocation(page) {
    await page.evaluate(() => document.querySelector('#gps-container .collapse-handle').click());
    await waitFor(() => page.evaluate(() => {
        const state = window.ripple('db').retrieveObject('ui-application-state-cordova');
        return state?.find(section => section.domId === 'gps-container')?.collapsed === false &&
            document.querySelector('#geo-map-container').getBoundingClientRect().height > 0;
    }), 'Geo Location to finish opening and size the map');
    const before = await page.evaluate(() => {
        const plus = document.querySelector('#geo-map-zoom-increase');
        const minus = document.querySelector('#geo-map-zoom-decrease');
        const dimensions = element => {
            const { width, height } = element.getBoundingClientRect();
            return [width, height];
        };
        const geo = window.ripple('geo');
        return { zoom: geo.map.getZoom(), plus: dimensions(plus), minus: dimensions(minus) };
    });
    assert.ok(before.plus.every(size => size > 0));
    assert.deepEqual(before.plus, before.minus, 'Both zoom buttons should have the same size');
    await page.evaluate(() => document.querySelector('#geo-map-zoom-increase').click());
    assert.equal(await page.evaluate(() => window.ripple('geo').map.getZoom()), before.zoom + 1);
    await page.evaluate(() => document.querySelector('#geo-map-zoom-decrease').click());
    assert.equal(await page.evaluate(() => window.ripple('geo').map.getZoom()), before.zoom);

    const position = await page.evaluate(() => {
        const map = document.querySelector('#geo-map-container');
        map.scrollIntoView({ block: 'center' });
        const { left, top, width, height } = map.getBoundingClientRect();
        const x = left + width * 0.7, y = top + height * 0.35;
        return { x, y, onMap: map.contains(document.elementFromPoint(x, y)),
            longitude: document.querySelector('#geo-longitude').value };
    });
    const { x, y } = position;
    assert.ok(position.onMap, 'The map click must hit the visible map');
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await page.command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await page.command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
    await waitFor(() => page.evaluate(oldValue => {
        const longitude = document.querySelector('#geo-longitude').value;
        return longitude !== oldValue && Number.isFinite(Number(longitude));
    }, position.longitude), 'selecting a map position to change the longitude');
}

async function checkPhoto(page) {
    await page.evaluate(() => {
        document.querySelector('#document').contentDocument.querySelector('#take-photo').click();
    });
    assert.ok(await page.evaluate(() => {
        const visible = id => document.getElementById(id).getBoundingClientRect().height > 0;
        return visible('camera-window') && !visible('take-file');
    }));

    await page.evaluate(() => {
        const image = atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
        const selected = new File([Uint8Array.from(image, byte => byte.charCodeAt(0))], 'fixture.gif', { type: 'image/gif' });
        const transfer = new DataTransfer();
        transfer.items.add(selected);
        const input = document.querySelector('#file-upload');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => page.evaluate(() => document.querySelector('#camera-result img')?.naturalWidth === 1),
        'the selected image to load in the Camera overlay');
    assert.ok(await page.evaluate(() => document.querySelector('#take-file').getBoundingClientRect().height > 0));
    await page.evaluate(() => document.querySelector('#take-file').click());
    const source = await waitFor(() => page.evaluate(() => {
        const app = document.querySelector('#document').contentDocument;
        const image = app.querySelector('#app-image');
        const error = app.querySelector('#take-photo').dataset.error;
        if (error) throw new Error(error);
        return image.complete && image.naturalWidth === 1 && image.src;
    }), 'the chosen image to load in the app field');
    assert.match(source, /^filesystem:.*\/temporary\/image\d+\.gif$/);
    assert.equal(await page.evaluate(() => document.querySelector('#camera-window').getBoundingClientRect().height), 0);
}

test('Ripple hosted bundle in Chrome', { timeout: 90000 }, async t => {
    await fs.access(path.join(hosted, 'ripple.js')).catch(error => {
        throw new Error('No hosted bundle at ' + hosted + '. Build Ripple or set RIPPLE_HOSTED_DIR.', { cause: error });
    });
    const server = http.createServer((request, response) => {
        serveBundle(request, response).catch(error => {
            response.writeHead(500).end(error.message);
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    try {
        await withChrome(async page => {
            await page.command('Page.addScriptToEvaluateOnNewDocument', {
                source: "window.addEventListener('error', event => { if (event.message) window.fixtureError = event.message; });"
            });
            await t.test('startup, panel scroll, rotation and device selection', async t => {
                await launchDevice(page, origin, pixel, 'devices');
                const versions = await page.evaluate(() => ({ jquery: jQuery.fn.jquery, ui: jQuery.ui.version }));
                t.diagnostic('jQuery ' + versions.jquery + ', jQuery UI ' + versions.ui);
                assert.match(versions.jquery, /^\d+\.\d+/);
                assert.match(versions.ui, /^\d+\.\d+/);
                await checkSidebarAndDevice(page);
            });
            await t.test('dialog placement, focus, callbacks, dismissal and Settings tabs', async () => {
                await launchDevice(page, origin, pixel, 'dialogs');
                await checkDialogs(page);
            });
            await t.test('Language preserves its selection and includes app-specific locales', async () => {
                await launchDevice(page, origin, pixel, 'language');
                await checkLanguageSelection(page, origin);
            });
            await t.test('Geo Location zoom controls and map selection', async () => {
                await launchDevice(page, origin, pixel, 'geo');
                await checkGeoLocation(page);
            });
            for (const device of [pixel, iphone]) {
                await t.test('Use Selected File loads the image in the app on ' + device, async () => {
                    await launchDevice(page, origin, device, 'photo');
                    await checkPhoto(page);
                });
            }
        });
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
});
