// Customer accounts (public site sign-up/login), stored in data/users.json.
const { files } = require('./db');

function readUsers() {
  const list = files.users.get();
  return Array.isArray(list) ? list : [];
}

function writeUsers(data) {
  return files.users.save(data);
}

function publicUser(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

module.exports = { readUsers, writeUsers, publicUser };
