import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function run() {
  const tempProjectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'viewportlab-runner-test-'));
  await fs.writeFile(
    path.join(tempProjectDir, 'index.html'),
    '<!doctype html><html><body><h1>Runner Test</h1></body></html>',
    'utf8'
  );

  const worker = spawn(process.execPath, [path.join(__dirname, 'runner-worker.mjs')], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });

  const rl = readline.createInterface({ input: worker.stdout, crlfDelay: Infinity });
  const pending = new Map();
  const events = [];

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    if (msg.event) {
      events.push(msg);
      return;
    }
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
      }, 20000);

      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });

      worker.stdin.write(JSON.stringify({ id, action, payload }) + '\n');
    });
  }

  try {
    // 1. detect_project
    const detectRes = await send('detect_project', { projectDir: tempProjectDir });
    assert.equal(detectRes.ok, true, `detect_project failed: ${detectRes.error}`);
    assert.equal(detectRes.data.stack, 'Static HTML');
    assert.equal(detectRes.data.command, 'internal:static');
    assert.ok(Array.isArray(detectRes.data.args));
    assert.equal(detectRes.data.cwd, path.resolve(tempProjectDir));
    assert.ok(detectRes.data.label);
    console.log(`PASS: detect_project (${detectRes.data.stack} / ${detectRes.data.label})`);

    // 2. start_project (static HTML) + port_detected + HTTP 200
    const startRes = await send('start_project', {
      projectDir: tempProjectDir,
      port: 0,
      tunnelProvider: 'none',
    });
    assert.equal(startRes.ok, true, `start_project failed: ${startRes.error}`);
    assert.equal(startRes.data.running, true);
    assert.ok(startRes.data.port > 0, 'Expected valid listening port');
    assert.equal(startRes.data.localUrl, `http://localhost:${startRes.data.port}`);

    const portEvent = events.find((e) => e.event === 'port_detected');
    assert.ok(portEvent, 'Expected port_detected event');
    assert.equal(portEvent.data.port, startRes.data.port);
    assert.equal(portEvent.data.localUrl, startRes.data.localUrl);

    const httpRes = await fetch(startRes.data.localUrl);
    assert.equal(httpRes.status, 200, `Expected HTTP 200, got ${httpRes.status}`);
    const body = await httpRes.text();
    assert.match(body, /Runner Test/);
    console.log(`PASS: start_project (${startRes.data.localUrl} -> HTTP 200)`);

    // 3. get_status
    const statusRes = await send('get_status');
    assert.equal(statusRes.ok, true);
    assert.equal(statusRes.data.running, true);
    assert.equal(statusRes.data.port, startRes.data.port);
    assert.ok(Array.isArray(statusRes.data.logs));
    console.log('PASS: get_status');

    // 4. generate_qr
    const qrRes = await send('generate_qr', { url: startRes.data.localUrl });
    assert.equal(qrRes.ok, true, `generate_qr failed: ${qrRes.error}`);
    assert.match(qrRes.data.qrSvg, /<svg/i);
    console.log(`PASS: generate_qr (${qrRes.data.qrSvg.length} chars)`);

    // 5. stop_project
    const stopRes = await send('stop_project');
    assert.equal(stopRes.ok, true, `stop_project failed: ${stopRes.error}`);
    assert.equal(stopRes.data.running, false);
    assert.equal(stopRes.data.port, null);
    const stoppedEvent = events.find((e) => e.event === 'stopped');
    assert.ok(stoppedEvent, 'Expected stopped event');
    console.log('PASS: stop_project');

    // 6. Clean stdin-EOF exit
    const exitPromise = new Promise((resolve) =>
      worker.once('exit', (code, signal) => resolve({ code, signal }))
    );
    worker.stdin.end();
    const { code, signal } = await exitPromise;
    assert.equal(code, 0, `Expected clean exit code 0, got ${code} (signal=${signal})`);
    console.log('PASS: clean stdin-EOF exit (code 0)');

    console.log('ALL RUNNER TESTS PASSED');
  } finally {
    if (worker.exitCode === null && worker.signalCode === null) {
      worker.stdin.end();
      await new Promise((resolve) => worker.once('exit', resolve));
    }
    await fs.rm(tempProjectDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('RUNNER TEST FAILED:', err);
  process.exit(1);
});
