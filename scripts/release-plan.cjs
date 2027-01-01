const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const semver = require('semver');
const { metadata, checkFile, state } = require('./publish-angular.cjs');
const config = require('../angular-releases.json');
const consumers = require('../test/versions.json');

function validate(version, tag, angular) {
  if (!['18', '19', '20', '21', '22'].includes(String(angular)))
    throw new Error('Unsupported Angular profile');
  if (typeof version !== 'string' || semver.valid(version) !== version)
    throw new Error(
      'Use an exact npm version, including an optional prerelease.'
    );
  if (
    typeof tag !== 'string' ||
    !tag ||
    tag.trim() !== tag ||
    tag.startsWith('-') ||
    encodeURIComponent(tag) !== tag ||
    semver.validRange(tag) !== null
  )
    throw new Error('Invalid npm dist-tag.');
}

function select(profile, registry, sha, changed, codeChanged) {
  const { version, tag, angular } = profile;
  validate(version, tag, angular);
  const current = registry['dist-tags'][tag] ?? null;
  const pkg = registry.versions[current];
  const same = Object.values(registry.versions).find(
    (v) =>
      v.releaseRevision === sha &&
      v.angularMajor === angular &&
      v.releaseChannel === tag
  );
  if (same) {
    if (current !== same.version)
      throw new Error('A newer release has already moved ' + tag);
    return {
      ...profile,
      version: same.version,
      previous: current,
      publish: true,
    };
  }
  if (!changed && !codeChanged)
    return { ...profile, previous: current, publish: false };
  let next = version;
  if (!changed && pkg) {
    if (pkg.angularMajor !== angular)
      throw new Error('Unexpected package on ' + tag);
    next = semver.inc(
      current,
      semver.prerelease(current) ? 'prerelease' : 'patch'
    );
    while (Object.hasOwn(registry.versions, next))
      next = semver.inc(next, semver.prerelease(next) ? 'prerelease' : 'patch');
  }
  validate(next, tag, angular);
  if (Object.hasOwn(registry.versions, next))
    throw new Error(
      'Version ' + next + ' already exists. Choose an unused version in the PR.'
    );
  return { ...profile, version: next, previous: current, publish: true };
}

function prepare(previous, codeChanged, registry, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Expected the commit SHA.');
  const profiles = config.map((p) => {
    const prior = previous.find((x) => x.angular === p.angular);
    return select(
      p,
      registry,
      sha,
      !prior || prior.version !== p.version || prior.tag !== p.tag,
      codeChanged
    );
  });
  for (const key of ['angular', 'version', 'tag']) {
    if (new Set(profiles.map((p) => p[key])).size !== profiles.length)
      throw new Error('Duplicate ' + key);
  }
  if (profiles.length !== 5) throw new Error('Expected five Angular profiles.');
  return profiles;
}

async function build() {
  const { BASE_SHA: base, GITHUB_SHA: sha } = process.env;
  if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('Missing base commit.');
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const previous = git(
    'ls-tree',
    '--name-only',
    base,
    '--',
    'angular-releases.json'
  )
    ? JSON.parse(git('show', base + ':angular-releases.json'))
    : [];
  const codeChanged = !!git(
    'diff',
    '--name-only',
    base,
    sha,
    '--',
    'src',
    'schema',
    'generators.json',
    'scripts/pack-angular.cjs',
    'package.json',
    'package-lock.json',
    'tsconfig.json'
  );
  const registry = await metadata();
  const profiles = prepare(previous, codeChanged, registry, sha);
  const table = [
    '## npm release plan',
    '',
    '| Angular | Version | npm tag | Action |',
    '| --- | --- | --- | --- |',
  ];
  for (const p of profiles) {
    const record = JSON.parse(
      execFileSync(
        process.execPath,
        [
          'scripts/pack-angular.cjs',
          p.version,
          'dist',
          String(p.angular),
          p.tag,
          sha,
        ],
        { encoding: 'utf8' }
      )
    );
    p.tarball = record.filename;
    p.integrity = record.integrity;
    p.sha = sha;
    checkFile(p);
    if (p.publish) state(registry, p);
    table.push(
      '| ' +
        [
          p.angular,
          p.version,
          p.tag,
          p.publish ? 'Release' : 'Tests only',
        ].join(' | ') +
        ' |'
    );
  }
  const jobs = Object.entries(consumers).map(([key, deps]) => {
    const p = profiles.find(
      (x) => x.angular === parseInt(deps['@angular/core'], 10)
    );
    return { key, tarball: p.tarball, version: p.version, tag: p.tag };
  });
  fs.writeFileSync(
    'dist/plan.json',
    JSON.stringify({ profiles, latest: registry['dist-tags'].latest }, null, 2)
  );
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    'matrix=' +
      JSON.stringify({ include: jobs }) +
      '\nrelease=' +
      profiles.some((p) => p.publish) +
      '\n'
  );
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, table.join('\n') + '\n');
  console.log(table.join('\n'));
}
if (require.main === module)
  build().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
module.exports = { select, validate, prepare };
