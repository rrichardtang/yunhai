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
// Matched against the path inside the repo, which may itself be cloned under a folder named src.
const SERVER_CODE = /^src\/(?!.*\.test\.js$).*\.js$/;
const APP_CODE = /^(src|shared|public)\/(?!.*\.test\.js$).*\.js$/;
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

const COORDINATE = '(\\b(lat|lng|lon)|[lL]atitude|[lL]ongitude|Lat|Lng)\\b';

// `except` lists the one module that implements the rule, never a caller that finds it inconvenient.
const RULES = [
  {
    id: 'L1', files: /\.(js|mjs|cjs)$/, except: /checkPractices(\.test)?\.js$/,
    inComments: true,
    pattern: /\b(TODO|FIXME|XXX|HACK)\b|[Nn]ot implemented|[Pp]laceholder stub/,
    fix: 'Finish the work or remove the marker. If the user asked for a stub, say so and proceed.'
  },
  {
    id: 'L2', files: SERVER_CODE,
    pattern: /^(?!.*asyncHandler\().*\basync\s*(function\s*\w*\s*)?\(\s*_?req\b/,
    fix: 'Wrap async handlers in asyncHandler(): a rejection outside their try/catch exits the process.'
  },
  {
    id: 'L3', files: SERVER_CODE, except: /^src\/services\/(jsonStore|jsonFileCache)\.js$/,
    pattern: /JSON\.parse\(\s*fs\.readFileSync|writeFile(Sync)?\(.*JSON\.stringify/,
    fix: 'Use readJson/writeJson from services/jsonStore.js: a corrupt file must not be overwritten.'
  },
  {
    id: 'L4', files: APP_CODE, except: /^src\/services\/geo\.js$/,
    pattern: new RegExp([
      `\\b(Number|parseFloat)\\([^()]*${COORDINATE}[^()]*\\)`,
      `\\[[^\\]]*${COORDINATE}[^\\]]*\\]\\.map\\(Number\\)`,
      `[=(,:?[]\\s*\\+[\\w.?]*${COORDINATE}`
    ].join('|')),
    fix: 'Number(null) is 0, a real location. Use toCoords (services/geo.js) or normalizeCoordinate (cityPlanner.js).'
  },
  {
    id: 'L5', files: SERVER_CODE,
    pattern: /new Date\([^(),]+,[^,]+,|new Date\(`[^`]*\}T[^`]*(?<!Z)`\)|new Date\([^()]*\+\s*['"`]T[^)]*(?<!Z['"`])\)/,
    fix: "This builds the server's local time. Use the city's timezone (calendarSync.js zonedInstant) or Date.UTC."
  },
  {
    id: 'L6', files: SERVER_CODE, except: /^src\/(services\/scheduledDays|itineraryStore|routes\/itinerary)\.js$/,
    pattern: /\bitinerary\??\.days\b(?!\??\.length)|\{[^}]*\bdays\b[^}]*\}\s*=\s*itinerary\b/,
    fix: 'Autosave stores days without activities. Read scheduledDays(itinerary) instead.'
  },
  {
    id: 'L9', files: APP_CODE, except: /^src\/services\/changeVenue\.js$/,
    pattern: /\.name\s*[!=]==\s*(activity|original|a)\??\.name\b|\.venue_name\s*(\|\||\?\?|[!=]==)\s*\(?(activity|original|a)\??\.venue_name\b/,
    fix: 'A label does not say whether the venue changed, and a null venue is an answer. Use venueAfter() in services/changeVenue.js.'
  },
  {
    id: 'L11', files: APP_CODE,
    pattern: /\b(document|window)\.addEventListener\(\s*['"](mouse|pointer|touch)\w+['"],\s*(async\s*)?(\(|function\b|\w+\s*=>)/,
    fix: 'Nothing can remove this listener, so it runs during every later drag. Name it, add it when the gesture starts and remove it when it ends.'
  },
  {
    id: 'L13', files: APP_CODE, except: /^shared\/timeHelpers\.js$/,
    pattern: /minutesFromTime\([^()]*end[^()]*\)\s*[-<>]=?\s*minutesFromTime\(/i,
    fix: 'Wrong for an end past midnight, and a blank time reads as 09:00. Use minutesBetween (shared/timeHelpers.js).'
  }
];

const pathInRepo = (file, root) => path.relative(root, file).split(path.sep).join('/');

function violations(filePath, root = ROOT) {
  const repoPath = pathInRepo(filePath, root);
  const rules = RULES.filter(({ files, except }) => files.test(repoPath) && !except?.test(repoPath));
  if (!rules.length || !fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split('\n').flatMap((line, i) => rules
    .filter(({ pattern, inComments }) => pattern.test(line) && (inComments || !COMMENT.test(line)))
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

// `lastActivity.timestamp`, `activity.js` and calls such as `activity.toString()` are not activity fields.
const ACTIVITY_FIELD = /\b(?:a|(?!last|recent)[a-z]+A)ctivity\)?\??\.(?!js\b|length\b)(\w+)\b(?!\s*\()/g;

// A field nobody classified is how an old venue's photo, then its tips, survived a change of venue.
function unclassifiedFields(sources, root) {
  const used = sources
    .filter(({ file }) => APP_CODE.test(pathInRepo(file, root)))
    .flatMap(({ file, text }) => text.split('\n').flatMap((line, i) => (COMMENT.test(line) ? [] : [...line.matchAll(ACTIVITY_FIELD)])
      .map(([, field]) => ({ file, text: field, line: i + 1 }))));
  if (!used.length) return [];
  const { CLASSIFIED_FIELDS } = require(path.join(root, 'src', 'services', 'changeVenue.js'));
  return used.filter(({ text }) => !CLASSIFIED_FIELDS.has(text)).map((field) => ({
    ...field, id: 'L10',
    fix: 'New activity field: say in services/changeVenue.js what happens to it when the venue changes.'
  }));
}

// state.x = opened.x || state.x: when the opened trip has no x, it silently gets the last trip's.
function leftoverFallbacks(sources, root) {
  return sources
    .filter(({ file }) => APP_CODE.test(pathInRepo(file, root)))
    .flatMap(({ file, text }) => [...text.matchAll(/^(?:async )?function hydrate\w*\([\s\S]*?^}/gm)]
      .flatMap((body) => [...body[0].matchAll(/\bstate\.(\w+)\s*=(?!=)[^;]*?(?:\|\||\?\?|:)\s*state\.\1\b/g)]
        .map((m) => ({
          id: 'L12', file, line: lineOf(text, body.index + m.index), text: `state.${m[1]}`,
          fix: "Falls back to the previous trip's value. Use an empty default."
        }))));
}

function testOnlyModules(sources, root) {
  const production = sources.filter(({ file }) => !TEST_FILE.test(file));
  const required = new Set(production.flatMap(({ file, text }) => [...text.matchAll(/require\('(\.[^']+)'\)/g)]
    .map(([, target]) => path.resolve(path.dirname(file), target))
    .flatMap((target) => [target, `${target}.js`, path.join(target, 'index.js')])));
  return production
    .filter(({ file }) => SERVER_CODE.test(pathInRepo(file, root)) && path.basename(file) !== 'server.js' && !required.has(path.resolve(file)))
    .map(({ file }) => ({
      id: 'L8', file, line: 1, text: path.basename(file),
      fix: 'No production code loads this module, so its tests prove nothing. Test the live code and delete it.'
    }));
}

function repoViolations(root = ROOT) {
  const sources = readSources(root);
  return [
    ...sources.flatMap(({ file }) => violations(file, root)),
    ...deadFunctions(sources),
    ...testOnlyModules(sources, root),
    ...unclassifiedFields(sources, root),
    ...leftoverFallbacks(sources, root)
  ];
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
