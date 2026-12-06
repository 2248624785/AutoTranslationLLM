import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildZipArchive } from './zipBuilder';
import { buildCrx3Package } from './crxBuilder';

function readVarint(buf: Buffer, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { value: result >>> 0, next: pos };
    }
    shift += 7;
  }
  throw new Error('Unexpected EOF reading varint');
}

test('buildCrx3Package creates valid Cr24 v3 header with verifiable RSA-SHA256 signature', () => {
  const zip = buildZipArchive([
    { path: 'manifest.json', data: Buffer.from('{"manifest_version":2,"name":"Demo"}', 'utf8') },
  ]);

  const { crxBuffer, extensionId, publicKeyDer } = buildCrx3Package(zip);

  assert.equal(crxBuffer.subarray(0, 4).toString('ascii'), 'Cr24');
  assert.equal(crxBuffer.readUInt32LE(4), 3);
  assert.match(extensionId, /^[a-p]{32}$/);

  const headerLen = crxBuffer.readUInt32LE(8);
  const headerBuf = crxBuffer.subarray(12, 12 + headerLen);
  const payloadZip = crxBuffer.subarray(12 + headerLen);
  assert.deepEqual(payloadZip, zip);

  // Parse CrxFileHeader fields (2: AsymmetricKeyProof, 10000: signed_header_data)
  let pos = 0;
  let parsedPubKey: Buffer = Buffer.alloc(0);
  let parsedSig: Buffer = Buffer.alloc(0);
  let parsedSignedData: Buffer = Buffer.alloc(0);

  while (pos < headerBuf.length) {
    const tagRes = readVarint(headerBuf, pos);
    const fieldNum = tagRes.value >>> 3;
    const lenRes = readVarint(headerBuf, tagRes.next);
    const slice = headerBuf.subarray(lenRes.next, lenRes.next + lenRes.value);
    pos = lenRes.next + lenRes.value;

    if (fieldNum === 2) {
      let innerPos = 0;
      while (innerPos < slice.length) {
        const iTag = readVarint(slice, innerPos);
        const iField = iTag.value >>> 3;
        const iLen = readVarint(slice, iTag.next);
        const iSlice = slice.subarray(iLen.next, iLen.next + iLen.value);
        innerPos = iLen.next + iLen.value;
        if (iField === 1) parsedPubKey = iSlice;
        if (iField === 2) parsedSig = iSlice;
      }
    } else if (fieldNum === 10000) {
      parsedSignedData = slice;
    }
  }

  assert.deepEqual(parsedPubKey, publicKeyDer);
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(parsedSignedData.length, 0);
  const signedBytes = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'ascii'),
    lenBuf,
    parsedSignedData,
    zip,
  ]);
  const pubKeyObj = crypto.createPublicKey({ key: parsedPubKey, format: 'der', type: 'spki' });
  assert.equal(crypto.verify('sha256', signedBytes, pubKeyObj, parsedSig), true);
});
