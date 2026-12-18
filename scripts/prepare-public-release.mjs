import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const RELEASE_DIR = path.join(ROOT_DIR, 'release', 'myra-nexus-irys-public');

const EXCLUDED_TOP_LEVEL = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  'release',
  '.git',
  'firebase-applet-config.json',
  'walkthrough.md',
  'security_spec.md',
  'bun.lock',
]);

const SECRET_PATTERNS = [
  { name: 'Google API key (AIza...)', regex: /AIza[0-9A-Za-z_-]{35}/g },
  { name: 'PEM Private Key header', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'OpenAI/sk- style key', regex: /\bsk-[A-Za-z0-9]{20,}\b/g },
  { name: 'GitHub PAT', regex: /\bghp_[A-Za-z0-9]{30,}\b/g },
  {
    name: 'Hardcoded GEMINI_API_KEY value',
    regex: /GEMINI_API_KEY\s*=\s*["']?(?!MY_GEMINI_API_KEY["']?)[A-Za-z0-9_-]{12,}/g,
  },
  {
    name: 'Hardcoded IRYS_PRIVATE_KEY value',
    regex: /IRYS_PRIVATE_KEY\s*=\s*["']?(?:0x)?[0-9a-fA-F]{32,}/g,
  },
];

function shouldExclude(relPath) {
  const parts = relPath.split(path.sep);
  const top = parts[0];
  if (EXCLUDED_TOP_LEVEL.has(top)) return true;
  if (relPath.startsWith(path.join('desktop', 'tauri', 'target'))) return true;
  const base = path.basename(relPath);
  if (base.startsWith('.env') && base !== '.env.example') return true;
  if (base.endsWith('.log') || base === '.DS_Store') return true;
  return false;
}

function copyTree(srcDir, dstDir, relBase = '') {
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  fs.mkdirSync(dstDir, { recursive: true });
  let count = 0;

  for (const entry of entries) {
    const relPath = relBase ? path.join(relBase, entry.name) : entry.name;
    if (shouldExclude(relPath)) continue;

    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);

    if (entry.isDirectory()) {
      count += copyTree(srcPath, dstPath, relPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      count += 1;
    }
  }
  return count;
}

function scanDirectoryForSecrets(dir) {
  const findings = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findings.push(...scanDirectoryForSecrets(fullPath));
    } else if (entry.isFile()) {
      if (/\.(png|jpg|jpeg|gif|ico|woff2?|pdf)$/i.test(entry.name)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.regex.test(content)) {
          findings.push({
            file: path.relative(RELEASE_DIR, fullPath),
            pattern: pattern.name,
          });
        }
        pattern.regex.lastIndex = 0;
      }
    }
  }
  return findings;
}

function main() {
  fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
  const copiedCount = copyTree(ROOT_DIR, RELEASE_DIR);

  const findings = scanDirectoryForSecrets(RELEASE_DIR);
  if (findings.length > 0) {
    console.error('SECRET SCAN FAILED in public release bundle:');
    for (const f of findings) {
      console.error(`  - ${f.file}: matched ${f.pattern}`);
    }
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        status: 'clean',
        releaseDirectory: path.relative(ROOT_DIR, RELEASE_DIR),
        filesStaged: copiedCount,
        secretFindings: 0,
      },
      null,
      2,
    ),
  );
}

main();
