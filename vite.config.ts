import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const bridge = require('./electron/bridge.cjs');

function readJsonBody(req: any): Promise<any> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk: any) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

export default defineConfig({
  base: './',
  server: {
    port: 5174,
  },
  plugins: [
    react(),
    {
      name: 'principia-local-bridge',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next();

          const urlObj = new URL(req.url, 'http://localhost');
          res.setHeader('Content-Type', 'application/json');

          try {
            if (urlObj.pathname === '/api/books/scan') {
              const body = req.method === 'POST' ? await readJsonBody(req) : {};
              const books = bridge.scanBookDirectories(body.dirs);
              res.end(JSON.stringify(books));
              return;
            }

            if (urlObj.pathname === '/api/file/read') {
              const filePath = urlObj.searchParams.get('path') || '';
              if (filePath && fs.existsSync(filePath)) {
                const buf = fs.readFileSync(filePath);
                res.setHeader('Content-Type', 'application/octet-stream');
                res.end(buf);
                return;
              }
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'File not found' }));
              return;
            }

            if (urlObj.pathname === '/api/file/image') {
              const filePath = urlObj.searchParams.get('path') || '';
              const dataUrl = bridge.readLocalImageAsDataUrl(filePath);
              res.end(JSON.stringify({ dataUrl }));
              return;
            }

            if (urlObj.pathname === '/api/state/load') {
              const root = urlObj.searchParams.get('root') || undefined;
              const state = bridge.loadAppState(root);
              res.end(JSON.stringify({ state }));
              return;
            }

            if (urlObj.pathname === '/api/state/save' && req.method === 'POST') {
              const body = await readJsonBody(req);
              const result = bridge.saveAppState(body.state);
              res.end(JSON.stringify(result));
              return;
            }

            if (urlObj.pathname === '/api/agy/run' && req.method === 'POST') {
              const body = await readJsonBody(req);
              const result = await bridge.runAgyPrompt(body);
              res.end(JSON.stringify(result));
              return;
            }

            if (urlObj.pathname === '/api/agy/usage') {
              const result = await bridge.getAgyUsage();
              res.end(JSON.stringify(result));
              return;
            }

            if (urlObj.pathname === '/api/paper/save' && req.method === 'POST') {
              const body = await readJsonBody(req);
              const result = bridge.saveAcademicPaperFiles({
                ...body,
                renderPdfWithChrome: true,
              });
              res.end(JSON.stringify(result));
              return;
            }
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err?.message || 'Internal error' }));
            return;
          }

          next();
        });
      },
    },
  ],
});
