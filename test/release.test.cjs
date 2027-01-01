const test = require('node:test');
const assert = require('node:assert/strict');
const { state } = require('../scripts/publish-angular.cjs');
const { prepare, validate, select } = require('../scripts/release-plan.cjs');
const config = require('../angular-releases.json');
const sha = 'a'.repeat(40);
const empty = { versions: {}, 'dist-tags': { latest: '1.4.1' } };
const p = config[0];
function registry(revision) {
  return {
    versions: {
      [p.version]: {
        ...p,
        angularMajor: p.angular,
        releaseRevision: revision,
        releaseChannel: p.tag,
        dist: { integrity: 'expected' },
      },
    },
    'dist-tags': { [p.tag]: p.version, latest: '1.4.1' },
  };
}
test('first merge publishes five separate profiles, leaving latest unchanged', () => {
  const rows = prepare([], true, empty, sha);
  assert.deepEqual(
    rows.map((x) => x.tag),
    ['angular-18', 'angular-19', 'angular-20', 'angular-21', 'angular-22']
  );
  assert.ok(rows.every((x) => x.publish && state(empty, x) === 'pending'));
});
test('allow unrelated version, prerelease and tag via the PR', () => {
  const row = select(
    { ...p, version: '2.0.0-rc.4', tag: 'experimental' },
    empty,
    sha,
    true,
    false
  );
  assert.equal(row.version, '2.0.0-rc.4');
  assert.equal(row.tag, 'experimental');
  validate('3.0.1', 'latest', 19);
  for (const tag of ['', '1.0', 'v2', '--flag', 'bad tag'])
    assert.throws(() => validate('2.4.0', tag, 21));
  assert.throws(() => validate('invalid', 'beta', 21));
});
test('next code merge bumps automatically and accepts an existing tag', () => {
  const data = registry('b'.repeat(40));
  const row = select(p, data, sha, false, true);
  assert.equal(row.version, '18.0.1');
  assert.equal(state(data, row), 'pending');
  assert.throws(() => select(p, data, sha, true, false), /already exists/);
});
test('a change to one profile only releases that profile', () => {
  const before = structuredClone(config);
  before[2].tag = 'old';
  assert.deepEqual(
    prepare(before, false, empty, sha)
      .filter((x) => x.publish)
      .map((p) => p.angular),
    [20]
  );
  assert.ok(prepare(config, false, empty, sha).every((p) => !p.publish));
});
test('a retry recognizes the exact published artifact and rejects drift', () => {
  const data = registry(sha);
  const retry = select(p, data, sha, false, true);
  assert.equal(retry.version, p.version);
  assert.equal(
    state(data, { ...retry, sha, integrity: 'expected' }),
    'published'
  );
  assert.throws(
    () => state(data, { ...retry, sha, integrity: 'other' }),
    /conflict/
  );
  data['dist-tags'][p.tag] = '20.0.0';
  assert.throws(() => select(p, data, sha, false, true), /moved/);
});
