import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import './env.js';
import './supabase.js';
import apiRouter from './routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, database: 'supabase' }));
app.use('/api', apiRouter);

// Serve the built React app (client/dist) when it exists.
const distDir = path.join(here, '..', 'client', 'dist');
const indexHtml = path.join(distDir, 'index.html');
if (fs.existsSync(indexHtml)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) return res.sendFile(indexHtml);
    next();
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error. Try again.' : err.message });
});

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMainModule) {
  const PORT = Number(process.env.PORT) || 3001;
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`CareLine HMS is running at http://127.0.0.1:${PORT} (database: Supabase)`);
  });
}

export default app;
