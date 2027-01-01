const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const registry = 'https://registry.npmjs.org/';
const name = '@jcendal/nx-angular-generators-derived';
const location = join(__dirname, '..', 'dist');

function checkFile(p) {
  const { version, tag, tarball, integrity } = p;
  if (
    tarball !== 'jcendal-nx-angular-generators-derived-' + version + '.tgz' ||
    tarball.includes('/') ||
    !tag ||
    tag.startsWith('-')
  )
    throw new Error('Unexpected release profile');
  const file = join(location, tarball);
  if (
    'sha512-' +
      createHash('sha512').update(readFileSync(file)).digest('base64') !==
    integrity
  )
    throw new Error('Unexpected archive digest for ' + version);
  const pkg = JSON.parse(
    execFileSync('tar', ['-xOf', file, 'package/package.json'], {
      encoding: 'utf8',
    })
  );
  if (
    pkg.name !== name ||
    pkg.version !== version ||
    pkg.angularMajor !== p.angular ||
    pkg.releaseRevision !== p.sha ||
    pkg.releaseChannel !== tag ||
    pkg.publishConfig?.tag !== tag ||
    pkg.publishConfig.registry !== registry ||
    pkg.publishConfig.access !== 'public' ||
    pkg.private ||
    pkg.scripts
  )
    throw new Error('Unexpected package metadata for ' + version);
  return file;
}
function state(data, p) {
  const current = data.versions[p.version];
  const tagged = data['dist-tags'][p.tag] ?? null;
  if (!current && tagged === p.previous) return 'pending';
  if (
    current?.dist?.integrity === p.integrity &&
    tagged === p.version &&
    current.releaseRevision === p.sha
  )
    return 'published';
  throw new Error('Registry conflict for ' + p.version + ' on ' + p.tag);
}
async function metadata() {
  const res = await fetch(
    registry + '@jcendal%2fnx-angular-generators-derived',
    {
      headers: { 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(20000),
    }
  );
  if (!res.ok) throw new Error('Registry returned HTTP ' + res.status);
  const data = await res.json();
  if (data.name !== name || !data.versions || !data['dist-tags']?.latest)
    throw new Error('Unexpected registry response');
  return data;
}
async function publish(plan, dry) {
  const profiles = plan.profiles.filter((p) => p.publish);
  const initial = await metadata();
  const keepLatest = !profiles.some((p) => p.tag === 'latest');
  for (const p of profiles) {
    if (p.sha !== process.env.GITHUB_SHA) throw new Error('Commit mismatch');
    checkFile(p);
    state(initial, p);
  }
  for (const p of profiles) {
    const before = await metadata();
    if (keepLatest && before['dist-tags'].latest !== plan.latest)
      throw new Error('latest changed');
    if (state(before, p) === 'published') continue;
    const file = checkFile(p);
    execFileSync(
      'npm',
      [
        'publish',
        file,
        '--ignore-scripts',
        '--registry=' + registry,
        '--access=public',
        '--tag=' + p.tag,
        ...(dry ? ['--dry-run'] : []),
      ],
      { stdio: 'inherit' }
    );
    if (dry) continue;
    let verified = false;
    for (let i = 0; i < 10; i++) {
      await wait(3000);
      const after = await metadata();
      if (keepLatest && after['dist-tags'].latest !== plan.latest)
        throw new Error('latest changed');
      if (
        after.versions[p.version]?.dist?.integrity === p.integrity &&
        after['dist-tags'][p.tag] === p.version
      ) {
        verified = true;
        break;
      }
    }
    if (!verified) throw new Error('Registry has not confirmed ' + p.version);
    console.log('Verified', p.version, p.tag);
  }
}
if (require.main === module) {
  const dry = process.argv[2] === '--dry-run';
  if (
    !dry &&
    (process.argv[2] !== '--publish' ||
      process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.GITHUB_EVENT_NAME !== 'push' ||
      process.env.GITHUB_REF !== 'refs/heads/main')
  )
    throw new Error('Only the main push workflow can publish.');
  publish(require('../dist/plan.json'), dry).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
module.exports = { metadata, checkFile, state };
