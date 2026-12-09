#!/usr/bin/env node
// Usage: npm run backup
// Copies every data file (listings, admins, customers, analytics...) into
// server/data/backups/manual-<time>/. Session data is skipped on purpose.
// Uploaded photos/videos are NOT copied here (they can be large); back up
// server/uploads/ with the tar command in DEPLOY.md.
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { backupDataFiles } = require('../lib/store');

const result = backupDataFiles(config.DATA_DIR, 'manual');
const sessions = path.join(result.dir, 'sessions.json');
if (fs.existsSync(sessions)) fs.unlinkSync(sessions);
console.log(`Backed up ${result.files.filter((f) => f !== 'sessions.json').length} data file(s) to ${result.dir}`);
