const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'db.json');
const TYPES = ['blog', 'property', 'travel', 'car'];

function emptyDB() {
  return { blog: [], property: [], travel: [], car: [] };
}

function readDB() {
  if (!fs.existsSync(DB_PATH)) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify(emptyDB(), null, 2), 'utf8');
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    for (const t of TYPES) if (!Array.isArray(parsed[t])) parsed[t] = [];
    return parsed;
  } catch {
    return emptyDB();
  }
}

// Serialize writes so concurrent admin requests can't clobber each other.
let writeChain = Promise.resolve();
function writeDB(data) {
  writeChain = writeChain.then(() =>
    fs.promises.writeFile(DB_PATH, JSON.stringify(data, null, 2), 'utf8')
  );
  return writeChain;
}

module.exports = { readDB, writeDB, TYPES };
