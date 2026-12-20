#!/usr/bin/env node
/**
 * AgentNexus (智枢台) — Pure ESM Node.js 24 SEA Standalone Executable Packager
 *
 * Packages 100% of `server/` and `web/` into `dist/payload.json`, builds a
 * Node Single Executable Application (SEA) blob from `deployer/deployer.cjs`
 * + `deployer/ui.html` + `dist/payload.json`, strips the Windows PE Authenticode
 * signature via pure Node.js Buffer manipulation (no Windows SDK / signtool.exe
 * required), injects `NODE_SEA_BLOB` via `postject`, and verifies execution.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SEA_SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

const IGNORED_DIRS = new Set(['node_modules', '.git', 'data', 'logs', 'tmp', '.cache', 'instances', 'uploads', 'downloads', 'skill-packages', 'auto-backups', 'magpie-sync']);
const IGNORED_SERVER_FILES = new Set([
  'admin-auth.json',
  'workbench-state.json',
  'package-lock.json',
  'agent-config.json',
  'registry.json',
  'cron-jobs.json',
  'scoped-tokens.json',
  'gateway-groups.json',
  'audit-log.jsonl',
  'backup-config.json',
  'server.env',
]);

const SERVER_EXTENSIONS = new Set(['.mjs', '.json', '.cjs', '.js']);
const WEB_TEXT_EXTENSIONS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.webmanifest']);
const WEB_BINARY_EXTENSIONS = new Set(['.ico', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.woff', '.woff2', '.ttf']);

function toPosixRelPath(fullPath) {
  return path.relative(ROOT_DIR, fullPath).split(path.sep).join('/').replace(/\\/g, '/');
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function collectDirectoryFiles(baseDir, filterFn, outList = []) {
  if (!fs.existsSync(baseDir)) {
    return outList;
  }
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (entry.name.startsWith('.DS_Store')) continue;
    const fullPath = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      collectDirectoryFiles(fullPath, filterFn, outList);
    } else if (entry.isFile()) {
      const encoding = filterFn(fullPath, entry.name);
      if (!encoding) continue;
      const raw = fs.readFileSync(fullPath);
      const relPath = toPosixRelPath(fullPath);
      outList.push({
        relPath,
        encoding,
        size: raw.length,
        sha256: sha256Hex(raw),
        content: encoding === 'base64' ? raw.toString('base64') : raw.toString('utf8'),
      });
    }
  }
  return outList;
}

/**
 * Pure Node.js Windows PE Authenticode Signature Stripper.
 * Clears IMAGE_DIRECTORY_ENTRY_SECURITY (DataDirectory[4]) and PE CheckSum in
 * the Optional Header (PE32 & PE32+), and truncates trailing WIN_CERTIFICATE
 * bytes if located at EOF — avoiding Windows SDK `signtool.exe` dependency.
 */
export function stripWindowsPeSignature(exePath) {
  const stat = fs.statSync(exePath);
  const fd = fs.openSync(exePath, 'r+');
  try {
    const header = Buffer.alloc(4096);
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    if (bytesRead < 64 || header.readUInt16LE(0) !== 0x5a4d) {
      return { stripped: false, reason: 'not-mz-header' };
    }
    const peOffset = header.readUInt32LE(0x3c);
    if (peOffset + 24 >= bytesRead || header.readUInt32LE(peOffset) !== 0x00004550) {
      return { stripped: false, reason: 'not-pe-header' };
    }
    const sizeOfOpt = header.readUInt16LE(peOffset + 20);
    const optOffset = peOffset + 24;
    const magic = header.readUInt16LE(optOffset);
    if (magic !== 0x010b && magic !== 0x020b) {
      return { stripped: false, reason: 'unsupported-pe-magic' };
    }
    const isPE32Plus = magic === 0x020b;
    const numRvaOffset = optOffset + (isPE32Plus ? 108 : 92);
    const secDirOffset = optOffset + (isPE32Plus ? 112 : 96) + 32; // DataDirectory[4]
    if (secDirOffset + 8 > optOffset + sizeOfOpt || secDirOffset + 8 > bytesRead) {
      return { stripped: false, reason: 'no-security-directory' };
    }
    if (header.readUInt32LE(numRvaOffset) <= 4) {
      return { stripped: false, reason: 'rva-count-below-5' };
    }
    const certOffset = header.readUInt32LE(secDirOffset);
    const certSize = header.readUInt32LE(secDirOffset + 4);
    if (certOffset === 0 && certSize === 0) {
      return { stripped: false, reason: 'already-unsigned' };
    }

    header.writeUInt32LE(0, secDirOffset);
    header.writeUInt32LE(0, secDirOffset + 4);
    header.writeUInt32LE(0, optOffset + 64); // Clear OptionalHeader.CheckSum
    fs.writeSync(fd, header, 0, bytesRead, 0);

    let truncated = false;
    if (
      certOffset > 0 &&
      certOffset < stat.size &&
      certOffset + certSize <= stat.size &&
      stat.size - (certOffset + certSize) <= 16
    ) {
      fs.ftruncateSync(fd, certOffset);
      truncated = true;
    }
    return { stripped: true, certOffset, certSize, truncated };
  } finally {
    fs.closeSync(fd);
  }
}

function resolvePostjectCli() {
  const directCli = path.join(ROOT_DIR, 'node_modules', 'postject', 'dist', 'cli.js');
  if (fs.existsSync(directCli)) {
    return directCli;
  }
  const pkgJsonPath = path.join(ROOT_DIR, 'node_modules', 'postject', 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const relBin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.postject;
    if (relBin) {
      const candidate = path.resolve(path.dirname(pkgJsonPath), relBin);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function readSuiteVersion() {
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.version) return pkg.version;
  }
  return '2.0.0';
}

function buildPayload(version) {
  const serverDir = path.join(ROOT_DIR, 'server');
  const webDir = path.join(ROOT_DIR, 'web');

  const files = [];

  collectDirectoryFiles(
    serverDir,
    (_fullPath, fileName) => {
      if (IGNORED_SERVER_FILES.has(fileName)) return null;
      const ext = path.extname(fileName).toLowerCase();
      return SERVER_EXTENSIONS.has(ext) ? 'utf8' : null;
    },
    files
  );

  collectDirectoryFiles(
    webDir,
    (_fullPath, fileName) => {
      const ext = path.extname(fileName).toLowerCase();
      if (WEB_TEXT_EXTENSIONS.has(ext)) return 'utf8';
      if (WEB_BINARY_EXTENSIONS.has(ext)) return 'base64';
      return null;
    },
    files
  );

  files.sort((a, b) => a.relPath.localeCompare(b.relPath));

  if (files.length === 0) {
    throw new Error('No payload files found inside server/ or web/. Ensure server/ and web/ exist before building.');
  }

  const hasServerEntry = files.some((f) => f.relPath === 'server/server.mjs');
  const hasWebEntry = files.some((f) => f.relPath === 'web/index.html');
  if (!hasServerEntry || !hasWebEntry) {
    throw new Error(
      `Incomplete payload: server/server.mjs (${hasServerEntry ? 'ok' : 'MISSING'}), web/index.html (${hasWebEntry ? 'ok' : 'MISSING'})`
    );
  }

  const totalBytes = files.reduce((sum, item) => sum + item.size, 0);
  const manifestDigestInput = files.map((f) => `${f.relPath}:${f.sha256}`).join('\n');
  const bundleSha256 = sha256Hex(Buffer.from(manifestDigestInput, 'utf8'));

  const payload = {
    version,
    builtAt: new Date().toISOString(),
    fileCount: files.length,
    totalBytes,
    sha256: bundleSha256,
    files,
  };

  const distDir = path.join(ROOT_DIR, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const payloadPath = path.join(distDir, 'payload.json');
  fs.writeFileSync(payloadPath, JSON.stringify(payload, null, 2), 'utf8');

  const sizeKb = (totalBytes / 1024).toFixed(1);
  console.log(
    `[1/7] Built dist/payload.json (${files.length} files, ${sizeKb} KB raw, sha256=${bundleSha256.slice(0, 12)}...)`
  );
  return { payload, payloadPath };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const payloadOnly = args.has('--payload-only');
  const version = readSuiteVersion();

  console.log(`=== AgentNexus v${version} — SEA Packager (Node ${process.version}, ${process.platform}-${process.arch}) ===`);

  // Step 1: Collect server/ + web/ into dist/payload.json
  buildPayload(version);

  if (payloadOnly) {
    console.log('[DONE] --payload-only specified; skipping SEA compilation.');
    return;
  }

  // Verify deployer entrypoints exist
  const deployerMainPath = path.join(ROOT_DIR, 'deployer', 'deployer.cjs');
  const deployerUiPath = path.join(ROOT_DIR, 'deployer', 'ui.html');
  if (!fs.existsSync(deployerMainPath)) {
    throw new Error(`Missing SEA entrypoint: ${deployerMainPath}`);
  }
  if (!fs.existsSync(deployerUiPath)) {
    throw new Error(`Missing deployer UI asset: ${deployerUiPath}`);
  }

  // Step 2: Write dist/sea-config.json
  const distDir = path.join(ROOT_DIR, 'dist');
  const seaConfigPath = path.join(distDir, 'sea-config.json');
  const blobPath = path.join(distDir, 'sea-prep.blob');
  const seaConfig = {
    main: 'deployer/deployer.cjs',
    output: 'dist/sea-prep.blob',
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    assets: {
      'payload.json': 'dist/payload.json',
      'ui.html': 'deployer/ui.html',
    },
  };
  fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2) + '\n', 'utf8');
  console.log('[2/7] Wrote dist/sea-config.json');

  // Step 3: Build SEA blob via Node --experimental-sea-config
  console.log('[3/7] Generating SEA preparation blob (dist/sea-prep.blob)...');
  execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea-config.json'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  if (!fs.existsSync(blobPath)) {
    throw new Error('Failed to produce dist/sea-prep.blob');
  }
  const blobSizeKb = (fs.statSync(blobPath).size / 1024).toFixed(1);
  console.log(`      SEA blob ready (${blobSizeKb} KB)`);

  // Step 4: Copy process.execPath -> release/agent-nexus-deployer(.exe)
  const releaseDir = path.join(ROOT_DIR, 'release');
  fs.mkdirSync(releaseDir, { recursive: true });
  const exeName = process.platform === 'win32' ? 'agent-nexus-deployer.exe' : 'agent-nexus-deployer';
  const outExePath = path.join(releaseDir, exeName);

  if (fs.existsSync(outExePath)) {
    try {
      fs.chmodSync(outExePath, 0o666);
      fs.unlinkSync(outExePath);
    } catch (err) {
      // On Windows NTFS, a currently running .exe cannot be unlinked, but CAN be renamed aside safely
      let renamedAside = false;
      if (process.platform === 'win32') {
        try {
          for (const f of fs.readdirSync(distDir)) {
            if (f.startsWith('agent-nexus-deployer.old-') || f.startsWith('mcp-relay-deployer.old-')) {
              try { fs.unlinkSync(path.join(distDir, f)); } catch {}
            }
          }
          const asidePath = path.join(distDir, `agent-nexus-deployer.old-${Date.now()}.exe`);
          fs.renameSync(outExePath, asidePath);
          renamedAside = true;
          console.log(`      Active binary moved aside to dist/${path.basename(asidePath)} without interrupting running UI`);
        } catch {}
      }
      if (!renamedAside) {
        throw new Error(
          `Cannot overwrite ${outExePath} (ensure no running instance is locking the binary): ${err.message}`
        );
      }
    }
  }
  fs.copyFileSync(process.execPath, outExePath);
  if (process.platform !== 'win32') {
    fs.chmodSync(outExePath, 0o755);
  }
  console.log(`[4/7] Copied runtime binary -> release/${exeName}`);

  // Step 5: Strip existing code signature prior to resource injection
  if (process.platform === 'win32') {
    const stripRes = stripWindowsPeSignature(outExePath);
    if (stripRes.stripped) {
      console.log(
        `[5/7] Stripped Windows PE Authenticode signature (offset=${stripRes.certOffset}, size=${stripRes.certSize}B, truncated=${stripRes.truncated})`
      );
    } else {
      console.log(`[5/7] Windows PE signature strip skipped (${stripRes.reason})`);
    }
  } else if (process.platform === 'darwin') {
    try {
      execFileSync('codesign', ['--remove-signature', outExePath], { stdio: 'ignore' });
      console.log('[5/7] Removed macOS Mach-O signature prior to injection');
    } catch {
      console.log('[5/7] macOS codesign --remove-signature skipped');
    }
  } else {
    console.log(`[5/7] No binary signature stripping required on ${process.platform}`);
  }

  // Step 6: Inject NODE_SEA_BLOB via postject
  const postjectArgs = [
    outExePath,
    'NODE_SEA_BLOB',
    blobPath,
    '--sentinel-fuse',
    SEA_SENTINEL_FUSE,
    '--overwrite',
  ];
  if (process.platform === 'darwin') {
    postjectArgs.push('--macho-segment-name', 'NODE_SEA');
  }

  const postjectCli = resolvePostjectCli();
  console.log(`[6/7] Injecting NODE_SEA_BLOB via ${postjectCli ? 'local postject' : 'npx postject'}...`);
  if (postjectCli) {
    execFileSync(process.execPath, [postjectCli, ...postjectArgs], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
  } else {
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const res = spawnSync(npxCmd, ['--yes', 'postject', ...postjectArgs], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (res.status !== 0) {
      throw new Error(`npx postject exited with status ${res.status}`);
    }
  }

  if (process.platform === 'darwin') {
    try {
      execFileSync('codesign', ['--sign', '-', outExePath], { stdio: 'ignore' });
    } catch {
      // Ad-hoc re-signing is best-effort on macOS
    }
  }

  // Step 7: Print final binary size in MB and verify --version execution
  const finalStat = fs.statSync(outExePath);
  const finalSizeMb = (finalStat.size / (1024 * 1024)).toFixed(2);
  const exeSha256 = sha256Hex(fs.readFileSync(outExePath));
  const versionOutput = execFileSync(outExePath, ['--version'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: 45000,
  }).trim();

  const selfTestRaw = execFileSync(outExePath, ['--self-test'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: 45000,
  }).trim();
  const selfTest = JSON.parse(selfTestRaw);
  if (!selfTest || selfTest.ok !== true || selfTest.isSea !== true || !(selfTest.filesCount >= 22)) {
    throw new Error(`SEA --self-test verification failed: ${selfTestRaw}`);
  }

  console.log(`[7/7] Verified standalone binary execution!`);
  console.log(`      Output : release/${exeName}`);
  console.log(`      Size   : ${finalSizeMb} MB (${finalStat.size.toLocaleString()} bytes)`);
  console.log(`      SHA256 : ${exeSha256}`);
  console.log(`      Check  : "${versionOutput}" (SEA assets=${selfTest.filesCount})`);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  try {
    main();
  } catch (err) {
    console.error(`\n[BUILD FAILED] ${err?.message || err}`);
    process.exit(1);
  }
}
