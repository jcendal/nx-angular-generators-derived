// Run from the source checkout after building and packing the requested major.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const cases = require('../test/versions.json');
const [key, file] = process.argv.slice(2);
if (!Object.hasOwn(cases, key) || !file)
  throw new Error('Provide a matrix key and packed .tgz file.');
const dir = fs.mkdtempSync(join(tmpdir(), 'derived-consumer-'));
try {
  const pkg = {
    name: 'derived-example',
    private: true,
    version: '0.0.0',
    dependencies: cases[key],
  };
  fs.writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
  const options = {
    cwd: dir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NX_NO_CLOUD: 'true',
      NX_DAEMON: 'false',
      NX_ISOLATE_PLUGINS: 'false',
      NX_TUI: 'false',
      NX_INTERACTIVE: 'false',
      CI: 'true',
    },
  };
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      resolve(file),
    ],
    options
  );
  execFileSync(
    process.execPath,
    [join(__dirname, '../test/consumer.cjs')],
    options
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
