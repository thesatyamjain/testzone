import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const binaryAvailabilityCache = new Map();

export function isBinaryAvailable(name) {
  if (!name) return false;
  if (binaryAvailabilityCache.has(name)) {
    return binaryAvailabilityCache.get(name);
  }
  try {
    const cmd = process.platform === 'win32' ? `where.exe ${name}` : `which ${name}`;
    execSync(cmd, { stdio: 'ignore', windowsHide: true });
    binaryAvailabilityCache.set(name, true);
    return true;
  } catch {
    binaryAvailabilityCache.set(name, false);
    return false;
  }
}

export async function detectProject(projectDir, options = {}) {
  const resolvedDir = path.resolve(projectDir);

  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Directory does not exist: ${resolvedDir}`);
  }
  const stat = fs.statSync(resolvedDir);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolvedDir}`);
  }

  const files = fs.readdirSync(resolvedDir);
  const fileSet = new Set(files);

  // 1. Docker Compose
  if (
    fileSet.has('docker-compose.yml') ||
    fileSet.has('docker-compose.yaml') ||
    fileSet.has('compose.yaml') ||
    fileSet.has('compose.yml')
  ) {
    const composeFile = fileSet.has('compose.yaml')
      ? 'compose.yaml'
      : fileSet.has('compose.yml')
        ? 'compose.yml'
        : fileSet.has('docker-compose.yml')
          ? 'docker-compose.yml'
          : 'docker-compose.yaml';

    let estimatedPort = 8080;
    try {
      const content = fs.readFileSync(path.join(resolvedDir, composeFile), 'utf8');
      const portMatch = content.match(/["']?(\d{2,5}):\d{2,5}["']?/);
      if (portMatch) estimatedPort = parseInt(portMatch[1], 10);
    } catch {}

    return {
      stack: 'Docker Compose',
      label: 'Docker Compose',
      command: 'docker',
      args: ['compose', '-f', composeFile, 'up'],
      cwd: resolvedDir,
      defaultPort: estimatedPort,
      isStatic: false,
      needsInstall: false,
      env: {},
    };
  }

  // 2. Node.js Ecosystem
  if (fileSet.has('package.json')) {
    let pkg = {};
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(resolvedDir, 'package.json'), 'utf8'));
    } catch {
      pkg = {};
    }

    const scripts = pkg.scripts || {};
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

    let pkgManager =
      options.packageManager && options.packageManager !== 'auto' ? options.packageManager : null;

    if (!pkgManager) {
      if (pkg.packageManager) {
        if (pkg.packageManager.startsWith('pnpm')) pkgManager = 'pnpm';
        else if (pkg.packageManager.startsWith('yarn')) pkgManager = 'yarn';
        else if (pkg.packageManager.startsWith('bun')) pkgManager = 'bun';
        else if (pkg.packageManager.startsWith('npm')) pkgManager = 'npm';
      }

      if (!pkgManager) {
        const lockCandidates = [];
        const checkLock = (file, pm) => {
          if (fileSet.has(file)) {
            let mtime = 0;
            try {
              mtime = fs.statSync(path.join(resolvedDir, file)).mtimeMs;
            } catch {}
            lockCandidates.push({ pm, mtime });
          }
        };
        checkLock('pnpm-lock.yaml', 'pnpm');
        checkLock('package-lock.json', 'npm');
        checkLock('yarn.lock', 'yarn');
        checkLock('bun.lockb', 'bun');
        checkLock('bun.lock', 'bun');

        if (lockCandidates.length > 0) {
          lockCandidates.sort((a, b) => b.mtime - a.mtime);
          pkgManager = lockCandidates[0].pm;
        } else {
          pkgManager = 'npm';
        }
      }
    }

    if (pkgManager !== 'npm' && !isBinaryAvailable(pkgManager)) {
      pkgManager = 'npm';
    }

    let framework = 'Node.js';
    let defaultPort = 3000;

    if (deps['next']) {
      framework = 'Next.js';
      defaultPort = 3000;
    } else if (deps['vite']) {
      framework = 'Vite';
      defaultPort = 5173;
      for (const vf of ['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'vite.config.cjs']) {
        if (fileSet.has(vf)) {
          try {
            const vContent = fs.readFileSync(path.join(resolvedDir, vf), 'utf8');
            const portMatch = vContent.match(/port\s*:\s*(\d{2,5})/);
            if (portMatch?.[1]) {
              defaultPort = parseInt(portMatch[1], 10);
              break;
            }
          } catch {}
        }
      }
    } else if (deps['@angular/core']) {
      framework = 'Angular';
      defaultPort = 4200;
    } else if (deps['@remix-run/react'] || deps['remix']) {
      framework = 'Remix';
      defaultPort = 3000;
    } else if (deps['nuxt'] || deps['nuxt3']) {
      framework = 'Nuxt';
      defaultPort = 3000;
    } else if (deps['astro']) {
      framework = 'Astro';
      defaultPort = 4321;
    } else if (deps['@sveltejs/kit']) {
      framework = 'SvelteKit';
      defaultPort = 5173;
    } else if (deps['gatsby']) {
      framework = 'Gatsby';
      defaultPort = 8000;
    } else if (deps['express']) {
      framework = 'Express';
      defaultPort = 3000;
    } else if (deps['@nestjs/core']) {
      framework = 'NestJS';
      defaultPort = 3000;
    } else if (deps['fastify']) {
      framework = 'Fastify';
      defaultPort = 3000;
    } else if (deps['react-scripts']) {
      framework = 'Create React App';
      defaultPort = 3000;
    }

    let selectedScript = null;
    if (scripts['dev']) selectedScript = 'dev';
    else if (scripts['start']) selectedScript = 'start';
    else if (scripts['serve']) selectedScript = 'serve';
    else if (scripts['preview']) selectedScript = 'preview';

    if (selectedScript && scripts[selectedScript]) {
      const portFlag = scripts[selectedScript].match(/(?:--port|-p)\s+(\d{2,5})/);
      if (portFlag?.[1]) {
        defaultPort = parseInt(portFlag[1], 10);
      }
    }

    let command = pkgManager;
    let args = selectedScript ? ['run', selectedScript] : ['start'];

    if (!selectedScript && !scripts['start']) {
      if (fileSet.has('server.js')) {
        command = 'node';
        args = ['server.js'];
      } else if (fileSet.has('index.js')) {
        command = 'node';
        args = ['index.js'];
      } else if (fileSet.has('app.js')) {
        command = 'node';
        args = ['app.js'];
      }
    }

    return {
      stack: framework,
      label: `Node.js (${framework})`,
      command,
      args,
      cwd: resolvedDir,
      defaultPort,
      isStatic: false,
      needsInstall: !fileSet.has('node_modules'),
      installCommand: `${pkgManager} install`,
      env: { PORT: String(defaultPort), HOST: '0.0.0.0' },
    };
  }

  // 3. Python Ecosystem
  const isPython =
    fileSet.has('requirements.txt') ||
    fileSet.has('pyproject.toml') ||
    fileSet.has('Pipfile') ||
    fileSet.has('manage.py') ||
    fileSet.has('app.py') ||
    fileSet.has('main.py') ||
    fileSet.has('wsgi.py');

  if (isPython) {
    let framework = 'Python';
    let command = process.platform === 'win32' ? 'py' : 'python3';

    for (const venv of ['.venv', 'venv', 'env']) {
      const venvBin =
        process.platform === 'win32'
          ? path.join(resolvedDir, venv, 'Scripts', 'python.exe')
          : path.join(resolvedDir, venv, 'bin', 'python');
      if (fs.existsSync(venvBin)) {
        command = venvBin;
        break;
      }
    }

    let args = [];
    let defaultPort = 8000;

    if (fileSet.has('manage.py')) {
      framework = 'Django';
      args = ['manage.py', 'runserver', '0.0.0.0:8000'];
      defaultPort = 8000;
    } else if (fileSet.has('main.py') || fileSet.has('app.py')) {
      const entryFile = fileSet.has('main.py') ? 'main.py' : 'app.py';
      const fileContent = fs.readFileSync(path.join(resolvedDir, entryFile), 'utf8');

      if (fileContent.includes('FastAPI') || fileContent.includes('fastapi')) {
        framework = 'FastAPI';
        const modName = entryFile.replace('.py', '');
        args = ['-m', 'uvicorn', `${modName}:app`, '--host', '0.0.0.0', '--port', '8000', '--reload'];
        defaultPort = 8000;
      } else if (fileContent.includes('Flask') || fileContent.includes('flask')) {
        framework = 'Flask';
        args = ['-m', 'flask', 'run', '--host', '0.0.0.0', '--port', '5000'];
        defaultPort = 5000;
      } else if (fileContent.includes('streamlit') || fileContent.includes('Streamlit')) {
        framework = 'Streamlit';
        args = ['-m', 'streamlit', 'run', entryFile, '--server.port', '8501', '--server.address', '0.0.0.0'];
        defaultPort = 8501;
      } else if (fileContent.includes('gradio') || fileContent.includes('Gradio')) {
        framework = 'Gradio';
        args = [entryFile];
        defaultPort = 7860;
      } else {
        framework = 'Python';
        args = [entryFile];
        defaultPort = 8000;
      }
    } else {
      args = ['-m', 'http.server', '8000', '--bind', '0.0.0.0'];
    }

    return {
      stack: framework,
      label: `Python (${framework})`,
      command,
      args,
      cwd: resolvedDir,
      defaultPort,
      isStatic: false,
      needsInstall: false,
      env: { PORT: String(defaultPort), HOST: '0.0.0.0', PYTHONUNBUFFERED: '1' },
    };
  }

  // 4. Go
  if (fileSet.has('go.mod') || fileSet.has('main.go')) {
    return {
      stack: 'Go',
      label: 'Go Application',
      command: 'go',
      args: ['run', '.'],
      cwd: resolvedDir,
      defaultPort: 8080,
      isStatic: false,
      needsInstall: false,
      env: { PORT: '8080' },
    };
  }

  // 5. Rust
  if (fileSet.has('Cargo.toml')) {
    return {
      stack: 'Rust',
      label: 'Rust (Cargo)',
      command: 'cargo',
      args: ['run'],
      cwd: resolvedDir,
      defaultPort: 8080,
      isStatic: false,
      needsInstall: false,
      env: { PORT: '8080' },
    };
  }

  // 6. PHP
  if (fileSet.has('artisan')) {
    return {
      stack: 'Laravel',
      label: 'PHP Laravel',
      command: 'php',
      args: ['artisan', 'serve', '--host', '0.0.0.0', '--port', '8000'],
      cwd: resolvedDir,
      defaultPort: 8000,
      isStatic: false,
      needsInstall: false,
      env: { PORT: '8000' },
    };
  }
  if (fileSet.has('index.php')) {
    return {
      stack: 'PHP',
      label: 'PHP Built-in Server',
      command: 'php',
      args: ['-S', '0.0.0.0:8000'],
      cwd: resolvedDir,
      defaultPort: 8000,
      isStatic: false,
      needsInstall: false,
      env: {},
    };
  }

  // 7. Static Web Page / Fallback
  if (fileSet.has('index.html') || files.some((f) => /\.(html|htm|js|css|json)$/i.test(f))) {
    return {
      stack: 'Static HTML',
      label: fileSet.has('index.html') ? 'Static Web Site' : 'Static Directory',
      command: 'internal:static',
      args: [],
      cwd: resolvedDir,
      defaultPort: 5000,
      isStatic: true,
      needsInstall: false,
      env: {},
    };
  }

  return {
    stack: 'Unknown',
    label: 'Generic Static Directory',
    command: 'internal:static',
    args: [],
    cwd: resolvedDir,
    defaultPort: 8080,
    isStatic: true,
    needsInstall: false,
    env: {},
  };
}
