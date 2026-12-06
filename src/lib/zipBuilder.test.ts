import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildZipArchive, crc32 } from './zipBuilder';

test('crc32 matches known IEEE 802.3 vector', () => {
  assert.equal(crc32(Buffer.from('123456789', 'utf8')), 0xcbf43926);
});

test('buildZipArchive produces valid PK ZIP headers and inflates stored/deflated entries', () => {
  const manifestData = Buffer.from('{"manifest_version":2,"name":"Test"}\n', 'utf8');
  const readmeData = Buffer.from('Hello LocalTranslate MV2 '.repeat(20), 'utf8');

  const zip = buildZipArchive([
    { path: 'manifest.json', data: manifestData },
    { path: 'docs/README.md', data: readmeData },
  ]);

  // Verify local header signature & EOCD signature
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const eocdOffset = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocdOffset > 0);
  assert.equal(zip.readUInt16LE(eocdOffset + 8), 2);
  assert.equal(zip.readUInt16LE(eocdOffset + 10), 2);

  // Verify first entry payload can be read back
  const method = zip.readUInt16LE(8);
  const compSize = zip.readUInt32LE(18);
  const nameLen = zip.readUInt16LE(26);
  const extraLen = zip.readUInt16LE(28);
  const dataStart = 30 + nameLen + extraLen;
  const rawSlice = zip.subarray(dataStart, dataStart + compSize);
  const extracted = method === 8 ? zlib.inflateRawSync(rawSlice) : rawSlice;
  assert.deepEqual(extracted, manifestData);
});
