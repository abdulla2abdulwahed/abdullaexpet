const fs = require('fs');
const path = require('path');

const USERS_PATH = path.join(__dirname, 'data', 'users.json');

function readUsers() {
  if (!fs.existsSync(USERS_PATH)) writeUsers([]);
  const raw = fs.readFileSync(USERS_PATH, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Serialize writes so concurrent signups/edits can't clobber each other.
let writeChain = Promise.resolve();
function writeUsers(data) {
  writeChain = writeChain.then(() =>
    fs.promises.writeFile(USERS_PATH, JSON.stringify(data, null, 2), 'utf8')
  );
  return writeChain;
}

function publicUser(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

module.exports = { readUsers, writeUsers, publicUser };
