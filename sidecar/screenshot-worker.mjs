import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { chromium } from 'playwright';

let browserInstance = null;
let browserLaunchPromise = null;

async function getBrowser() {
  if (browserInstance) {
    if (browserInstance.isConnected()) {
      return browserInstance;
    }
    browserInstance = null;
  }
  if (!browserLaunchPromise) {
    browserLaunchPromise = chromium
      .launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu-sandbox',
        ],
      })
      .then((browser) => {
        browserInstance = browser;
        browser.on('disconnected', () => {
          if (browserInstance === browser) {
            browserInstance = null;
          }
        });
        browserLaunchPromise = null;
        return browser;
      })
      .catch((err) => {
        browserLaunchPromise = null;
        throw err;
      });
  }
  return browserLaunchPromise;
}

function validateHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Missing required field: url');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}"; only http: and https: are allowed`
    );
  }
  return parsed.toString();
}

function slugify(str) {
  return String(str || 'device')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'device';
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function readPngDimensions(buffer) {
  // PNG IHDR chunk starts at byte 16 (width: 4 bytes BE, height: 4 bytes BE)
  if (buffer.length >= 24 && buffer[0] === 0x89 && buffer[1] === 0x50) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  return null;
}

async function navigateWithFallback(page, url) {
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
  } catch (err) {
    // If networkidle timed out, ensure at least load state + short settle
    if (String(err?.message || '').includes('Timeout')) {
      await page.waitForLoadState('load', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(400);
    } else {
      throw err;
    }
  }
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(100);
}

async function captureWebpViaCdp(context, page, fullPage) {
  const cdp = await context.newCDPSession(page);
  try {
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'webp',
      quality: 92,
      captureBeyondViewport: Boolean(fullPage),
    });
    return Buffer.from(data, 'base64');
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function compositeWithBezel(browser, rawPngBuffer, device, format) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });

  try {
    const base64Png = rawPngBuffer.toString('base64');
    const dataUrl = `data:image/png;base64,${base64Png}`;
    const category = device?.category || 'desktop';

    const result = await page.evaluate(
      async ({ dataUrl, category, format }) => {
        const img = new Image();
        img.src = dataUrl;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Failed to decode screenshot for bezel compositing'));
        });

        // Cap dimensions to keep canvas within safe Chromium limits
        const MAX_DIM = 4096;
        let screenW = img.naturalWidth;
        let screenH = img.naturalHeight;
        const maxScreenW = MAX_DIM - 320;
        const maxScreenH = MAX_DIM - 420;
        const scale = Math.min(1, maxScreenW / screenW, maxScreenH / screenH);
        screenW = Math.round(screenW * scale);
        screenH = Math.round(screenH * scale);

        const isPhone = category === 'mobile' || category === 'phone';
        const isTablet = category === 'tablet';
        const isLaptop = category === 'laptop';

        const bezelTop = isPhone ? 48 : isTablet ? 40 : isLaptop ? 34 : 26;
        const bezelSide = isPhone ? 24 : isTablet ? 36 : isLaptop ? 28 : 24;
        const bezelBottom = isPhone ? 48 : isTablet ? 40 : isLaptop ? 34 : 46;
        const extraBottom = isLaptop ? 34 : !isPhone && !isTablet ? 96 : 0;
        const extraSide = isLaptop ? Math.round(screenW * 0.08) : 0;

        const padX = Math.max(48, Math.round(screenW * 0.05));
        const padY = Math.max(48, Math.round(screenH * 0.05));

        const bodyW = screenW + bezelSide * 2;
        const bodyH = screenH + bezelTop + bezelBottom;

        const canvasW = bodyW + extraSide * 2 + padX * 2;
        const canvasH = bodyH + extraBottom + padY * 2;

        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');

        // Studio backdrop
        const bgGrad = ctx.createRadialGradient(
          canvasW * 0.5,
          canvasH * 0.35,
          40,
          canvasW * 0.5,
          canvasH * 0.5,
          Math.max(canvasW, canvasH) * 0.75
        );
        bgGrad.addColorStop(0, '#1A1E26');
        bgGrad.addColorStop(1, '#0D0F12');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, canvasW, canvasH);

        const bodyX = padX + extraSide;
        const bodyY = padY;
        const outerRadius = isPhone ? 56 : isTablet ? 38 : isLaptop ? 22 : 16;
        const screenRadius = isPhone ? 40 : isTablet ? 22 : isLaptop ? 10 : 6;

        function roundRectPath(x, y, w, h, r) {
          const rad = Math.min(r, w / 2, h / 2);
          ctx.beginPath();
          ctx.moveTo(x + rad, y);
          ctx.arcTo(x + w, y, x + w, y + h, rad);
          ctx.arcTo(x + w, y + h, x, y + h, rad);
          ctx.arcTo(x, y + h, x, y, rad);
          ctx.arcTo(x, y, x + w, y, rad);
          ctx.closePath();
        }

        // Desktop stand (drawn behind monitor body)
        if (!isPhone && !isTablet && !isLaptop) {
          const neckW = Math.round(bodyW * 0.12);
          const neckH = 72;
          const neckX = bodyX + (bodyW - neckW) / 2;
          const neckY = bodyY + bodyH - 4;

          const neckGrad = ctx.createLinearGradient(neckX, neckY, neckX + neckW, neckY);
          neckGrad.addColorStop(0, '#272C36');
          neckGrad.addColorStop(0.5, '#3E4654');
          neckGrad.addColorStop(1, '#232830');
          ctx.fillStyle = neckGrad;
          ctx.fillRect(neckX, neckY, neckW, neckH);

          const baseW = Math.round(bodyW * 0.34);
          const baseH = 14;
          const baseX = bodyX + (bodyW - baseW) / 2;
          const baseY = neckY + neckH - 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 10;
          roundRectPath(baseX, baseY, baseW, baseH, 7);
          ctx.fillStyle = '#323846';
          ctx.fill();
          ctx.restore();
        }

        // Outer hardware chassis with studio drop shadow
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 54;
        ctx.shadowOffsetY = 24;
        roundRectPath(bodyX, bodyY, bodyW, bodyH, outerRadius);
        ctx.fillStyle = '#14171D';
        ctx.fill();
        ctx.restore();

        // Anodized metallic rim
        roundRectPath(bodyX, bodyY, bodyW, bodyH, outerRadius);
        const rimGrad = ctx.createLinearGradient(bodyX, bodyY, bodyX + bodyW, bodyY + bodyH);
        rimGrad.addColorStop(0, '#4B5565');
        rimGrad.addColorStop(0.5, '#2A303C');
        rimGrad.addColorStop(1, '#3B4352');
        ctx.lineWidth = 4;
        ctx.strokeStyle = rimGrad;
        ctx.stroke();

        // Inner bezel surface
        roundRectPath(bodyX + 3, bodyY + 3, bodyW - 6, bodyH - 6, Math.max(4, outerRadius - 3));
        ctx.fillStyle = '#090B0E';
        ctx.fill();

        // Screen content clipped to rounded corners
        const screenX = bodyX + bezelSide;
        const screenY = bodyY + bezelTop;
        ctx.save();
        roundRectPath(screenX, screenY, screenW, screenH, screenRadius);
        ctx.clip();
        ctx.drawImage(img, screenX, screenY, screenW, screenH);
        ctx.restore();

        // Subtle inner screen border
        roundRectPath(screenX, screenY, screenW, screenH, screenRadius);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.stroke();

        // Hardware details: Dynamic Island / webcam / chin
        if (isPhone) {
          const pillW = Math.min(126, Math.round(screenW * 0.3));
          const pillH = 24;
          const pillX = bodyX + (bodyW - pillW) / 2;
          const pillY = bodyY + 14;
          roundRectPath(pillX, pillY, pillW, pillH, pillH / 2);
          ctx.fillStyle = '#050608';
          ctx.fill();
        } else if (isTablet || isLaptop) {
          const camX = bodyX + bodyW / 2;
          const camY = bodyY + bezelTop / 2;
          ctx.beginPath();
          ctx.arc(camX, camY, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#1E2430';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(camX, camY, 2, 0, Math.PI * 2);
          ctx.fillStyle = '#38BDF8';
          ctx.globalAlpha = 0.35;
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // Laptop bottom deck
        if (isLaptop) {
          const deckW = bodyW + extraSide * 2;
          const deckH = 26;
          const deckX = padX;
          const deckY = bodyY + bodyH - 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
          ctx.shadowBlur = 32;
          ctx.shadowOffsetY = 14;
          roundRectPath(deckX, deckY, deckW, deckH, 12);
          const deckGrad = ctx.createLinearGradient(deckX, deckY, deckX, deckY + deckH);
          deckGrad.addColorStop(0, '#464F5E');
          deckGrad.addColorStop(0.4, '#2E3440');
          deckGrad.addColorStop(1, '#1B1F27');
          ctx.fillStyle = deckGrad;
          ctx.fill();
          ctx.restore();

          // Thumb notch
          const notchW = Math.round(deckW * 0.14);
          const notchH = 7;
          roundRectPath(deckX + (deckW - notchW) / 2, deckY, notchW, notchH, 4);
          ctx.fillStyle = '#181C24';
          ctx.fill();
        }

        const mime = format === 'webp' ? 'image/webp' : 'image/png';
        const dataOut = canvas.toDataURL(mime, 0.92);
        return {
          dataUrl: dataOut,
          width: canvasW,
          height: canvasH,
        };
      },
      { dataUrl, category, format }
    );

    const commaIdx = result.dataUrl.indexOf(',');
    const outBuffer = Buffer.from(result.dataUrl.slice(commaIdx + 1), 'base64');
    return { buffer: outBuffer, width: result.width, height: result.height };
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureDevice(browser, payload, targetDir, filePrefix) {
  const {
    url: rawUrl,
    mode = 'viewport',
    format = 'png',
    bezel = false,
    colorScheme = 'dark',
    device,
  } = payload;

  const url = validateHttpUrl(rawUrl);
  if (!device || !device.width || !device.height) {
    throw new Error('Missing required device dimensions');
  }

  const width = Number(device.width);
  const height = Number(device.height);
  const dpr = Number(device.dpr) || 1;
  const category = device.category || 'desktop';
  const isFullPage = mode === 'full_page';
  const ext = format === 'webp' ? 'webp' : 'png';

  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    userAgent: device.userAgent || undefined,
    hasTouch: Boolean(device.hasTouch),
    isMobile: category !== 'desktop',
    colorScheme: colorScheme === 'light' ? 'light' : 'dark',
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await navigateWithFallback(page, url);

    let outBuffer;
    let outWidth = Math.round(width * dpr);
    let outHeight = Math.round(height * dpr);

    if (bezel) {
      const rawPng = await page.screenshot({
        fullPage: isFullPage,
        type: 'png',
      });
      const composited = await compositeWithBezel(browser, rawPng, device, ext);
      outBuffer = composited.buffer;
      outWidth = composited.width;
      outHeight = composited.height;
    } else if (ext === 'webp') {
      outBuffer = await captureWebpViaCdp(context, page, isFullPage);
      if (isFullPage) {
        const scrollDims = await page.evaluate(() => ({
          w: document.documentElement.scrollWidth,
          h: document.documentElement.scrollHeight,
        }));
        outWidth = Math.round(Math.max(width, scrollDims.w) * dpr);
        outHeight = Math.round(Math.max(height, scrollDims.h) * dpr);
      }
    } else {
      outBuffer = await page.screenshot({
        fullPage: isFullPage,
        type: 'png',
      });
      const dims = readPngDimensions(outBuffer);
      if (dims) {
        outWidth = dims.width;
        outHeight = dims.height;
      }
    }

    const fileName = `${filePrefix}.${ext}`;
    const filePath = path.join(targetDir, fileName);
    await fs.writeFile(filePath, outBuffer);

    return {
      deviceName: device.name || device.id || 'Device',
      width: outWidth,
      height: outHeight,
      path: filePath,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function handleCommand(cmd) {
  const { id = null, action, payload = {} } = cmd || {};

  if (action === 'ping') {
    return { id, ok: true, files: [] };
  }

  if (action === 'capture_single') {
    validateHttpUrl(payload.url);
    const outputDir = payload.outputDir;
    if (!outputDir) throw new Error('Missing required field: outputDir');
    await fs.mkdir(outputDir, { recursive: true });

    const browser = await getBrowser();
    const slug = slugify(payload.device?.name || payload.device?.id);
    const stamp = formatTimestamp();
    const filePrefix = `${slug}-${stamp}`;

    const file = await captureDevice(browser, payload, outputDir, filePrefix);
    return { id, ok: true, files: [file] };
  }

  if (action === 'capture_batch') {
    validateHttpUrl(payload.url);
    const { outputDir, devices } = payload;
    if (!outputDir) throw new Error('Missing required field: outputDir');
    if (!Array.isArray(devices) || devices.length === 0) {
      throw new Error('capture_batch requires a non-empty devices array');
    }

    const batchDir = path.join(outputDir, `batch-${formatTimestamp()}`);
    await fs.mkdir(batchDir, { recursive: true });

    const browser = await getBrowser();
    const files = [];
    for (let i = 0; i < devices.length; i++) {
      const device = devices[i];
      const slug = slugify(device?.name || device?.id || `device-${i + 1}`);
      const filePrefix = `${String(i + 1).padStart(2, '0')}-${slug}`;
      const file = await captureDevice(
        browser,
        { ...payload, device },
        batchDir,
        filePrefix
      );
      files.push(file);
    }

    return { id, ok: true, files };
  }

  throw new Error(`Unknown action: ${action}`);
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

// Process commands sequentially so responses never interleave on stdout
let queue = Promise.resolve();

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  queue = queue.then(async () => {
    let cmd;
    try {
      cmd = JSON.parse(trimmed);
    } catch (err) {
      process.stdout.write(
        JSON.stringify({ id: null, ok: false, error: `Invalid JSON: ${err.message}` }) + '\n'
      );
      return;
    }

    try {
      const response = await handleCommand(cmd);
      process.stdout.write(JSON.stringify(response) + '\n');
    } catch (err) {
      process.stdout.write(
        JSON.stringify({
          id: cmd?.id ?? null,
          ok: false,
          error: err?.message || String(err),
        }) + '\n'
      );
    }
  });
});

let shutdownPromise = null;

function shutdown(immediate = false) {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    if (!immediate) {
      await queue.catch(() => {});
    }
    if (browserInstance) {
      const b = browserInstance;
      browserInstance = null;
      await b.close().catch(() => {});
    }
    process.exit(0);
  })();
  return shutdownPromise;
}

rl.on('close', () => {
  shutdown(false);
});

process.stdin.on('end', () => {
  shutdown(false);
});

process.on('SIGINT', () => {
  shutdown(true);
});

process.on('SIGTERM', () => {
  shutdown(true);
});
