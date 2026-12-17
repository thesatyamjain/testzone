import net from 'node:net';
import { exec } from 'node:child_process';
import util from 'node:util';

const execAsync = util.promisify(exec);

const HIGH_PRIORITY_PATTERNS = [
  /Local:\s+https?:\/\/[^\s:]+:(\d{2,5})/i,
  /Network:\s+https?:\/\/[^\s:]+:(\d{2,5})/i,
  /ready\s+in\s+.*?\s+Local:\s+https?:\/\/[^\s:]+:(\d{2,5})/i,
  /running\s+(?:at|on)\s+https?:\/\/[^\s:]+:(\d{2,5})/i,
  /server\s+(?:is\s+)?running\s+(?:at|on)\s+(?:port\s+)?(?:https?:\/\/[^\s:]+:)?(\d{2,5})/i,
  /listening\s+(?:at|on)\s+(?:port\s+)?(?:https?:\/\/[^\s:]+:)?(\d{2,5})/i,
];

const GENERAL_PATTERNS = [
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})/i,
  /port\s*[:=]\s*(\d{2,5})/i,
  /started\s+server\s+on\s+.*?(\d{2,5})/i,
  /localhost:(\d{2,5})/i,
];

export function extractPortFromLogs(text) {
  const clean = text.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');

  for (const pattern of HIGH_PRIORITY_PATTERNS) {
    const match = clean.match(pattern);
    if (match?.[1]) {
      const port = parseInt(match[1], 10);
      if (port > 0 && port <= 65535) return port;
    }
  }

  if (/is in use, trying another one/i.test(clean)) {
    const afterMatch = clean.replace(/Port\s+\d+\s+is in use.*?(\r?\n|$)/i, '');
    for (const pattern of HIGH_PRIORITY_PATTERNS.concat(GENERAL_PATTERNS)) {
      const match = afterMatch.match(pattern);
      if (match?.[1]) {
        const port = parseInt(match[1], 10);
        if (port > 0 && port <= 65535) return port;
      }
    }
  }

  for (const pattern of GENERAL_PATTERNS) {
    const match = clean.match(pattern);
    if (match?.[1]) {
      const port = parseInt(match[1], 10);
      if (port > 0 && port <= 65535) return port;
    }
  }

  return null;
}

function probeSocket(port, host, timeoutMs = 200) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);

    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });

    socket.connect(port, host);
  });
}

export async function isPortOpen(port, preferredHost = null) {
  if (!port) return { open: false, host: 'localhost' };

  if (preferredHost) {
    const ok = await probeSocket(port, preferredHost);
    return { open: ok, host: preferredHost };
  }

  const targets = ['127.0.0.1', 'localhost', '::1'];
  const results = await Promise.all(
    targets.map(async (host) => ({ host, ok: await probeSocket(port, host) }))
  );
  const found = results.find((r) => r.ok);
  return found ? { open: true, host: found.host } : { open: false, host: 'localhost' };
}

export async function getProcessListeningPort(pid) {
  if (!pid) return null;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execAsync('netstat -ano -p tcp', {
        timeout: 2000,
        windowsHide: true,
      });
      const lines = stdout.split('\n');
      let pids = [String(pid)];

      try {
        const { stdout: psOut } = await execAsync(
          `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | Select-Object -ExpandProperty ProcessId"`,
          { timeout: 2000, windowsHide: true }
        );
        const childPids = psOut.split(/\s+/).filter((p) => /^\d+$/.test(p));
        pids = pids.concat(childPids);
      } catch {}

      for (const line of lines) {
        if (line.includes('LISTENING')) {
          const lineTrim = line.trim();
          const parts = lineTrim.split(/\s+/);
          const linePid = parts[parts.length - 1];
          if (pids.includes(linePid) && parts[1]) {
            const colonIdx = parts[1].lastIndexOf(':');
            if (colonIdx !== -1) {
              const port = parseInt(parts[1].substring(colonIdx + 1), 10);
              if (port > 0 && port < 65536) return port;
            }
          }
        }
      }
    } else {
      const { stdout } = await execAsync(`lsof -iTCP -sTCP:LISTEN -n -P -p ${pid}`, {
        timeout: 2000,
      });
      const match = stdout.match(/:(\d+)\s+\(LISTEN\)/);
      if (match?.[1]) {
        const port = parseInt(match[1], 10);
        if (port > 0 && port < 65536) return port;
      }
    }
  } catch {}
  return null;
}

export async function resolveListeningPort({
  pid,
  candidatePort,
  getDetectedPort,
  timeoutMs = 25000,
}) {
  const startTime = Date.now();
  const MIN_LOG_WAIT_MS = 2500;

  while (Date.now() - startTime < timeoutMs) {
    const elapsed = Date.now() - startTime;

    const logPort = getDetectedPort();
    if (logPort) {
      const probe = await isPortOpen(logPort);
      if (probe.open) return { port: logPort, host: probe.host };
    }

    if (pid) {
      const netstatPort = await getProcessListeningPort(pid);
      if (netstatPort) {
        const probe = await isPortOpen(netstatPort);
        if (probe.open) return { port: netstatPort, host: probe.host };
      }
    }

    if (elapsed > MIN_LOG_WAIT_MS && candidatePort) {
      const probe = await isPortOpen(candidatePort);
      if (probe.open) return { port: candidatePort, host: probe.host };
    }

    await new Promise((r) => setTimeout(r, 250));
  }

  const finalPort = getDetectedPort() || candidatePort || 3000;
  return { port: finalPort, host: 'localhost' };
}
