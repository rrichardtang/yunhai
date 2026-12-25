#!/usr/bin/env node
// The mechanical half of the review checklist (.claude/agent-notes/review-checklist.md): every past
// bug whose shape a machine can recognise without guessing. Anything that needs judgement belongs in
// the checklist instead; a checker that cries wolf gets switched off, taking the real checks with it.
//
// Runs three ways: as a PostToolUse hook on the file just written (exit 2 feeds findings back into
// the session), over the whole repo from prePushReview.js and `npm test`, and by hand with `--all`.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SOURCE_DIRS = ['src', 'scripts', 'shared', 'public'];
const TEST_FILE = /\.test\.js$/;
const SERVER_CODE = /(^|\/)src\/(?!.*\.test\.js$).*\.js$/;
const APP_CODE = /(^|\/)(src|shared|public)\/(?!.*\.test\.js$).*\.js$/;

// `except` lists the one module that implements the rule, never a caller that finds it inconvenient.
const RULES = [
  {
    id: 'L1', files: /\.(js|mjs|cjs)$/, except: /checkPractices(\.test)?\.js$/,
    pattern: /\b(TODO|FIXME|XXX|HACK)\b|not implemented|placeholder stub/i,
    fix: 'Finish the work or remove the marker. If the user asked for a stub, say so and proceed.'
  },
  {
    id: 'L2', files: SERVER_CODE,
    pattern: /\bapp\.(get|post|put|patch|delete|use|all)\((?!.*asyncHandler\().*\basync\b/,
    fix: 'Wrap async handlers in asyncHandler(): a rejection outside their try/catch exits the process.'
  },
  {
    id: 'L3', files: SERVER_CODE, except: /services\/(jsonStore|jsonFileCache)\.js$/,
    pattern: /JSON\.parse\(\s*fs\.readFileSync|writeFile(Sync)?\(.*JSON\.stringify/,
    fix: 'Use readJson/writeJson from services/jsonStore.js: a corrupt file must not be overwritten.'
  },
  {
    id: 'L4', files: APP_CODE,
    pattern: /\b(Number|parseFloat)\([^()]*(\b(lat|lng|lon)|[lL]atitude|[lL]ongitude|Lat|Lng)\b[^()]*\)/,
    fix: 'Number(null) is 0, a real location. Use toCoords (services/geo.js) or normalizeCoordinate (cityPlanner.js).'
  },
  {
    id: 'L5', files: SERVER_CODE,
    pattern: /new Date\([^(),]+,[^,]+,|new Date\(`[^`]*T\d\d:\d\d(:\d\d)?`\)/,
    fix: "This builds the server's local time. Use the city's timezone (calendarSync.js zonedInstant) or Date.UTC."
  },
  {
    id: 'L6', files: SERVER_CODE, except: /(services\/scheduledDays|itineraryStore|routes\/itinerary)\.js$/,
    pattern: /\bitinerary\??\.days\b/,
    fix: 'Autosave stores days without activities. Read scheduledDays(itinerary) instead.'
  }
];

function violations(filePath) {
  const rules = RULES.filter(({ files, except }) => files.test(filePath) && !except?.test(filePath));
  if (!rules.length || !fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split('\n').flatMap((line, i) => rules
    .filter(({ pattern }) => pattern.test(line))
    .map(({ id, fix }) => ({ id, fix, file: filePath, line: i + 1, text: line.trim() })));
}

function readSources(root) {
  return SOURCE_DIRS
    .map((dir) => path.join(root, dir))
    .filter((dir) => fs.existsSync(dir))
    .flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((name) => path.join(dir, name)))
    .filter((file) => /\.(js|html)$/.test(file))
    .map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

function deadFunctions(sources) {
  const uses = new Map();
  for (const { text } of sources) {
    const withoutExports = text.replace(/module\.exports = \{[^}]*\}/g, '');
    for (const word of withoutExports.match(/[\w$]+/g) || []) uses.set(word, (uses.get(word) || 0) + 1);
  }
  return sources.flatMap(({ file, text }) => [...text.matchAll(/^[ \t]*(?:async )?function (\w+)/gm)]
    .filter(([, name]) => uses.get(name) === 1)
    .map((m) => ({
      id: 'L7', file, line: lineOf(text, m.index), text: m[1], fix: 'Nothing calls this function. Delete it.'
    })));
}

function testOnlyModules(sources) {
  const production = sources.filter(({ file }) => !TEST_FILE.test(file));
  const required = new Set(production.flatMap(({ file, text }) => [...text.matchAll(/require\('(\.[^']+)'\)/g)]
    .map(([, target]) => path.resolve(path.dirname(file), target))
    .flatMap((target) => [target, `${target}.js`, path.join(target, 'index.js')])));
  return production
    .filter(({ file }) => SERVER_CODE.test(file) && path.basename(file) !== 'server.js' && !required.has(path.resolve(file)))
    .map(({ file }) => ({
      id: 'L8', file, line: 1, text: path.basename(file),
      fix: 'No production code loads this module, so its tests prove nothing. Test the live code and delete it.'
    }));
}

function repoViolations(root = ROOT) {
  const sources = readSources(root);
  return [...sources.flatMap(({ file }) => violations(file)), ...deadFunctions(sources), ...testOnlyModules(sources)];
}

function report(found) {
  return `Lint checklist (.claude/agent-notes/review-checklist.md):\n${found
    .map(({ id, file, line, text, fix }) => `  ${id} ${path.relative(ROOT, file)}:${line}  ${text.slice(0, 100)}\n     ${fix}\n`)
    .join('')}`;
}

function check(found) {
  if (!found.length) return 0;
  process.stderr.write(report(found));
  return 2;
}

if (require.main === module) {
  if (process.argv.includes('--all')) {
    process.exitCode = check(repoViolations());
  } else {
    let stdin = '';
    process.stdin.on('data', (chunk) => { stdin += chunk; });
    process.stdin.on('end', () => {
      let payload = null;
      try {
        payload = JSON.parse(stdin);
      } catch {
        return;
      }
      const filePath = payload?.tool_input?.file_path;
      process.exitCode = filePath ? check(violations(filePath)) : 0;
    });
  }
}

module.exports = { RULES, violations, repoViolations, report };
