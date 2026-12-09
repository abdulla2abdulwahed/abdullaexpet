// Entry point: checks the data schema version, then starts the web server.
const config = require('./config');
const migrations = require('./migrations');

async function main() {
  const version = migrations.currentVersion();
  if (version === 0) {
    console.log('New install: initializing data files.');
    await migrations.run();
  } else if (version < migrations.LATEST_VERSION) {
    console.error(
      `\nYour data is at schema version ${version}, but this code needs version ${migrations.LATEST_VERSION}.\n` +
      'Run this first (it backs up your data before changing anything):\n\n' +
      '    npm run migrate\n\n' +
      'To preview the changes without applying them: npm run migrate -- --dry-run\n'
    );
    process.exit(1);
  } else if (version > migrations.LATEST_VERSION) {
    console.error(`Data schema version ${version} is newer than this code supports (${migrations.LATEST_VERSION}). Deploy the newer code.`);
    process.exit(1);
  }

  const admins = require('./lib/admins');
  if (admins.count() === 0) {
    console.warn('\nNo admin accounts exist yet, so nobody can sign in to /tabloadmin.');
    console.warn('Create the first one with:  npm run admin -- create <username> --role admin\n');
  }
  if (process.env.ADMIN_PASSWORD) {
    console.log('Note: ADMIN_PASSWORD in server/.env is no longer used (admins now sign in with a username). You can delete that line.');
  }

  const { createApp } = require('./app');
  const analytics = require('./analytics');
  const { app, sessionStore } = createApp();
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`TABLO running at http://${config.HOST}:${config.PORT}  (admin: /tabloadmin)`);
  });

  let closing = false;
  async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, saving and shutting down...`);
    server.close();
    await Promise.allSettled([sessionStore.close(), analytics.flush()]);
    process.exit(0);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
