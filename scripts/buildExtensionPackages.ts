import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAllExtensionPackages } from '../src/lib/extensionPackager.ts';

type FormatFilter = 'all' | 'zip' | 'xpi' | 'crx';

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const extDir = path.join(rootDir, 'extension');
const outDir = path.join(rootDir, 'public', 'downloads');

const { format, keyPath } = parseArgs(process.argv.slice(2));

let crxPrivateKeyPem = process.env.CRX_PRIVATE_KEY_PEM?.trim() || undefined;
if (!crxPrivateKeyPem && keyPath) {
  const resolvedKey = path.resolve(process.cwd(), keyPath);
  crxPrivateKeyPem = fs.readFileSync(resolvedKey, 'utf8');
}

fs.mkdirSync(outDir, { recursive: true });

// Remove legacy artifact filenames if still present
for (const legacy of ['local-translate-mv2.zip', 'local-translate-mv2.xpi', 'local-translate-mv2.crx']) {
  const legacyPath = path.join(outDir, legacy);
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
  }
}

const built = buildAllExtensionPackages(extDir, { crxPrivateKeyPem });

if (format === 'all' || format === 'zip') {
  fs.writeFileSync(path.join(outDir, 'autotranslationllm.zip'), built.zipBuffer);
}
if (format === 'all' || format === 'xpi') {
  fs.writeFileSync(path.join(outDir, 'autotranslationllm.xpi'), built.xpiBuffer);
}
if (format === 'all' || format === 'crx') {
  fs.writeFileSync(path.join(outDir, 'autotranslationllm.crx'), built.crxBuffer);
}

fs.writeFileSync(
  path.join(outDir, 'packages.json'),
  JSON.stringify(built.metadata, null, 2) + '\n',
  'utf8'
);

console.log(
  `Built AutoTranslationLLM (${format}) in public/downloads: zip=${built.metadata.zipSize}B, xpi=${built.metadata.xpiSize}B, crx=${built.metadata.crxSize}B, crxId=${built.extensionId}`
);
