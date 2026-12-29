import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const VERSION_FILE = join(ROOT_DIR, 'version.json');
const CHANGELOG_FILE = join(ROOT_DIR, 'CHANGELOG.md');
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function getWorkspacePackageJsonPaths() {
  const paths = [join(ROOT_DIR, 'package.json')];
  for (const folder of ['apps', 'packages']) {
    const dir = join(ROOT_DIR, folder);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgPath = join(dir, entry.name, 'package.json');
      if (existsSync(pkgPath)) paths.push(pkgPath);
    }
  }
  return paths;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

function writeJson(path, data) {
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
}

function bumpSemver(current, target) {
  if (SEMVER_RE.test(target)) return target;
  const base = current.split('-')[0].split('.').map(Number);
  if (base.length !== 3 || base.some(Number.isNaN)) {
    throw new Error(`Invalid current version "${current}"`);
  }
  const [major, minor, patch] = base;
  if (target === 'major') return `${major + 1}.0.0`;
  if (target === 'minor') return `${major}.${minor + 1}.0`;
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Invalid bump argument "${target}". Use patch, minor, major, or X.Y.Z.`);
}

function runCheck() {
  if (!existsSync(VERSION_FILE)) {
    console.error('Missing root version.json');
    process.exit(1);
  }
  const meta = readJson(VERSION_FILE);
  if (!SEMVER_RE.test(String(meta.version || ''))) {
    console.error(`Invalid version.json "version": "${meta.version}"`);
    process.exit(1);
  }
  if (!SEMVER_RE.test(String(meta.minSupportedClientVersion || ''))) {
    console.error(`Invalid version.json "minSupportedClientVersion": "${meta.minSupportedClientVersion}"`);
    process.exit(1);
  }

  const mismatches = [];
  for (const pkgPath of getWorkspacePackageJsonPaths()) {
    const pkg = readJson(pkgPath);
    if (pkg.version !== meta.version) {
      mismatches.push(`${pkgPath}: "${pkg.version}" !== "${meta.version}"`);
    }
  }

  if (mismatches.length > 0) {
    console.error('Version parity check failed! The following package.json files do not match version.json:');
    for (const m of mismatches) console.error(`  - ${m}`);
    console.error('Run "pnpm run version:bump <patch|minor|major|X.Y.Z>" to synchronize all workspace versions.');
    process.exit(1);
  }

  const schemaIndexPath = join(ROOT_DIR, 'packages', 'screenplay-schema', 'src', 'index.ts');
  if (existsSync(schemaIndexPath)) {
    const schemaSrc = readFileSync(schemaIndexPath, 'utf-8');
    const termsMatch = schemaSrc.match(/export\s+const\s+CURRENT_TERMS_VERSION\s*=\s*['"]([^'"]+)['"]/);
    if (termsMatch && termsMatch[1] !== meta.termsVersion) {
      console.error(
        `Terms version parity check failed! version.json termsVersion ("${meta.termsVersion}") !== CURRENT_TERMS_VERSION ("${termsMatch[1]}") in packages/screenplay-schema/src/index.ts`
      );
      process.exit(1);
    }
  }

  console.log(`Version parity OK: v${meta.version} (minClient: v${meta.minSupportedClientVersion}, terms: ${meta.termsVersion})`);
}

function runBump(args) {
  const target = args[0];
  if (!target) {
    console.error('Usage: node scripts/version-manager.mjs bump <patch|minor|major|X.Y.Z> [--min-client X.Y.Z]');
    process.exit(1);
  }

  const meta = readJson(VERSION_FILE);
  const nextVersion = bumpSemver(meta.version, target);

  let nextMinClient = meta.minSupportedClientVersion;
  const minClientIdx = args.indexOf('--min-client');
  if (minClientIdx !== -1 && args[minClientIdx + 1]) {
    const candidate = args[minClientIdx + 1];
    if (!SEMVER_RE.test(candidate)) {
      throw new Error(`Invalid --min-client semver: "${candidate}"`);
    }
    nextMinClient = candidate;
  }

  const nextMeta = {
    ...meta,
    version: nextVersion,
    minSupportedClientVersion: nextMinClient,
  };
  writeJson(VERSION_FILE, nextMeta);

  for (const pkgPath of getWorkspacePackageJsonPaths()) {
    const pkg = readJson(pkgPath);
    pkg.version = nextVersion;
    writeJson(pkgPath, pkg);
  }

  if (existsSync(CHANGELOG_FILE)) {
    const today = new Date().toISOString().slice(0, 10);
    const currentChangelog = readFileSync(CHANGELOG_FILE, 'utf-8');
    if (!currentChangelog.includes(`## [${nextVersion}]`)) {
      const marker = '\n## [';
      const idx = currentChangelog.indexOf(marker);
      const entry = `\n## [${nextVersion}] - ${today}\n- Controlled release update.\n`;
      const updated = idx !== -1
        ? `${currentChangelog.slice(0, idx)}${entry}${currentChangelog.slice(idx)}`
        : `${currentChangelog.trimEnd()}\n${entry}`;
      writeFileSync(CHANGELOG_FILE, updated, 'utf-8');
    }
  }

  console.log(`Bumped OpenScript Studio to v${nextVersion} (minClient: v${nextMinClient}) across all workspace packages.`);
}

const [, , command, ...rest] = process.argv;
if (command === 'check') {
  runCheck();
} else if (command === 'bump') {
  runBump(rest);
} else {
  console.error('Unknown command. Use "check" or "bump".');
  process.exit(1);
}
