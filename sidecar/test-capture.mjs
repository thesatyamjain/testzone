import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isPng(buf) {
  return (
    buf.length > 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isWebp(buf) {
  return (
    buf.length > 16 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

async function startTestServer() {
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>ViewportLab Test</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0;
      font-family: system-ui, sans-serif;
      background: #0d0f12;
      color: #f1f5f9;
      min-height: 2200px;
      padding: 32px;
    }
    @media (prefers-color-scheme: light) {
      body { background: #f8fafc; color: #0f172a; }
    }
    .card {
      border: 1px solid #38bdf8;
      border-radius: 12px;
      padding: 24px;
      margin-bottom: 600px;
    }
  </style>
</head>
<body>
  <div class="card"><h1>ViewportLab Sidecar Test</h1><p>Top section</p></div>
  <div class="card"><h2>Middle section</h2></div>
  <div class="card"><h2>Bottom section</h2></div>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, url: `http://127.0.0.1:${addr.port}` };
}

async function run() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'viewportlab-test-'));
  const { server, url } = await startTestServer();

  const worker = spawn(process.execPath, [path.join(__dirname, 'screenshot-worker.mjs')], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });

  const rl = readline.createInterface({ input: worker.stdout, crlfDelay: Infinity });
  const pending = new Map();

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    const resolver = pending.get(msg.id);
    if (resolver) {
      pending.delete(msg.id);
      resolver(msg);
    }
  });

  let nextId = 1;
  function send(action, payload = {}) {
    const id = String(nextId++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${action} (id=${id})`));
      }, 60000);

      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });

      worker.stdin.write(JSON.stringify({ id, action, payload }) + '\n');
    });
  }

  const iphone = {
    id: 'iphone-16-pro',
    name: 'iPhone 16 Pro',
    category: 'mobile',
    width: 393,
    height: 852,
    dpr: 3,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    hasTouch: true,
  };

  const ipad = {
    id: 'ipad-pro-11',
    name: 'iPad Pro 11',
    category: 'tablet',
    width: 834,
    height: 1194,
    dpr: 2,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)',
    hasTouch: true,
  };

  const desktop = {
    id: 'desktop-1080p',
    name: 'Desktop 1080p',
    category: 'desktop',
    width: 1920,
    height: 1080,
    dpr: 1,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    hasTouch: false,
  };

  try {
    // 1. Ping
    const pingRes = await send('ping');
    assert.equal(pingRes.ok, true, `ping failed: ${pingRes.error}`);
    assert.deepEqual(pingRes.files, []);
    console.log('PASS: ping');

    // 2. Single viewport PNG
    const singlePngRes = await send('capture_single', {
      url,
      mode: 'viewport',
      format: 'png',
      bezel: false,
      colorScheme: 'dark',
      outputDir: tempDir,
      device: iphone,
    });
    assert.equal(singlePngRes.ok, true, `capture_single PNG failed: ${singlePngRes.error}`);
    assert.equal(singlePngRes.files.length, 1);
    const pngBuf = await fs.readFile(singlePngRes.files[0].path);
    assert.ok(pngBuf.length > 0, 'PNG file is empty');
    assert.ok(isPng(pngBuf), 'Invalid PNG magic bytes');
    console.log(`PASS: single PNG (${pngBuf.length} bytes, ${singlePngRes.files[0].width}x${singlePngRes.files[0].height})`);

    // 3. Full-page WebP
    const fullWebpRes = await send('capture_single', {
      url,
      mode: 'full_page',
      format: 'webp',
      bezel: false,
      colorScheme: 'light',
      outputDir: tempDir,
      device: desktop,
    });
    assert.equal(fullWebpRes.ok, true, `capture_single WebP failed: ${fullWebpRes.error}`);
    assert.equal(fullWebpRes.files.length, 1);
    const webpBuf = await fs.readFile(fullWebpRes.files[0].path);
    assert.ok(webpBuf.length > 0, 'WebP file is empty');
    assert.ok(isWebp(webpBuf), 'Invalid RIFF/WEBP magic bytes');
    assert.ok(fullWebpRes.files[0].height >= 2200, 'Full-page WebP height should be >= 2200');
    console.log(`PASS: full-page WebP (${webpBuf.length} bytes, ${fullWebpRes.files[0].width}x${fullWebpRes.files[0].height})`);

    // 4. Bezel PNG
    const bezelPngRes = await send('capture_single', {
      url,
      mode: 'viewport',
      format: 'png',
      bezel: true,
      colorScheme: 'dark',
      outputDir: tempDir,
      device: iphone,
    });
    assert.equal(bezelPngRes.ok, true, `bezel PNG failed: ${bezelPngRes.error}`);
    assert.equal(bezelPngRes.files.length, 1);
    const bezelBuf = await fs.readFile(bezelPngRes.files[0].path);
    assert.ok(bezelBuf.length > 0, 'Bezel PNG file is empty');
    assert.ok(isPng(bezelBuf), 'Invalid bezel PNG magic bytes');
    assert.ok(bezelPngRes.files[0].width > iphone.width * iphone.dpr, 'Bezel image should be wider than raw viewport');
    console.log(`PASS: bezel PNG (${bezelBuf.length} bytes, ${bezelPngRes.files[0].width}x${bezelPngRes.files[0].height})`);

    // 5. Batch capture
    const batchRes = await send('capture_batch', {
      url,
      format: 'webp',
      bezel: false,
      colorScheme: 'dark',
      outputDir: tempDir,
      devices: [iphone, ipad, desktop],
    });
    assert.equal(batchRes.ok, true, `capture_batch failed: ${batchRes.error}`);
    assert.equal(batchRes.files.length, 3);
    for (const f of batchRes.files) {
      assert.match(path.basename(path.dirname(f.path)), /^batch-\d{8}-\d{6}$/);
      const buf = await fs.readFile(f.path);
      assert.ok(buf.length > 0, `Batch file empty: ${f.path}`);
      assert.ok(isWebp(buf), `Invalid batch WebP magic bytes: ${f.path}`);
    }
    console.log(`PASS: capture_batch (${batchRes.files.length} files)`);

    // 6. Invalid-protocol URL rejection
    for (const badUrl of ['file:///C:/Windows/System32/drivers/etc/hosts', 'javascript:alert(1)']) {
      const badRes = await send('capture_single', {
        url: badUrl,
        mode: 'viewport',
        format: 'png',
        bezel: false,
        colorScheme: 'dark',
        outputDir: tempDir,
        device: iphone,
      });
      assert.equal(badRes.ok, false, `Expected rejection for ${badUrl}`);
      assert.match(badRes.error, /http:|https:/i);
    }
    console.log('PASS: invalid-protocol URL rejection');

    // 7. Clean stdin-EOF exit
    const exitPromise = new Promise((resolve) =>
      worker.once('exit', (code, signal) => resolve({ code, signal }))
    );
    worker.stdin.end();
    const { code, signal } = await exitPromise;
    assert.equal(code, 0, `Expected clean exit code 0 on stdin EOF, got ${code} (signal=${signal})`);
    console.log('PASS: clean stdin-EOF exit (code 0)');

    console.log('ALL SIDECAR TESTS PASSED');
  } finally {
    if (worker.exitCode === null && worker.signalCode === null) {
      worker.stdin.end();
      await new Promise((resolve) => worker.once('exit', resolve));
    }
    server.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
