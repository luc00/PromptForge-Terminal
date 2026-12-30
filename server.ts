import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  handleStatus,
  handleGeneratePrompt,
  handleTestPrompt,
  handleReversePrompt,
} from './api/_lib/prompt-engine.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

process.on('unhandledRejection', (reason) => {
  console.warn('[SERVER] Caught unhandled rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[SERVER] Caught uncaught exception:', err);
});

app.use(express.json({ limit: '10mb' }));

// Reuse shared handlers so local dev, AI Studio preview, and Vercel serverless behave identically
app.get('/api/status', (req, res) => {
  void handleStatus(req, res);
});
app.post('/api/generate-prompt', (req, res) => {
  void handleGeneratePrompt(req, res);
});
app.post('/api/test-prompt', (req, res) => {
  void handleTestPrompt(req, res);
});
app.post('/api/reverse-prompt', (req, res) => {
  void handleReversePrompt(req, res);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[PROMPTFORGE] Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[PROMPTFORGE] Failed to start server:', err);
});
