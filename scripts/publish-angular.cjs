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
async function response(url) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'cache-control': 'no-cache' },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new RegistryDelay('Registry request failed', { cause: error });
  }
  if (!res.ok) {
    const message = 'Registry returned HTTP ' + res.status;
    if ([404, 408, 429].includes(res.status) || res.status >= 500)
      throw new RegistryDelay(message);
    throw new Error(message);
  }
  return res;
}
class RegistryDelay extends Error {}

async function metadata() {
  const res = await response(
    registry + '@jcendal%2fnx-angular-generators-derived'
  );
  const data = await res.json();
  if (data.name !== name || !data.versions || !data['dist-tags']?.latest)
    throw new Error('Unexpected registry response');
  return data;
}
async function checkDownload(pkg, profile) {
  // npm pack prefixes local filenames with the scope. Registry URLs keep
  // the scope in the package path and use the unscoped filename.
  const unscoped = name.split('/')[1];
  const url =
    registry + name + '/-/' + unscoped + '-' + profile.version + '.tgz';
  if (pkg.dist.tarball !== url) throw new Error('Unexpected tarball URL');
  const res = await response(url);
  const bytes = Buffer.from(await res.arrayBuffer());
  const digest =
    'sha512-' + createHash('sha512').update(bytes).digest('base64');
  if (digest !== profile.integrity)
    throw new Error(
      'Downloaded archive digest mismatch for ' + profile.version
    );
}

async function confirmPublication(
  profile,
  latest,
  {
    read = metadata,
    download = checkDownload,
    sleep = wait,
    now = Date.now,
  } = {}
) {
  const deadline = now() + 30 * 60 * 1000;
  let delay = 5000;
  let reason = 'waiting for registry metadata';
  while (now() < deadline) {
    try {
      const data = await read();
      if (latest !== undefined && data['dist-tags'].latest !== latest)
        throw new Error('latest changed');
      const pkg = data.versions[profile.version];
      const tagged = data['dist-tags'][profile.tag] ?? null;
      if (
        pkg &&
        (pkg.dist?.integrity !== profile.integrity ||
          pkg.releaseRevision !== profile.sha)
      )
        throw new Error('Registry conflict for ' + profile.version);
      if (tagged !== profile.previous && tagged !== profile.version)
        throw new Error('Channel changed for ' + profile.tag);
      if (pkg && tagged === profile.version) {
        await download(pkg, profile);
        console.log('Verified', profile.version, profile.tag);
        return;
      }
      reason = 'waiting for version and tag';
    } catch (error) {
      if (!(error instanceof RegistryDelay)) throw error;
      reason = error.message;
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    console.log('Checking', profile.version, reason);
    await sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, 30000);
  }
  throw new Error(
    'npm has not confirmed ' +
      profile.version +
      ' within 30 minutes (' +
      reason +
      '). Check npm before retrying failed jobs.'
  );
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
    if (state(before, p) === 'published') {
      if (!dry)
        await confirmPublication(p, keepLatest ? plan.latest : undefined);
      continue;
    }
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
    await confirmPublication(p, keepLatest ? plan.latest : undefined);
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
module.exports = {
  metadata,
  checkFile,
  state,
  confirmPublication,
  checkDownload,
  RegistryDelay,
};
