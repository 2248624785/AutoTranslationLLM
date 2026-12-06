export type PackageFormat = 'zip' | 'xpi' | 'crx';

export interface PackageMetadata {
  version: string;
  extensionId: string;
  zipSize: number;
  xpiSize: number;
  crxSize: number;
  zipSha256: string;
  xpiSha256: string;
  crxSha256: string;
}

export function isValidPackageBinary(format: PackageFormat, bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  if (format === 'crx') {
    // "Cr24" + version 3 little-endian
    return (
      bytes[0] === 0x43 &&
      bytes[1] === 0x72 &&
      bytes[2] === 0x32 &&
      bytes[3] === 0x34 &&
      bytes[4] === 0x03 &&
      bytes[5] === 0x00 &&
      bytes[6] === 0x00 &&
      bytes[7] === 0x00
    );
  }
  // ZIP / XPI local file header signature "PK\x03\x04"
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function browserCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildBrowserStoredZip(
  files: Array<{ path: string; data: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = encoder.encode(file.path.replace(/^\/+/, ''));
    const crc = browserCrc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); // Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBuf.length, true);
    lv.setUint16(28, 0, true);

    localParts.push(local, nameBuf, file.data);

    const central = new Uint8Array(46);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBuf.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function triggerBlobDownload(bytes: Uint8Array, filename: string, mime: string) {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: mime });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(blobUrl);
  }, 1500);
}

export async function downloadExtensionPackage(format: PackageFormat): Promise<void> {
  const filename = `autotranslationllm.${format}`;
  const mime =
    format === 'crx'
      ? 'application/x-chrome-extension'
      : format === 'xpi'
        ? 'application/x-xpinstall'
        : 'application/zip';

  const candidateUrls = [
    `/downloads/${filename}`,
    `/api/extension/download.${format}`,
  ];

  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (isValidPackageBinary(format, bytes)) {
        triggerBlobDownload(bytes, filename, mime);
        return;
      }
    } catch {
      // Try next endpoint
    }
  }

  // Fallback for ZIP/XPI: synthesize binary archive directly in browser from /api/extension/files
  if (format === 'zip' || format === 'xpi') {
    const res = await fetch('/api/extension/files', { credentials: 'same-origin' });
    if (res.ok) {
      const data = (await res.json()) as {
        files?: Array<{ path: string; isBinary: boolean; content: string | null }>;
      };
      const encoder = new TextEncoder();
      const textFiles = (data.files || [])
        .filter((f) => !f.isBinary && f.content !== null)
        .map((f) => ({ path: f.path, data: encoder.encode(f.content!) }));
      if (textFiles.length > 0) {
        const archive = buildBrowserStoredZip(textFiles);
        triggerBlobDownload(archive, filename, mime);
        return;
      }
    }
  }

  throw new Error(
    `未能获取有效的 ${format.toUpperCase()} 二进制包（响应非预期二进制头），请刷新页面或通过本地构建脚本生成。`
  );
}
