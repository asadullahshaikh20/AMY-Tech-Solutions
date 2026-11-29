import { createApp } from '../server/app.js';

// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json).
// The built site in dist/ is served by Vercel's CDN, not by Express.
export default createApp({ serveDist: false });
