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

const {
  confirmPublication,
  checkDownload,
  RegistryDelay,
} = require('../scripts/publish-angular.cjs');
const candidate = {
  ...p,
  previous: null,
  sha,
  integrity: 'expected',
  tarball: 'jcendal-nx-angular-generators-derived-18.0.0.tgz',
};
function timer() {
  let ms = 0;
  return {
    now: () => ms,
    sleep: async (delay) => {
      ms += delay;
    },
  };
}
test('processing can exceed 30 seconds and the tarball can lag behind its tag', async () => {
  const clock = timer();
  let downloads = 0;
  await confirmPublication(candidate, '1.4.1', {
    ...clock,
    read: async () => {
      if (clock.now() < 160000) return empty;
      const data = registry(sha);
      if (clock.now() < 180000) delete data['dist-tags'][p.tag];
      return data;
    },
    download: async () => {
      if (++downloads === 1) throw new RegistryDelay('HTTP 404');
    },
  });
  assert.equal(downloads, 2);
  assert.ok(clock.now() >= 180000);
});
test('a verification timeout is bounded and does not invoke publish', async () => {
  const clock = timer();
  await assert.rejects(
    confirmPublication(candidate, '1.4.1', {
      ...clock,
      read: async () => {
        throw new RegistryDelay('HTTP 503');
      },
    }),
    /30 minutes.*503/
  );
  assert.equal(clock.now(), 1800000);
});
test('registry conflicts and authentication errors fail without waiting', async () => {
  for (const [change, message] of [
    [(d) => (d['dist-tags'].latest = '2.0.0'), /latest changed/],
    [(d) => (d['dist-tags'][p.tag] = '18.0.1'), /Channel changed/],
    [
      (d) => (d.versions[p.version].releaseRevision = 'b'.repeat(40)),
      /Registry conflict/,
    ],
    [
      (d) => (d.versions[p.version].dist.integrity = 'bad'),
      /Registry conflict/,
    ],
    [
      () => {
        throw new Error('HTTP 403');
      },
      /403/,
    ],
  ]) {
    const clock = timer();
    await assert.rejects(
      confirmPublication(candidate, '1.4.1', {
        ...clock,
        read: async () => {
          const data = registry(sha);
          change(data);
          return data;
        },
      }),
      message
    );
    assert.equal(clock.now(), 0);
  }
});
test('only the exact npm tarball with the tested SHA-512 is accepted', async (t) => {
  const bytes = Buffer.from('tested archive');
  const profile = {
    ...candidate,
    integrity:
      'sha512-' +
      require('node:crypto')
        .createHash('sha512')
        .update(bytes)
        .digest('base64'),
  };
  // The registry strips the scope from the filename even though npm pack
  // includes it in the local archive name.
  const base =
    'https://registry.npmjs.org/@jcendal/nx-angular-generators-derived/-/';
  const url = base + 'nx-angular-generators-derived-18.0.0.tgz';
  const pkg = { dist: { tarball: url } };
  const mock = t.mock.method(global, 'fetch', async () => new Response(bytes));
  for (const tarball of [
    'https://example.invalid/other.tgz',
    base + profile.tarball,
    base + 'nx-angular-generators-derived-19.0.0.tgz',
    url.replace('@jcendal/', '@other/'),
    url + '?other',
  ]) {
    await assert.rejects(
      checkDownload({ dist: { tarball } }, profile),
      /Unexpected tarball/
    );
  }
  assert.equal(mock.mock.callCount(), 0);
  await checkDownload(pkg, profile);
  const [requestedUrl, options] = mock.mock.calls[0].arguments;
  assert.equal(requestedUrl, url);
  assert.equal(options.redirect, 'error');
  await assert.rejects(checkDownload(pkg, candidate), /digest mismatch/);
  mock.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  await assert.rejects(checkDownload(pkg, profile), RegistryDelay);
  mock.mock.mockImplementation(async () => new Response(null, { status: 403 }));
  await assert.rejects(checkDownload(pkg, profile), /HTTP 403/);
});
