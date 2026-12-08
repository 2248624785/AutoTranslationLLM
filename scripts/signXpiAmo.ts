import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AMO_API_BASE = 'https://addons.mozilla.org/api/v5';

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function createAmoJwt(issuer: string, secret: string): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: issuer,
      jti: crypto.randomUUID(),
      iat: issuedAt,
      exp: issuedAt + 300,
    })
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function amoFetch(url: string, init: RequestInit, issuer: string, secret: string): Promise<Response> {
  const jwt = createAmoJwt(issuer, secret);
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `JWT ${jwt}`);
  return fetch(url, { ...init, headers });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const issuer = process.env.AMO_JWT_ISSUER?.trim();
  const secret = process.env.AMO_JWT_SECRET?.trim();

  if (!issuer || !secret) {
    console.error(
      'Missing AMO_JWT_ISSUER or AMO_JWT_SECRET.\n' +
        'Get API credentials from https://addons.mozilla.org/developers/addon/api/key/ and export them before running `npm run sign:xpi`.'
    );
    process.exit(1);
  }

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const rootDir = path.resolve(__dirname, '..');
  const extDir = path.join(rootDir, 'extension');
  const outDir = path.join(rootDir, 'public', 'downloads');
  const unsignedXpiPath = path.join(outDir, 'AutoTranslationLLM_Unsign.xpi');
  const signedXpiPath = path.join(outDir, 'AutoTranslationLLM_AMO_Signed.xpi');

  if (!fs.existsSync(unsignedXpiPath)) {
    throw new Error(`Unsigned XPI not found at ${unsignedXpiPath}. Run "npm run build:xpi" first.`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8')) as {
    version?: string;
    browser_specific_settings?: { gecko?: { id?: string } };
  };
  const addonId = manifest.browser_specific_settings?.gecko?.id || 'AutoTranslationLLM@2248624785.github.io';
  const version = manifest.version || '1.0.0';
  const channel = process.env.AMO_CHANNEL?.trim() || 'unlisted';

  console.log(`Uploading ${unsignedXpiPath} for ${addonId} v${version} (channel=${channel})...`);

  const xpiData = fs.readFileSync(unsignedXpiPath);
  const form = new FormData();
  form.append('upload', new Blob([xpiData], { type: 'application/x-xpinstall' }), 'AutoTranslationLLM_Unsign.xpi');
  form.append('channel', channel);

  const uploadRes = await amoFetch(`${AMO_API_BASE}/addons/upload/`, { method: 'POST', body: form }, issuer, secret);
  if (!uploadRes.ok) {
    throw new Error(`AMO upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }
  const uploadJson = (await uploadRes.json()) as { uuid: string; valid: boolean; processed: boolean };
  const uuid = uploadJson.uuid;

  // Poll validation status
  let processed = uploadJson.processed;
  let valid = uploadJson.valid;
  for (let i = 0; i < 40 && !processed; i++) {
    await sleep(3000);
    const pollRes = await amoFetch(`${AMO_API_BASE}/addons/upload/${uuid}/`, { method: 'GET' }, issuer, secret);
    if (!pollRes.ok) {
      throw new Error(`AMO upload status check failed (${pollRes.status}): ${await pollRes.text()}`);
    }
    const pollJson = (await pollRes.json()) as {
      processed: boolean;
      valid: boolean;
      validation?: unknown;
    };
    processed = pollJson.processed;
    valid = pollJson.valid;
    if (processed && !valid) {
      throw new Error(`AMO validation failed:\n${JSON.stringify(pollJson.validation, null, 2)}`);
    }
  }

  if (!processed || !valid) {
    throw new Error('Timed out waiting for AMO upload validation.');
  }

  // Create or attach version to add-on
  const createVersionRes = await amoFetch(
    `${AMO_API_BASE}/addons/addon/${encodeURIComponent(addonId)}/versions/`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upload: uuid }),
    },
    issuer,
    secret
  );

  if (!createVersionRes.ok) {
    throw new Error(`AMO version creation failed (${createVersionRes.status}): ${await createVersionRes.text()}`);
  }
  const versionJson = (await createVersionRes.json()) as { id: number };

  // Poll signed file URL
  let downloadUrl = '';
  for (let i = 0; i < 60; i++) {
    await sleep(4000);
    const verRes = await amoFetch(
      `${AMO_API_BASE}/addons/addon/${encodeURIComponent(addonId)}/versions/${versionJson.id}/`,
      { method: 'GET' },
      issuer,
      secret
    );
    if (!verRes.ok) {
      throw new Error(`AMO version poll failed (${verRes.status}): ${await verRes.text()}`);
    }
    const verData = (await verRes.json()) as {
      file?: { status?: string; url?: string };
    };
    if (verData.file?.status === 'public' || (verData.file?.url && verData.file.status !== 'unreviewed')) {
      downloadUrl = verData.file.url || '';
      break;
    }
    if (verData.file?.status === 'disabled') {
      throw new Error('AMO rejected or disabled the signed file.');
    }
  }

  if (!downloadUrl) {
    throw new Error('Timed out waiting for AMO signed XPI file URL.');
  }

  const signedRes = await amoFetch(downloadUrl, { method: 'GET' }, issuer, secret);
  if (!signedRes.ok) {
    throw new Error(`Failed to download signed XPI (${signedRes.status})`);
  }
  const signedBuf = Buffer.from(await signedRes.arrayBuffer());
  fs.writeFileSync(signedXpiPath, signedBuf);
  console.log(`Signed Firefox XPI saved to ${signedXpiPath} (${signedBuf.length}B)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
