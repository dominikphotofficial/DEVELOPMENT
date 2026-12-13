import path from 'node:path';
import express from 'express';

const PORT = 3000;
const ROOT_DIR = path.resolve('.');

const app = express();
app.set('trust proxy', true);

// Keep backend/config files private while serving static site files directly from root.
app.use(
  [
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/bun.lock',
    '/node_modules',
    '/.github',
    '/.env.example',
    '/.assetsignore',
    '/eslint.config.js',
    '/firestore.rules',
    '/firebase-blueprint.json',
    '/firebase.json',
    '/security_spec.md',
  ],
  (_req, res) => {
    res.status(404).sendFile(path.join(ROOT_DIR, '404.html'));
  },
);

app.use(express.static(ROOT_DIR, { extensions: ['html'] }));

app.use((_req, res) => {
  res.status(404).sendFile(path.join(ROOT_DIR, '404.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).sendFile(path.join(ROOT_DIR, '404.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Static preview server listening on http://0.0.0.0:${PORT}`);
});
