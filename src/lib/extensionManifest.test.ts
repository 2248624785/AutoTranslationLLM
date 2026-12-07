import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const extDir = path.resolve(process.cwd(), 'extension');

test('extension/manifest.json is valid Manifest V2 and references existing assets', () => {
  const manifestPath = path.join(extDir, 'manifest.json');
  assert.equal(fs.existsSync(manifestPath), true);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.name, 'AutoTranslationLLM');
  assert.equal(manifest.background?.persistent, true);
  assert.ok(manifest.browser_action?.default_popup);
  assert.ok(manifest.browser_specific_settings?.gecko?.id);
  assert.ok(Array.isArray(manifest.permissions) && manifest.permissions.includes('<all_urls>'));
  assert.equal(fs.existsSync(path.join(extDir, 'LICENSE')), true, 'Missing extension/LICENSE');

  const referencedPaths: string[] = [
    ...Object.values(manifest.icons as Record<string, string>),
    ...Object.values(manifest.browser_action.default_icon as Record<string, string>),
    manifest.browser_action.default_popup,
    ...(manifest.background.scripts as string[]),
    manifest.options_ui.page,
  ];

  for (const cs of manifest.content_scripts) {
    referencedPaths.push(...(cs.js || []), ...(cs.css || []));
  }

  for (const rel of referencedPaths) {
    const full = path.join(extDir, rel);
    assert.equal(fs.existsSync(full), true, `Missing referenced extension file: ${rel}`);
  }
});

test('MV2 HTML pages satisfy strict CSP (no inline scripts) and JS files parse cleanly', () => {
  for (const htmlFile of ['popup.html', 'options.html']) {
    const html = fs.readFileSync(path.join(extDir, htmlFile), 'utf8');
    const inlineScriptMatch = html.match(/<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.equal(inlineScriptMatch, null, `${htmlFile} must not contain inline <script> tags`);
  }

  const jsFiles = ['shared/config.js', 'background.js', 'content.js', 'popup.js', 'options.js'];
  for (const jsRel of jsFiles) {
    const code = fs.readFileSync(path.join(extDir, jsRel), 'utf8');
    assert.doesNotThrow(() => new vm.Script(code, { filename: jsRel }), `Syntax error in ${jsRel}`);
  }
});

test('extension/shared/config.js enables floating infobar and context menus by default', () => {
  const code = fs.readFileSync(path.join(extDir, 'shared/config.js'), 'utf8');
  const sandbox: { globalThis?: Record<string, unknown>; LocalTranslateShared?: Record<string, unknown> } = {};
  sandbox.globalThis = sandbox as Record<string, unknown>;
  vm.runInNewContext(code, sandbox);
  const shared = sandbox.LocalTranslateShared as { DEFAULT_CONFIG: Record<string, unknown> };
  assert.equal(shared.DEFAULT_CONFIG.showInfobar, true);
  assert.equal(shared.DEFAULT_CONFIG.contextMenuMode, 'all');
  assert.equal(shared.DEFAULT_CONFIG.maxInputTokens, 2048);
  assert.equal(shared.DEFAULT_CONFIG.batchCharLimit, 1024);

  const optionsHtml = fs.readFileSync(path.join(extDir, 'options.html'), 'utf8');
  assert.match(optionsHtml, /<input\s+id="showInfobar"[^>]*\bchecked\b/i);
});

