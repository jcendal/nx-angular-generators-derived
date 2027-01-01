const { execFileSync } = require('node:child_process');
const { profiles } = require('../dist/plan.json');
const { checkFile } = require('./publish-angular.cjs');
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
const repo = process.env.GITHUB_REPOSITORY;
const revision = process.env.GITHUB_SHA;
const releases = JSON.parse(
  gh('api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100')
).flat();
const tags = JSON.parse(
  gh('api', '--paginate', '--slurp', 'repos/' + repo + '/tags?per_page=100')
).flat();
for (const p of profiles.filter((p) => p.publish)) {
  checkFile(p);
  if (p.sha !== revision) throw new Error('Commit mismatch.');
  const tag = 'v' + p.version;
  const existing = tags.find((t) => t.name === tag);
  if (existing && existing.commit.sha !== revision)
    throw new Error(tag + ' is on another commit.');
  if (releases.some((r) => r.tag_name === tag)) {
    if (!existing) throw new Error('Existing release without expected tag.');
    continue;
  }
  const body = [
    'Angular ' + p.angular,
    'npm tag `' + p.tag + '`',
    '`npm install -D --save-exact @jcendal/nx-angular-generators-derived@' +
      p.version +
      '`',
    'Integrity `' + p.integrity + '`',
  ].join('\n\n');
  gh(
    'release',
    'create',
    tag,
    '--target',
    revision,
    '--title',
    tag + ' (Angular ' + p.angular + ')',
    '--notes',
    body,
    '--latest=false',
    ...(p.version.includes('-') ? ['--prerelease'] : [])
  );
}
