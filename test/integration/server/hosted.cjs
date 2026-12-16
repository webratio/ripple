/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements. See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership. The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License. You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const express = require('express');
require('colors').mode = 'console';
const hosted = require('../../../lib/server/emulate/hosted');

function listen(server) {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
}

function close(server) {
    return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

test('remote HTML injection preserves valid HTTP framing for UTF-8', async () => {
    const html = '<html><head></head><body>città</body></html>';
    const upstream = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (req.url === '/fixed.html') {
            res.setHeader('Content-Length', Buffer.byteLength(html));
            res.end(html);
        } else {
            res.write(html);
            res.end();
        }
    });
    const upstreamPort = await listen(upstream);
    const app = express();
    app.use(express.bodyParser());
    app.use(hosted.inject({remote: 'http://127.0.0.1:' + upstreamPort}));
    const proxy = http.createServer(app);

    try {
        const proxyPort = await listen(proxy);
        for (const page of ['fixed.html', 'chunked.html']) {
            const response = await fetch('http://127.0.0.1:' + proxyPort + '/' + page);
            const body = await response.text();
            assert.equal(response.status, 200);
            assert.match(body, /città/);
            assert.match(body, /window\.top\.ripple/);
            assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(body));
            assert.equal(response.headers.get('transfer-encoding'), null);
        }
    } finally {
        await close(proxy);
        await close(upstream);
    }
});
