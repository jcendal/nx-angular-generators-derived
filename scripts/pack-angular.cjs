const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const pkg = require('../package.json');

const ranges = {
  18: ['18.2.0', '>=20.1.0 <21'],
  19: ['19.2.0', '>=20.5.0 <22'],
  20: ['20.3.0', '>=21.6.1 <23'],
  21: ['21.2.0', '>=22.6.0 <25'],
  22: ['22.1.0', '>=24.2.0 <25'],
};
const version = process.argv[2] || '';
const major = Number(process.argv[4] || version.split('.')[0]);
const tag = process.argv[5] || 'angular-' + major;
require('./release-plan.cjs').validate(version, tag, major);
const [angular, nx] = ranges[major];
const root = resolve(__dirname, '..');
const destination = resolve(process.argv[3] || 'dist');
const folder = fs.mkdtempSync(join(tmpdir(), 'derived-pack-'));
try {
  const {
    name,
    description,
    license,
    repository,
    homepage,
    keywords,
    main,
    types,
    bin,
    files,
    generators,
  } = pkg;
  const manifest = {
    name,
    version,
    description,
    license,
    repository,
    homepage,
    keywords,
    main,
    types,
    bin,
    files,
    generators,
    angularMajor: major,
    ...(process.argv[6]
      ? { releaseRevision: process.argv[6], releaseChannel: tag }
      : {}),
    engines: {
      node:
        major === 22
          ? '^22.22.3 || ^24.15.0 || ^26.0.0'
          : major >= 20
          ? '^20.19.0 || ^22.12.0 || ^24.0.0'
          : '^20.11.1 || ^22.0.0',
    },
    peerDependencies: {
      '@angular/core': '^' + angular,
      '@nx/angular': nx,
      '@nx/devkit': nx,
      typescript: '>=5.4 <7',
      nx,
    },
    publishConfig: {
      access: 'public',
      tag,
      registry: 'https://registry.npmjs.org/',
    },
  };
  fs.writeFileSync(
    join(folder, 'package.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );
  for (const file of [
    'README.md',
    'LICENSE',
    'generators.json',
    'schema/library.json',
    'schema/component.json',
    'schema/skeleton.json',
    'schema/document.json',
    'schema/enable-tests.json',
    ...[
      'cli',
      'index',
      'library',
      'component',
      'skeleton',
      'document',
      'enable-tests',
    ].flatMap((n) => ['lib/' + n + '.js', 'lib/' + n + '.d.ts']),
  ]) {
    fs.cpSync(join(root, file), join(folder, file));
  }
  fs.mkdirSync(destination, { recursive: true });
  const args = [
    'pack',
    '--ignore-scripts',
    '--json',
    '--pack-destination',
    destination,
  ];
  const result = execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args],
    { cwd: folder, encoding: 'utf8' }
  );
  const [pack] = JSON.parse(result);
  if (pack.version !== version || pack.name !== name)
    throw new Error('Wrong package identity');
  console.log(
    JSON.stringify({
      version,
      tag,
      filename: pack.filename,
      integrity: pack.integrity,
    })
  );
} finally {
  fs.rmSync(folder, { recursive: true, force: true });
}
