import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, ready } from './db.js';
import { sessionMiddleware } from './auth.js';
import { HttpError } from './util.js';
import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import bookingRoutes from './routes/bookings.js';
import clientRoutes from './routes/clients.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Builds the Express app. Used by server/index.js (local / single-server hosting, serveDist = true)
 * and by api/index.js on Vercel, where the built site is served by Vercel itself (serveDist = false).
 */
export function createApp({ serveDist = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Behind Vercel's (or any) proxy, req.ip must come from X-Forwarded-For for the rate limiter.
  const trustProxy = process.env.TRUST_PROXY || (process.env.VERCEL ? '1' : '');
  if (trustProxy) app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Send the bare domain to the canonical one (e.g. example.tech -> www.example.tech) when CANONICAL_HOST is set.
  const canonical = (process.env.CANONICAL_HOST || '').toLowerCase();
  const bare = canonical.startsWith('www.') ? canonical.slice(4) : '';
  if (bare) {
    app.use((req, res, next) => {
      const host = (req.headers.host || '').toLowerCase().split(':')[0];
      if (host !== bare) return next();
      res.redirect(301, `https://${canonical}${req.originalUrl}`);
    });
  }

  // Make sure the schema exists (and first-run seed data) before any API request touches the database.
  app.use('/api', async (_req, _res, next) => {
    await ready();
    next();
  });

  app.use(express.json({ limit: '50kb' }));
  app.use('/api', sessionMiddleware(db));

  // Basic CSRF defence: state-changing API calls must come from our own pages as JSON.
  // A DELETE without a body is allowed: HTML forms can't send DELETE, and cross-site fetches need a CORS preflight we never grant.
  app.use('/api', (req, res, next) => {
    const bodylessDelete = req.method === 'DELETE' && !req.headers['content-type'] && !Number(req.headers['content-length']);
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && !bodylessDelete && !req.is('application/json')) {
      return res.status(415).json({ error: 'Requests must be sent as JSON.' });
    }
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', authRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/clients', clientRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // Single-server hosting: serve the built frontend and let the SPA handle routing.
  const dist = path.join(__dirname, '..', 'dist');
  if (serveDist && fs.existsSync(dist)) {
    const isProd = process.env.NODE_ENV === 'production';
    app.use(express.static(dist, { index: false, maxAge: isProd ? '1h' : 0 }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });

  return app;
}
