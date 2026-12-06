import crypto from 'node:crypto';

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeBytesField(fieldNumber: number, payload: Buffer): Buffer {
  const tag = encodeVarint((fieldNumber << 3) | 2);
  const len = encodeVarint(payload.length);
  return Buffer.concat([tag, len, payload]);
}

export function computeCrxExtensionId(publicKeyDer: Buffer): string {
  const hash = crypto.createHash('sha256').update(publicKeyDer).digest();
  let id = '';
  for (let i = 0; i < 16; i++) {
    const byte = hash[i];
    id += String.fromCharCode(97 + ((byte >> 4) & 0x0f));
    id += String.fromCharCode(97 + (byte & 0x0f));
  }
  return id;
}

export interface CrxBuildResult {
  crxBuffer: Buffer;
  extensionId: string;
  publicKeyDer: Buffer;
}

export function buildCrx3Package(zipBuffer: Buffer, privateKeyPem?: string): CrxBuildResult {
  const keyPair = privateKeyPem
    ? (() => {
        const priv = crypto.createPrivateKey(privateKeyPem);
        const pub = crypto.createPublicKey(priv);
        return { privateKey: priv, publicKey: pub };
      })()
    : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

  const publicKeyDer = keyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const crxIdRaw = crypto.createHash('sha256').update(publicKeyDer).digest().subarray(0, 16);
  const extensionId = computeCrxExtensionId(publicKeyDer);

  // SignedData { bytes crx_id = 1; }
  const signedHeaderData = encodeBytesField(1, crxIdRaw);

  // CRX3 signed payload: "CRX3 SignedData\0" + uint32_le(headerLen) + signedHeaderData + zipBuffer
  const prefix = Buffer.from('CRX3 SignedData\x00', 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(signedHeaderData.length, 0);

  const signature = crypto.sign(
    'sha256',
    Buffer.concat([prefix, lenBuf, signedHeaderData, zipBuffer]),
    keyPair.privateKey
  );

  // AsymmetricKeyProof { bytes public_key = 1; bytes signature = 2; }
  const keyProof = Buffer.concat([
    encodeBytesField(1, publicKeyDer),
    encodeBytesField(2, signature),
  ]);

  // CrxFileHeader { repeated AsymmetricKeyProof sha256_with_rsa = 2; bytes signed_header_data = 10000; }
  const crxFileHeader = Buffer.concat([
    encodeBytesField(2, keyProof),
    encodeBytesField(10000, signedHeaderData),
  ]);

  const magic = Buffer.from('Cr24', 'ascii');
  const version = Buffer.alloc(4);
  version.writeUInt32LE(3, 0);
  const headerLen = Buffer.alloc(4);
  headerLen.writeUInt32LE(crxFileHeader.length, 0);

  return {
    crxBuffer: Buffer.concat([magic, version, headerLen, crxFileHeader, zipBuffer]),
    extensionId,
    publicKeyDer,
  };
}
