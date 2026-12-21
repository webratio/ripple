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
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function waitFor(check, description, timeout = 8000) {
    const deadline = Date.now() + timeout;
    do {
        const result = await check();
        if (result) return result;
        await delay(50);
    } while (Date.now() < deadline);
    throw new Error('Timed out waiting for ' + description);
}

function chromeBinary() {
    if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
    if (process.platform === 'win32') {
        return path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
    }
    if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    return 'google-chrome';
}

async function withChrome(run) {
    const tempRoot = await fs.realpath(os.tmpdir());
    const profile = await fs.mkdtemp(path.join(tempRoot, 'ripple-browser-'));
    const binary = chromeBinary();
    const chrome = spawn(binary, [
        '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--disable-sync', '--disable-component-update', '--no-proxy-server',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--window-size=1280,650', '--force-device-scale-factor=1',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + profile,
        'about:blank'
    ], { windowsHide: true, stdio: 'ignore' });
    let launchError;
    const exited = new Promise(resolve => {
        chrome.once('exit', resolve);
        chrome.once('error', error => {
            launchError = error;
            resolve();
        });
    });
    let socket;
    try {
        const port = await waitFor(async () => {
            if (launchError) throw new Error('Cannot start ' + binary + '. Set CHROME_BIN to your Chrome executable.', { cause: launchError });
            if (chrome.exitCode !== null) throw new Error('Chrome exited with code ' + chrome.exitCode);
            try {
                return (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                return null;
            }
        }, 'the Chrome debugger');
        const targets = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) });
        const [page] = (await targets.json()).filter(target => target.type === 'page');
        socket = new WebSocket(page.webSocketDebuggerUrl);
        await once(socket, 'open', { signal: AbortSignal.timeout(5000) });

        let sequence = 0;
        async function command(method, params = {}) {
            const id = ++sequence;
            const signal = AbortSignal.timeout(5000);
            return new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => reject(new Error('Chrome debugger did not answer ' + method)), { once: true });
                socket.addEventListener('message', function receive(event) {
                    const message = JSON.parse(event.data);
                    if (message.id !== id) return;
                    socket.removeEventListener('message', receive);
                    if (message.error) reject(new Error(method + ': ' + message.error.message));
                    else resolve(message.result);
                }, { signal });
                socket.send(JSON.stringify({ id, method, params }));
            });
        }

        function evaluate(callback, argument) {
            return command('Runtime.evaluate', {
                expression: '(' + callback.toString() + ')(' + JSON.stringify(argument) + ')',
                returnByValue: true,
                awaitPromise: true
            }).then(({ result, exceptionDetails }) => {
                if (exceptionDetails) throw new Error(result.description || exceptionDetails.text);
                return result.value;
            });
        }

        await run({ command, evaluate });
    } finally {
        if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
        }
        const closed = await Promise.race([exited.then(() => true), delay(7000, false, { ref: false })]);
        if (!closed && chrome.pid && chrome.exitCode === null) {
            chrome.kill();
            await Promise.race([exited, delay(2500, undefined, { ref: false })]);
        }
        socket?.close();
        if (path.dirname(profile) === tempRoot && path.basename(profile).startsWith('ripple-browser-')) {
            await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
        }
    }
}

module.exports = { waitFor, withChrome };
