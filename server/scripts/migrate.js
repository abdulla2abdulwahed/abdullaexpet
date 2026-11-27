#!/usr/bin/env node
// Usage:  npm run migrate                 back up, then upgrade the data files
//         npm run migrate -- --dry-run    show what would change, change nothing
const migrations = require('../migrations');

(async () => {
  const dryRun = process.argv.includes('--dry-run');
  const result = await migrations.run({ dryRun });
  if (result.summary) {
    console.log('\n' + result.summary.join('\n'));
    if (result.backupDir) console.log(`\nThis report was also saved to ${result.backupDir}/MIGRATION-REPORT.txt`);
  }
})().catch((err) => {
  console.error(`Migration failed: ${err.message}`);
  console.error('No schema version was recorded, so it is safe to fix the problem and run it again.');
  process.exit(1);
});
