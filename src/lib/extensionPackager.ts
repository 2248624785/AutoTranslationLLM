import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildCrx3Package } from './crxBuilder.ts';
import { buildZipArchive } from './zipBuilder.ts';

export interface ExtensionFileEntry {
  relPath: string;
  fullPath: string;
}

export interface BuiltPackages {
  zipBuffer: Buffer;
  xpiBuffer: Buffer;
  crxBuffer: Buffer;
  extensionId: string;
  filesCount: number;
  metadata: {
    version: string;
    extensionId: string;
    zipSize: number;
    xpiSize: number;
    crxSize: number;
    zipSha256: string;
    xpiSha256: string;
    crxSha256: string;
  };
}

export function collectExtensionFiles(dir: string, prefix = ''): ExtensionFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const results: ExtensionFileEntry[] = [];
  for (const entry of entries) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectExtensionFiles(fullPath, relPath));
    } else if (entry.isFile()) {
      results.push({ relPath, fullPath });
    }
  }
  return results;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export interface BuildPackagesOptions {
  crxPrivateKeyPem?: string;
}

export function buildAllExtensionPackages(
  extDir: string,
  options: BuildPackagesOptions = {}
): BuiltPackages {
  const entries = collectExtensionFiles(extDir);
  const zipInputs = entries.map(({ relPath, fullPath }) => ({
    path: relPath,
    data: fs.readFileSync(fullPath),
  }));

  const zipBuffer = buildZipArchive(zipInputs);
  // Firefox .xpi is a standard ZIP archive with manifest.json at archive root
  const xpiBuffer = Buffer.from(zipBuffer);
  // Chromium .crx is a CRX3 container wrapping the ZIP archive with RSA-2048 signature
  const { crxBuffer, extensionId } = buildCrx3Package(zipBuffer, options.crxPrivateKeyPem);

  const manifestRaw = fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw) as { version?: string };

  return {
    zipBuffer,
    xpiBuffer,
    crxBuffer,
    extensionId,
    filesCount: entries.length,
    metadata: {
      version: manifest.version || '1.0.0',
      extensionId,
      zipSize: zipBuffer.length,
      xpiSize: xpiBuffer.length,
      crxSize: crxBuffer.length,
      zipSha256: sha256Hex(zipBuffer),
      xpiSha256: sha256Hex(xpiBuffer),
      crxSha256: sha256Hex(crxBuffer),
    },
  };
}
