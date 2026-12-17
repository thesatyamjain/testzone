import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { detectProject } from './runner/detector.mjs';
import { extractPortFromLogs, resolveListeningPort } from './runner/port-sniffer.mjs';
import { generateSvgQR } from './runner/qr.mjs';
import { startStaticServer } from './runner/static-server.mjs';
import { createTunnel } from './runner/tunnel.mjs';

const MAX_LOGS = 500;

const state = {
  running: false,
  projectDir: null,
  stack: null,
  localUrl: null,
  port: null,
  tunnelUrl: null,
  qrSvg: null,
  logs: [],
  appProcess: null,
  staticServer: null,
  tunnelObj: null,
};

function writeJsonLine(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function emitEvent(event, data) {
  writeJsonLine({ event, data });
}

function appendLog(stream, text) {
  const clean = String(text || '').replace(/\r?\n$/, '');
  if (!clean) return;
  const entry = {
    timestamp: new Date().toISOString(),
    stream,
    text: clean,
  };
  state.logs.push(entry);
  if (state.logs.length > MAX_LOGS) {
    state.logs.shift();
  }
  emitEvent('log', entry);
}

function getStatus() {
  return {
    running: state.running,
    projectDir: state.projectDir,
    stack: state.stack,
    localUrl: state.localUrl,
    port: state.port,
    tunnelUrl: state.tunnelUrl,
    qrSvg: state.qrSvg,
    logs: state.logs,
  };
}

function killProcessTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('close', () => resolve());
      killer.on('error', () => resolve());
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
      resolve();
    }
  });
}

async function stopTunnel() {
  if (state.tunnelObj?.process) {
    const pid = state.tunnelObj.process.pid;
    try {
      state.tunnelObj.process.kill();
    } catch {}
    if (pid) await killProcessTree(pid);
    state.tunnelObj = null;
  }
  state.tunnelUrl = null;
  state.qrSvg = null;
}

async function stopProject(reason = 'stopped') {
  const wasRunning =
    state.running || Boolean(state.appProcess) || Boolean(state.staticServer) || Boolean(state.tunnelObj);

  await stopTunnel();

  if (state.staticServer) {
    await new Promise((resolve) => {
      try {
        state.staticServer.close(() => resolve());
      } catch {
        resolve();
      }
    });
    state.staticServer = null;
  }

  if (state.appProcess) {
    const proc = state.appProcess;
    state.appProcess = null;
    await killProcessTree(proc.pid);
  }

  state.running = false;
  state.localUrl = null;
  state.port = null;

  if (wasRunning) {
    appendLog('system', `Project stopped (${reason}).`);
    emitEvent('stopped', { reason });
  }

  return getStatus();
}

function runInstallCommand(command, cwd) {
  return new Promise((resolve, reject) => {
    const parts = command.split(' ');
    const proc = spawn(parts[0], parts.slice(1), {
      cwd,
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    proc.stdout.on('data', (d) => appendLog('stdout', d.toString()));
    proc.stderr.on('data', (d) => appendLog('stderr', d.toString()));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Dependency install failed with exit code ${code}`));
    });
    proc.on('error', reject);
  });
}

async function startTunnel({ port, provider = 'cloudflare' }) {
  if (!port || Number(port) <= 0) {
    throw new Error('Valid port is required to start tunnel');
  }
  await stopTunnel();

  const chosenProvider = provider === 'pinggy' ? 'pinggy' : 'cloudflare';
  const tunnelObj = await createTunnel(Number(port), chosenProvider, (msg) => {
    appendLog('system', `[tunnel] ${msg}`);
  });

  state.tunnelObj = tunnelObj;
  state.tunnelUrl = tunnelObj.url;
  state.qrSvg = await generateSvgQR(tunnelObj.url);

  const payload = {
    publicUrl: state.tunnelUrl,
    qrSvg: state.qrSvg,
    provider: tunnelObj.provider,
  };
  emitEvent('tunnel_ready', payload);
  return payload;
}

async function startProject({ projectDir, port, tunnelProvider = 'none' }) {
  if (!projectDir) {
    throw new Error('Missing required field: projectDir');
  }

  if (state.running || state.appProcess || state.staticServer) {
    await stopProject('restarting');
  }

  state.logs = [];
  state.projectDir = path.resolve(projectDir);
  state.tunnelUrl = null;
  state.qrSvg = null;

  const config = await detectProject(state.projectDir);
  state.stack = config.stack;
  appendLog('system', `Detected ${config.label} (${config.stack}) in ${state.projectDir}`);

  if (config.needsInstall && config.installCommand) {
    appendLog('system', `Installing dependencies via "${config.installCommand}"...`);
    await runInstallCommand(config.installCommand, config.cwd);
  }

  const targetPort = port ? Number(port) : config.defaultPort || 3000;

  if (config.isStatic) {
    const { server, port: actualPort } = await startStaticServer(
      state.projectDir,
      targetPort,
      (msg) => appendLog('system', msg)
    );
    state.staticServer = server;
    state.port = actualPort;
    state.localUrl = `http://localhost:${actualPort}`;
    state.running = true;
    emitEvent('port_detected', { port: actualPort, localUrl: state.localUrl });
  } else {
    const env = {
      ...process.env,
      ...config.env,
      PORT: String(targetPort),
      HOST: '0.0.0.0',
    };

    appendLog('system', `Spawning: ${config.command} ${config.args.join(' ')}`);

    const isWin = process.platform === 'win32';
    const proc = spawn(config.command, config.args, {
      cwd: config.cwd,
      env,
      shell: true,
      detached: !isWin,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    state.appProcess = proc;
    state.running = true;

    let detectedPortFromLogs = null;
    const handleOutput = (stream) => (chunk) => {
      const text = chunk.toString();
      appendLog(stream, text);
      const found = extractPortFromLogs(text);
      if (found) {
        detectedPortFromLogs = found;
      }
    };

    proc.stdout.on('data', handleOutput('stdout'));
    proc.stderr.on('data', handleOutput('stderr'));

    proc.on('exit', (code) => {
      if (state.appProcess === proc) {
        state.appProcess = null;
        state.running = false;
        state.localUrl = null;
        state.port = null;
        appendLog('system', `Process exited with code ${code}`);
        emitEvent('stopped', { reason: `exit:${code}` });
      }
    });

    proc.on('error', (err) => {
      appendLog('stderr', `Process error: ${err.message}`);
      emitEvent('error', { message: err.message });
    });

    const resolved = await resolveListeningPort({
      pid: proc.pid,
      candidatePort: targetPort,
      getDetectedPort: () => detectedPortFromLogs,
      timeoutMs: 25000,
    });

    state.port = resolved.port;
    state.localUrl = `http://localhost:${resolved.port}`;
    emitEvent('port_detected', { port: state.port, localUrl: state.localUrl });
  }

  if (tunnelProvider && tunnelProvider !== 'none') {
    try {
      await startTunnel({ port: state.port, provider: tunnelProvider });
    } catch (err) {
      appendLog('stderr', `Tunnel failed: ${err.message}`);
      emitEvent('error', { message: `Tunnel failed: ${err.message}` });
    }
  }

  return getStatus();
}

async function handleCommand(cmd) {
  const { action, payload = {} } = cmd || {};

  switch (action) {
    case 'detect_project': {
      if (!payload.projectDir) throw new Error('Missing required field: projectDir');
      const detected = await detectProject(payload.projectDir);
      return {
        stack: detected.stack,
        command: detected.command,
        args: detected.args,
        cwd: detected.cwd,
        label: detected.label,
        defaultPort: detected.defaultPort,
        isStatic: detected.isStatic,
        needsInstall: detected.needsInstall,
      };
    }

    case 'start_project':
      return await startProject(payload);

    case 'stop_project':
      return await stopProject('user_requested');

    case 'start_tunnel':
      return await startTunnel(payload);

    case 'stop_tunnel':
      await stopTunnel();
      return getStatus();

    case 'generate_qr': {
      if (!payload.url) throw new Error('Missing required field: url');
      const qrSvg = await generateSvgQR(payload.url);
      return { qrSvg };
    }

    case 'get_status':
      return getStatus();

    default:
      throw new Error(`Unknown action: ${action}`);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let cmd;
  try {
    cmd = JSON.parse(trimmed);
  } catch (err) {
    writeJsonLine({ id: null, ok: false, error: `Invalid JSON: ${err.message}` });
    return;
  }

  const id = cmd?.id ?? null;
  try {
    const data = await handleCommand(cmd);
    writeJsonLine({ id, ok: true, data });
  } catch (err) {
    const message = err?.message || String(err);
    emitEvent('error', { message });
    writeJsonLine({ id, ok: false, error: message });
  }
});

let shutdownPromise = null;
function shutdown() {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = stopProject('shutdown')
    .catch(() => {})
    .finally(() => {
      process.exit(0);
    });
  return shutdownPromise;
}

rl.on('close', shutdown);
process.stdin.on('end', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
