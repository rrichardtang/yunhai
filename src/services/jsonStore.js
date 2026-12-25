const fs = require('fs');
const path = require('path');

// An unparseable file is set aside, not treated as empty in place: the next write would otherwise
// replace every user's data with the fallback. Read errors other than "missing" propagate.
function readJson(filePath, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(raw) ?? fallback;
  } catch {
    const aside = `${filePath}.corrupt-${Date.now()}`;
    fs.renameSync(filePath, aside);
    console.error(`[json-store] ${path.basename(filePath)} is not valid JSON; moved to ${aside}`);
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, filePath);
}

module.exports = { readJson, writeJson };
