import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAllExtensionPackages,
  collectExtensionFiles,
} from './src/lib/extensionPackager.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXT_DIR = path.resolve(__dirname, 'extension');
const PUBLIC_DOWNLOADS_DIR = path.resolve(__dirname, 'public', 'downloads');
const DIST_DIR = path.resolve(__dirname, 'dist');

interface ExtensionFileInfo {
  path: string;
  size: number;
  isBinary: boolean;
  content: string | null;
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.get('/api/extension/files', (_req, res) => {
    const entries = collectExtensionFiles(EXT_DIR);
    const files: ExtensionFileInfo[] = entries.map(({ relPath, fullPath }) => {
      const buf = fs.readFileSync(fullPath);
      const isBinary = relPath.endsWith('.png');
      return {
        path: relPath,
        size: buf.length,
        isBinary,
        content: isBinary ? null : buf.toString('utf8'),
      };
    });
    res.json({ files });
  });

  app.get('/api/extension/packages', (_req, res) => {
    const pkgJsonPath = path.join(PUBLIC_DOWNLOADS_DIR, 'packages.json');
    if (fs.existsSync(pkgJsonPath)) {
      res.setHeader('Content-Type', 'application/json');
      res.send(fs.readFileSync(pkgJsonPath, 'utf8'));
      return;
    }
    const built = buildAllExtensionPackages(EXT_DIR);
    res.json(built.metadata);
  });

  const sendPackage = (format: 'zip' | 'xpi' | 'crx', res: express.Response) => {
    const staticFile = path.join(PUBLIC_DOWNLOADS_DIR, `autotranslationllm.${format}`);
    const mime =
      format === 'crx'
        ? 'application/x-chrome-extension'
        : format === 'xpi'
          ? 'application/x-xpinstall'
          : 'application/zip';

    const buf = fs.existsSync(staticFile)
      ? fs.readFileSync(staticFile)
      : (() => {
          const built = buildAllExtensionPackages(EXT_DIR, {
            crxPrivateKeyPem: process.env.CRX_PRIVATE_KEY_PEM?.trim() || undefined,
          });
          return format === 'crx'
            ? built.crxBuffer
            : format === 'xpi'
              ? built.xpiBuffer
              : built.zipBuffer;
        })();

    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="autotranslationllm.${format}"`
    );
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  };

  app.get('/api/extension/download.zip', (_req, res) => sendPackage('zip', res));
  app.get('/api/extension/download.xpi', (_req, res) => sendPackage('xpi', res));
  app.get('/api/extension/download.crx', (_req, res) => sendPackage('crx', res));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`AutoTranslationLLM server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
