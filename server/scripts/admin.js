#!/usr/bin/env node
// Admin account management from the server's command line.
//
//   npm run admin -- list
//   npm run admin -- create <username> [--role admin|editor]   (asks for a password)
//   npm run admin -- passwd <username>                         (asks for a new password)
//   npm run admin -- role <username> admin|editor
//   npm run admin -- reset-2fa <username>                      (lost phone)
//   npm run admin -- delete <username>
//
// Passwords are typed at a hidden prompt, or piped in:  echo 'pw' | npm run admin -- create bob
// Lockouts from failed logins clear after 15 minutes or on server restart.
const readline = require('readline');
const migrations = require('../migrations');
const admins = require('../lib/admins');

function usage() {
  console.log(`Usage:
  npm run admin -- list
  npm run admin -- create <username> [--role admin|editor]
  npm run admin -- passwd <username>
  npm run admin -- role <username> admin|editor
  npm run admin -- reset-2fa <username>
  npm run admin -- delete <username>`);
  process.exit(1);
}

let pipedLines = null;
async function readPiped() {
  if (pipedLines) return pipedLines;
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  pipedLines = Buffer.concat(chunks).toString('utf8').split(/\r?\n/);
  return pipedLines;
}

async function askHidden(question) {
  if (!process.stdin.isTTY) {
    const lines = await readPiped();
    return lines.shift() || '';
  }
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.stdoutMuted = false;
    rl._writeToOutput = function (s) {
      if (!rl.stdoutMuted) rl.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl.stdoutMuted = true;
  });
}

async function askNewPassword(username) {
  const pw = await askHidden(`New password for ${username} (min 10 characters): `);
  admins.validatePassword(pw, username);
  if (process.stdin.isTTY) {
    const again = await askHidden('Repeat the password: ');
    if (again !== pw) throw new Error('The passwords did not match');
  }
  return pw;
}

function requireUser(name) {
  const a = admins.findByUsername(name);
  if (!a) throw new Error(`No admin account named "${name}"`);
  return a;
}

(async () => {
  if (migrations.currentVersion() > 0 && migrations.pending().length) {
    throw new Error('Run "npm run migrate" first.');
  }
  const [cmd, name, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'list': {
      const list = admins.all();
      if (!list.length) console.log('No admin accounts yet.');
      for (const a of list) {
        const last = a.lastLoginAt ? new Date(a.lastLoginAt).toISOString().slice(0, 16).replace('T', ' ') : 'never';
        console.log(`${a.username.padEnd(20)} ${a.role.padEnd(7)} 2FA:${a.totpEnabled ? 'on ' : 'off'}  last sign-in: ${last}`);
      }
      break;
    }
    case 'create': {
      if (!name) usage();
      const roleIdx = rest.indexOf('--role');
      // The very first account is always an admin, otherwise nobody could manage users.
      const role = roleIdx >= 0 ? rest[roleIdx + 1] : admins.count() === 0 ? 'admin' : 'editor';
      const pw = await askNewPassword(admins.normalizeUsername(name));
      const a = await admins.create({ username: name, password: pw, role, createdBy: 'cli' });
      console.log(`Created ${a.role} account "${a.username}". Sign in at /tabloadmin.`);
      break;
    }
    case 'passwd': {
      if (!name) usage();
      const a = requireUser(name);
      const pw = await askNewPassword(a.username);
      await admins.setPassword(a.id, pw);
      console.log(`Password changed for "${a.username}". Their other sessions are signed out.`);
      break;
    }
    case 'role': {
      if (!name || !rest[0]) usage();
      const a = requireUser(name);
      await admins.setRole(a.id, rest[0]);
      console.log(`"${a.username}" is now ${rest[0]}.`);
      break;
    }
    case 'reset-2fa': {
      if (!name) usage();
      const a = requireUser(name);
      await admins.disableTotp(a.id);
      console.log(`Two-factor sign-in turned off for "${a.username}". They can turn it on again from the panel.`);
      break;
    }
    case 'delete': {
      if (!name) usage();
      const a = requireUser(name);
      await admins.remove(a.id);
      console.log(`Deleted admin account "${a.username}".`);
      break;
    }
    default:
      usage();
  }
})().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
