import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCrx3Package } from '../src/lib/crxBuilder.ts';
import { collectExtensionFiles } from '../src/lib/extensionPackager.ts';
import { buildZipArchive } from '../src/lib/zipBuilder.ts';

type FormatFilter = 'all' | 'zip' | 'xpi' | 'crx';

interface PackagesMetadata {
  version: string;
  extensionId: string;
  zipSize: number;
  xpiSize: number;
  crxSize: number;
  zipSha256: string;
  xpiSha256: string;
  crxSha256: string;
}

function parseArgs(argv: string[]): { format: FormatFilter; keyPath?: string } {
  let format: FormatFilter = 'all';
  let keyPath: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--format=')) {
      const val = arg.slice('--format='.length) as FormatFilter;
      if (val === 'all' || val === 'zip' || val === 'xpi' || val === 'crx') {
        format = val;
      } else {
        throw new Error(`Unsupported --format=${val}. Use all, zip, xpi, or crx.`);
      }
    } else if (arg.startsWith('--key=')) {
      keyPath = arg.slice('--key='.length);
    }
  }

  return { format, keyPath };
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const extDir = path.join(rootDir, 'extension');
const outDir = path.join(rootDir, 'public', 'downloads');
const metaPath = path.join(outDir, 'packages.json');

const { format, keyPath } = parseArgs(process.argv.slice(2));

let crxPrivateKeyPem = process.env.CRX_PRIVATE_KEY_PEM?.trim() || undefined;
if (!crxPrivateKeyPem && keyPath) {
  const resolvedKey = path.resolve(process.cwd(), keyPath);
  crxPrivateKeyPem = fs.readFileSync(resolvedKey, 'utf8');
}

fs.mkdirSync(outDir, { recursive: true });

for (const legacy of ['local-translate-mv2.zip', 'local-translate-mv2.xpi', 'local-translate-mv2.crx']) {
  const legacyPath = path.join(outDir, legacy);
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
  }
}

const entries = collectExtensionFiles(extDir);
const zipInputs = entries.map(({ relPath, fullPath }) => ({
  path: relPath,
  data: fs.readFileSync(fullPath),
}));
const zipBuffer = buildZipArchive(zipInputs);

const manifestRaw = fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8');
const manifest = JSON.parse(manifestRaw) as { version?: string };

let existingMeta: Partial<PackagesMetadata> = {};
if (fs.existsSync(metaPath)) {
  try {
    existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<PackagesMetadata>;
  } catch {
    existingMeta = {};
  }
}

const nextMeta: PackagesMetadata = {
  version: manifest.version || '1.0.0',
  extensionId: existingMeta.extensionId || '',
  zipSize: existingMeta.zipSize || 0,
  xpiSize: existingMeta.xpiSize || 0,
  crxSize: existingMeta.crxSize || 0,
  zipSha256: existingMeta.zipSha256 || '',
  xpiSha256: existingMeta.xpiSha256 || '',
  crxSha256: existingMeta.crxSha256 || '',
};

if (format === 'all' || format === 'zip') {
  fs.writeFileSync(path.join(outDir, 'AutoTranslationLLM.zip'), zipBuffer);
  nextMeta.zipSize = zipBuffer.length;
  nextMeta.zipSha256 = sha256Hex(zipBuffer);
}

if (format === 'all' || format === 'xpi') {
  const xpiBuffer = Buffer.from(zipBuffer);
  fs.writeFileSync(path.join(outDir, 'AutoTranslationLLM-Unsign.xpi'), xpiBuffer);
  nextMeta.xpiSize = xpiBuffer.length;
  nextMeta.xpiSha256 = sha256Hex(xpiBuffer);
}

if (format === 'all' || format === 'crx') {
  const { crxBuffer, extensionId } = buildCrx3Package(zipBuffer, crxPrivateKeyPem);
  fs.writeFileSync(path.join(outDir, 'AutoTranslationLLM.crx'), crxBuffer);
  nextMeta.crxSize = crxBuffer.length;
  nextMeta.crxSha256 = sha256Hex(crxBuffer);
  nextMeta.extensionId = extensionId;
}

fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');

console.log(
  `Built AutoTranslationLLM (${format}) in public/downloads: zip=${nextMeta.zipSize}B, xpi=${nextMeta.xpiSize}B, crx=${nextMeta.crxSize}B, crxId=${nextMeta.extensionId}`
);
