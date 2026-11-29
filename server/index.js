import { createApp } from './app.js';
import { ready, DEMO_EMAIL, DEMO_PASSWORD, teamEmail, usingDefaultTeamPassword } from './db.js';
import { TEAM } from '../src/data/content.js';

/* Local development and single-server hosting. On Vercel, api/index.js is the entry point instead. */

const PORT = Number(process.env.PORT) || 3001;

const seeded = await ready();
const app = createApp({ serveDist: true });

app.listen(PORT, () => {
  console.log(`\n  AMY Tech API listening on http://localhost:${PORT}`);
  console.log(`  Database: ${process.env.TURSO_DATABASE_URL ? 'Turso (TURSO_DATABASE_URL)' : 'local file in data/'}`);
  if (seeded) {
    console.log('\n  Database created and seeded:');
    console.log(`    Demo client  ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
    for (const m of TEAM) console.log(`    Team         ${teamEmail(m.key)}`);
  }
  if (usingDefaultTeamPassword) {
    console.log('\n  ⚠ Team accounts use the default password from server/config.js. Set TEAM_PASSWORD before the first run in production,');
    console.log('    or change each password after signing in.\n');
  }
});
