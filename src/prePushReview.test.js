const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { isPushCommand, reviewIsCurrent, checklistProblems } = require('../scripts/prePushReview');

const HEAD = 'a'.repeat(40);
const receipt = (sha) => JSON.stringify({ sha, branch: 'x', reviewedAt: '2026-08-17T00:00:00Z' });

test('recognises a push however it is written', () => {
  for (const command of [
    'git push',
    'git push -u origin feature/x',
    'git push --force-with-lease',
    'git -C /repo push',
    'git --no-pager push',
    '  git push  ',
    'cd /tmp && git push',
    'npm test; git push',
    'git fetch origin && git rebase main && git push -u origin hotfix',
    '(git push)',
    'GIT_TRACE=1 git push',
    'env FOO=1 /usr/bin/git push',
    'for i in 1 2 3; do git push && break; sleep 2; done',
    'if true; then git push; fi',
    '{ git push; }',
    '! git push',
    'until git push; do sleep 1; done',
    'sudo -E git push',
    'timeout 60 git push',
    'nohup git push &',
    'git \\\n  push'
  ]) {
    assert.equal(isPushCommand(command), true, command);
  }
});

test('leaves every other command alone', () => {
  for (const command of [
    'git status',
    'git fetch origin',
    'git log --oneline',
    'npm test',
    'pushd /tmp',
    // The word appearing as data is not an invocation — a guard that trips on these gets
    // switched off, taking the real check with it.
    'echo "run git push when ready"',
    'grep -r "git push" docs/',
    // Chaining operators inside a quoted string must not be split on: this exact shape blocked a
    // command that never pushed, because the split exposed the tail as its own segment.
    "node -e \"const cases=['a && git push origin main']\"",
    'echo "deploy: build && git push"',
    ''
  ]) {
    assert.equal(isPushCommand(command), false, command);
  }
});

test('still sees a real push that carries quoted arguments', () => {
  assert.equal(isPushCommand('git push origin "main"'), true);
  assert.equal(isPushCommand('cd "/my dir" && git push'), true);
});

test('handles a missing or malformed command without throwing', () => {
  assert.equal(isPushCommand(undefined), false);
  assert.equal(isPushCommand(null), false);
});

test('accepts a receipt only when it matches the exact commit being pushed', () => {
  assert.equal(reviewIsCurrent(receipt(HEAD), HEAD), true);
});

test('rejects a receipt left behind by an earlier commit', () => {
  assert.equal(reviewIsCurrent(receipt('b'.repeat(40)), HEAD), false);
});

test('rejects a missing, empty, or unreadable receipt', () => {
  assert.equal(reviewIsCurrent('', HEAD), false);
  assert.equal(reviewIsCurrent('not json at all', HEAD), false);
  assert.equal(reviewIsCurrent('{}', HEAD), false);
  assert.equal(reviewIsCurrent(receipt(HEAD), ''), false);
});

test('a review is recorded only when every checklist item is answered for this commit', () => {
  const checklist = '# List\n### C1 First\ntext\n### C2 Second\n';
  const problems = (answers) => checklistProblems(checklist, answers, HEAD);
  const reviewed = `REVIEWED ${HEAD.slice(0, 8)}`;

  assert.deepEqual(problems(`${reviewed}\nC1: pass - app.js:10\nC2: n/a - no deletes`), []);
  assert.deepEqual(problems(`${reviewed}\nC1: pass - app.js:10`), ['C2 needs exactly one answer']);
  assert.deepEqual(problems(`${reviewed}\nC1: pass\nC2: n/a - none`), ['C1 has no evidence']);
  for (const hedge of ['pass/fail', 'pass-fail']) {
    assert.deepEqual(problems(`${reviewed}\nC1: ${hedge} - x\nC2: n/a - none`), ['C1 needs exactly one answer']);
  }
  assert.deepEqual(problems(`${reviewed}\nC1: fail - app.js:10\nC2: n/a - none`), ['C1 failed: app.js:10']);
  assert.equal(problems(`REVIEWED ${'b'.repeat(8)}\nC1: pass - x\nC2: pass - y`).length, 1);
  assert.equal(problems('').length, 3);
});

test('the gate sees every item in the real checklist', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', '.claude', 'agent-notes', 'review-checklist.md'), 'utf8');
  assert.equal(checklistProblems(text, `REVIEWED ${HEAD}`, HEAD).length, text.match(/^### /gm).length);
});

const browserTests = (command) => JSON.stringify({ scripts: { 'test:browser': command } });

function scratchRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const put = (name, body) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), body);
  };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' });
  const gate = (args, input) => spawnSync('node', ['scripts/prePushReview.js', ...args], { cwd: root, input, encoding: 'utf8' });
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'x'); };

  for (const name of ['prePushReview.js', 'checkPractices.js']) put(`scripts/${name}`, fs.readFileSync(path.join(__dirname, '..', 'scripts', name)));
  put('.claude/agent-notes/review-checklist.md', '### C1 Only\n');
  put('.gitignore', '.claude/pre-push-review.json\n');
  put('package.json', browserTests('echo ℹ pass 1'));
  put('src/server.js', 'const a = 1;\n');
  git('init', '-q', '-b', 'main');
  commit();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const push = () => gate([], JSON.stringify({ tool_input: { command: 'git push' } })).status;
  return { root, put, git, gate, commit, push };
}

test('the gate opens only for a clean, reviewed commit, and a crash keeps it shut', () => {
  const { root, put, gate, commit, push, git } = scratchRepo();
  assert.equal(gate(['--record', '--docs-only']).status, 1, 'nothing to push');
  assert.equal(push(), 2, 'unreviewed');

  const sha = git('rev-parse', 'HEAD').toString().trim();
  assert.equal(gate(['--record'], `REVIEWED ${sha}\nC1: pass - server.js:1`).status, 0);
  assert.equal(push(), 0, 'reviewed');

  put('src/server.js', 'const a = 2;\n');
  assert.equal(push(), 2, 'uncommitted code');
  commit();
  assert.equal(push(), 2, 'new commit');

  put('scripts/checkPractices.js', 'throw new Error("broken rule");\n');
  commit();
  assert.equal(push(), 2, 'crashing lint');
  fs.rmSync(root, { recursive: true });
});

test('a review is recorded only when browser tests ran and passed on the commit', () => {
  const { root, put, git, gate, commit, push } = scratchRepo();
  const record = () => {
    const sha = git('rev-parse', 'HEAD').toString().trim();
    return gate(['--record'], `REVIEWED ${sha}\nC1: pass - server.js:1`);
  };
  for (const command of ['echo ℹ pass 1; exit 1', 'echo ℹ pass 0']) {
    put('package.json', browserTests(command));
    commit();
    assert.match(record().stderr, /browser tests failed, or none ran:\nℹ pass/, command);
  }
  put('package.json', browserTests('echo ℹ pass 1'));
  assert.match(record().stderr, /commit or stash/, 'the fix is not in the commit');
  assert.equal(push(), 2);
  commit();
  assert.equal(record().status, 0);
  fs.rmSync(root, { recursive: true });
});

test('--docs-only accepts Markdown and refuses code renamed to look like it', () => {
  const { root, put, git, gate, commit } = scratchRepo();
  put('docs/é.md', 'x\n');
  commit();
  assert.equal(gate(['--record', '--docs-only']).status, 0);
  git('mv', 'src/server.js', 'src/server.md');
  commit();
  assert.equal(gate(['--record', '--docs-only']).status, 1);
  fs.rmSync(root, { recursive: true });
});
