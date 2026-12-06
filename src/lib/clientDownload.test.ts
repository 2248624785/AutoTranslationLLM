import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrowserStoredZip, isValidPackageBinary } from './clientDownload';

test('isValidPackageBinary rejects HTML payloads and accepts ZIP/XPI/CRX3 magic bytes', () => {
  const htmlBytes = new TextEncoder().encode('<!doctype html><html><body>Hello</body></html>');
  assert.equal(isValidPackageBinary('zip', htmlBytes), false);
  assert.equal(isValidPackageBinary('xpi', htmlBytes), false);
  assert.equal(isValidPackageBinary('crx', htmlBytes), false);

  const zipBytes = buildBrowserStoredZip([
    { path: 'manifest.json', data: new TextEncoder().encode('{"manifest_version":2}') },
  ]);
  assert.equal(isValidPackageBinary('zip', zipBytes), true);
  assert.equal(isValidPackageBinary('xpi', zipBytes), true);
  assert.equal(isValidPackageBinary('crx', zipBytes), false);

  const crxHeader = new Uint8Array([0x43, 0x72, 0x32, 0x34, 0x03, 0x00, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(isValidPackageBinary('crx', crxHeader), true);
});
