#!/usr/bin/env node
// PreToolUse hook: holds `git push` until the lint rules pass and the felix-the-fixer subagent has
// answered every item of the review checklist for the exact code being pushed. The receipt is keyed
// on HEAD, so a new commit invalidates it automatically — what gets reviewed is a code state, not a
// session.
//
// Reads the hook payload on stdin, exits 2 with instructions when the push may not go ahead, which
// feeds the block back into the session. `--record` reads felix's answers on stdin and writes the
// receipt for the current HEAD; `--record --docs-only` needs no answers but accepts only Markdown.
// Browser tests run when recording, not in the hook: a hook that times out would let the push through.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const RECEIPT = path.join(__dirname, '..', '.claude', 'pre-push-review.json');
const CHECKED_PATHS = ['src', 'scripts', 'shared', 'public', 'browser', 'package.json', '.claude/agent-notes/review-checklist.md'];
const CHECKLIST = path.join(__dirname, '..', '.claude', 'agent-notes', 'review-checklist.md');

// Global git flags that consume the token after them, so `git -C /repo push` still resolves to
// `push` rather than stopping at the path.
const FLAGS_TAKING_A_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);

// Shell keywords, wrappers with their flags and durations, and variable assignments.
const BEFORE_A_COMMAND = /^(sudo|env|command|exec|time|timeout|nohup|xargs|if|then|else|elif|while|until|do|!|\{|-\S*|\d+[smhd]?|\w+=\S*)$/;

function firstGitSubcommand(segment) {
  const tokens = segment.trim().split(/\s+/);
  while (tokens.length && BEFORE_A_COMMAND.test(tokens[0])) tokens.shift();
  if (path.basename(tokens.shift() || '') !== 'git') return '';
  while (tokens.length) {
    const token = tokens[0];
    if (!token.startsWith('-')) return token;
    tokens.shift();
    if (FLAGS_TAKING_A_VALUE.has(token)) tokens.shift();
  }
  return '';
}

// Split on the operators that chain commands so `cd x && git push` is still seen as a push. A
// narrower prefix check reads fine and fails silently, which is the worst property for a guard.
// Quoted spans go first: without that, splitting cuts through a string that merely contains
// "&& git push" and blocks a command that never pushes. A guard that cries wolf gets switched off,
// taking the real check with it.
function isPushCommand(command) {
  return String(command || '')
    .replace(/\\\n/g, ' ')
    .replace(/'[^']*'|"[^"]*"/g, ' ')
    .split(/[&|;()`\n]/)
    .some((segment) => firstGitSubcommand(segment) === 'push');
}

function reviewIsCurrent(receiptText, headSha) {
  if (!receiptText || !headSha) return false;
  try {
    return JSON.parse(receiptText).sha === headSha;
  } catch {
    return false;
  }
}

function checklistProblems(checklistText, answersText, headSha) {
  const ids = [...checklistText.matchAll(/^### (C\d+)\b/gm)].map((m) => m[1]);
  if (!ids.length) return ['the checklist has no items'];
  const reviewed = answersText.match(/^\s*REVIEWED ([0-9a-f]{7,40})\b/m)?.[1];
  const wrongCommit = !reviewed || !headSha.startsWith(reviewed)
    ? [`first line must be "REVIEWED ${headSha.slice(0, 8)}"`]
    : [];
  return wrongCommit.concat(ids.flatMap((id) => {
    const answers = [...answersText.matchAll(new RegExp(`^\\s*${id}: *(pass|n/a|fail)(?=\\s|$)[^\\w\\n]*(.*)$`, 'gim'))];
    if (answers.length !== 1) return [`${id} needs exactly one answer`];
    const [, verdict, evidence] = answers[0];
    if (verdict.toLowerCase() === 'fail') return [`${id} failed: ${evidence}`];
    return evidence.trim() ? [] : [`${id} has no evidence`];
  }));
}

function git(...args) {
  return execFileSync('git', args, { cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function readReceipt() {
  return fs.existsSync(RECEIPT) ? fs.readFileSync(RECEIPT, 'utf8') : '';
}

function pushRange() {
  try {
    return `${git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')}..HEAD`;
  } catch {
    return 'origin/main..HEAD';
  }
}

function browserTestProblems() {
  const { status, stdout, stderr } = spawnSync('npm', ['run', '-s', 'test:browser'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  const ranAndPassed = status === 0 && /^ℹ pass [1-9]/m.test(stdout);
  return ranAndPassed ? [] : [`browser tests failed, or none ran:\n${stdout}${stderr}`];
}

function uncommittedCode() {
  return git('status', '--porcelain', '--', ...CHECKED_PATHS);
}

function recordProblems(headSha, docsOnly) {
  if (!docsOnly) {
    const unanswered = checklistProblems(fs.readFileSync(CHECKLIST, 'utf8'), fs.readFileSync(0, 'utf8'), headSha);
    if (unanswered.length) return unanswered;
    const uncommitted = uncommittedCode();
    return uncommitted ? [`commit or stash these first:\n${uncommitted}`] : browserTestProblems();
  }
  const changed = git('diff', '--name-only', '--no-renames', '-z', pushRange()).split('\0').filter(Boolean);
  if (!changed.length) return ['nothing to push, so nothing to record'];
  return changed.filter((file) => !file.endsWith('.md')).map((file) => `${file} is not documentation`);
}

function record() {
  const sha = git('rev-parse', 'HEAD');
  const problems = recordProblems(sha, process.argv.includes('--docs-only'));
  if (problems.length) {
    process.stderr.write(`Review not recorded:\n${problems.map((p) => `  ${p}\n`).join('')}`);
    process.exitCode = 1;
    return;
  }
  const receipt = { sha, branch: git('rev-parse', '--abbrev-ref', 'HEAD'), reviewedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(RECEIPT), { recursive: true });
  fs.writeFileSync(RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(`Recorded pre-push review for ${receipt.sha.slice(0, 8)} on ${receipt.branch}.\n`);
}

function main(payload) {
  if (!isPushCommand(payload?.tool_input?.command)) return 0;
  try {
    return checkPush();
  } catch (error) {
    // Only exit code 2 blocks, so a crash here would otherwise wave the push through.
    process.stderr.write(`Push blocked: the review gate itself failed. Fix it first.\n${error.stack}\n`);
    return 2;
  }
}

function checkPush() {
  const uncommitted = uncommittedCode();
  if (uncommitted) {
    process.stderr.write(`Push blocked: commit or stash these first, so what is checked is what is pushed.\n${uncommitted}\n`);
    return 2;
  }

  const { repoViolations, report } = require('./checkPractices');
  const found = repoViolations();
  if (found.length) {
    process.stderr.write(`Push blocked. ${report(found)}`);
    return 2;
  }

  const headSha = git('rev-parse', 'HEAD');
  if (reviewIsCurrent(readReceipt(), headSha)) return 0;

  process.stderr.write(
    `Push blocked: ${headSha.slice(0, 8)} has not been reviewed.\n` +
    `Run the felix-the-fixer subagent over ${pushRange()} and tell it to answer every item in\n` +
    '.claude/agent-notes/review-checklist.md. It records the review itself once every item passes;\n' +
    'fix anything it fails and run it again on the new commit.\n' +
    'A push that changes only Markdown needs no review: node scripts/prePushReview.js --record --docs-only\n'
  );
  return 2;
}

if (require.main === module) {
  if (process.argv.includes('--record')) {
    record();
  } else {
    let stdin = '';
    process.stdin.on('data', (chunk) => { stdin += chunk; });
    process.stdin.on('end', () => {
      let payload = null;
      try {
        payload = JSON.parse(stdin);
      } catch {
        process.exit(0);
      }
      process.exit(main(payload));
    });
  }
}

module.exports = { isPushCommand, reviewIsCurrent, checklistProblems };
