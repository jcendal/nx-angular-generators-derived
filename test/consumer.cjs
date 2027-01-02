const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const root = process.cwd();
if (
  !fs.existsSync('package.json') ||
  fs.existsSync('nx.json') ||
  fs.existsSync('libs')
)
  throw new Error('Use an empty disposable workspace.');
const pkg = require(join(root, 'package.json'));
const ng = Number(pkg.dependencies['@angular/core'].split('.')[0]);
const nx = Number(pkg.dependencies.nx.split('.')[0]);
const name = '@jcendal/nx-angular-generators-derived';
const cli = join(root, 'node_modules', name, 'lib/cli.js');
function write(path, value) {
  fs.writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
function run(...args) {
  try {
    return execFileSync(process.execPath, [cli, ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 45000,
    });
  } catch (e) {
    throw new Error(e.stdout + '\n' + e.stderr);
  }
}
write('nx.json', {
  useInferencePlugins: false,
  generators: {
    '@nx/angular:library': {
      standalone: 'false',
      prefix: 'app',
      unitTestRunner: 'jest',
      linter: 'eslint',
    },
    '@nx/angular:component': {
      standalone: 'false',
      prefix: 'app',
      style: 'scss',
      changeDetection: 'OnPush',
    },
  },
});
write('tsconfig.base.json', {
  compilerOptions: {
    target: 'es2022',
    module: 'esnext',
    moduleResolution: 'bundler',
    paths: {},
    ...(ng < 22 ? { baseUrl: '.' } : {}),
    skipLibCheck: true,
    experimentalDecorators: true,
    strict: true,
    lib: ['es2022', 'dom'],
  },
});
const dir = 'libs/shared/ui/atlas-probe';
const lib = [
  'library',
  dir,
  '--interactive=false',
  '--skipPackageJson=true',
  '--skipFormat=true',
  '--importPathPrefix=@example',
  '--agents',
  '--inferTags',
];
const before = fs.readFileSync('nx.json', 'utf8');
run(...lib, '--dry-run');
assert.equal(fs.existsSync(dir), false);
assert.equal(fs.readFileSync('nx.json', 'utf8'), before);
run(...lib);
const read = (f) => fs.readFileSync(join(dir, f), 'utf8');
assert.equal(JSON.parse(read('project.json')).name, 'atlas-probe');
assert.match(read('src/index.ts'), /\.\/lib\/atlas-probe\.module/);
const moduleFile = 'src/lib/atlas-probe.module.ts';
assert.match(read(moduleFile), /class AtlasProbeModule/);
const paths = JSON.parse(fs.readFileSync('tsconfig.base.json', 'utf8'))
  .compilerOptions.paths;
assert.deepEqual(
  paths['@example/shared/ui/atlas-probe'].map((p) => join(root, p)),
  [join(root, dir, 'src/index.ts')]
);
assert.match(read('AGENTS.md'), /@example\/shared\/ui\/atlas-probe/);
assert.deepEqual(JSON.parse(read('project.json')).tags, [
  'domain:shared',
  'type:ui',
]);
assert.match(read('AGENTS.md'), /^## Public entry point$/m);
const sample = 'src/lib/sample';
const args = [
  'component',
  dir + '/' + sample,
  '--module=atlas-probe',
  '--skeleton',
  '--story',
  '--agents',
  '--api',
  '--interactive=false',
  '--skipFormat=true',
];
const theme = 'libs/shared/styles/src/themes/default';
fs.mkdirSync(theme, { recursive: true });
fs.writeFileSync(theme + '/eccocar.scss', '');
run(...args, '--dry-run=true');
assert.equal(fs.existsSync(dir + '/' + sample), false);
run(...args);
const files = fs.readdirSync(dir + '/' + sample).sort();
assert.deepEqual(files, [
  'AGENTS.md',
  'sample.api.json',
  'sample.component.html',
  'sample.component.scss',
  'sample.component.spec.ts',
  'sample.component.ts',
  'sample.stories.ts',
  'skeleton-sample.component.ts',
]);
{
  const installed = require(join(root, 'node_modules', name, 'package.json'));
  assert.equal(installed.angularMajor, ng);
  assert.equal(
    installed.publishConfig.tag,
    process.env.EXPECTED_TAG || 'angular-' + ng
  );
  if (process.env.EXPECTED_VERSION)
    assert.equal(installed.version, process.env.EXPECTED_VERSION);
  assert.equal(
    JSON.parse(fs.readFileSync('nx.json', 'utf8')).generators[
      '@nx/angular:module'
    ],
    undefined
  );
  assert.equal(
    typeof require(join(root, 'node_modules', name)).buildNxArgs,
    'function'
  );
}
assert.match(read(sample + '/sample.stories.ts'), /export const Loading/);
assert.match(read(sample + '/AGENTS.md'), /app-skeleton-sample/);
assert.equal(
  JSON.parse(read(sample + '/sample.api.json')).selector,
  'app-sample'
);
const component = read(sample + '/sample.component.ts');
assert.match(component, /selector:\s*['"]app-sample['"]/);
assert.match(component, /class SampleComponent/);
assert.doesNotMatch(component, /imports:\s*\[/);
if (ng >= 19) assert.match(component, /standalone:\s*false/);
assert.match(component, /ChangeDetectionStrategy.OnPush/);
const moduleSource = read(moduleFile);
assert.match(moduleSource, /declarations:\s*\[[^\]]*\bSampleComponent\b/);
assert.match(
  moduleSource,
  /declarations:\s*\[[^\]]*\bSkeletonSampleComponent\b/
);
const loading = read(sample + '/skeleton-sample.component.ts');
assert.match(loading, /selector: 'app-skeleton-sample'/);
assert.match(loading, /standalone: false/);
assert.match(loading, /@use 'eccocar' as ecco/);
assert.match(loading, /ChangeDetectionStrategy.OnPush/);
assert.match(loading, /aria-hidden="true"/);
assert.doesNotMatch(loading, /templateUrl|styleUrls?/);
// Exercise the installed ESLint with the library config, including flat
// configs whose lookup otherwise starts in the workspace root on ESLint 9.
const eslint = join(root, 'node_modules/.bin/eslint');
const lintOptions = { cwd: join(root, dir), encoding: 'utf8' };
const sampleFile = sample + '/sample.component.ts';
const rules = JSON.parse(
  execFileSync(eslint, ['--print-config', sampleFile], lintOptions)
).rules;
assert.ok([0, 'off'].includes(rules['@angular-eslint/prefer-standalone'][0]));
assert.ok(
  [2, 'error'].includes(rules['@angular-eslint/component-selector'][0])
);
if (ng >= 20)
  assert.ok([2, 'error'].includes(rules['@angular-eslint/prefer-inject'][0]));
execFileSync(eslint, [sampleFile, sample + '/skeleton-sample.component.ts'], {
  ...lintOptions,
  stdio: 'inherit',
});
assert.throws(() => run(...args), /already exists/);
assert.equal(read(moduleFile), moduleSource);
assert.equal(read(sample + '/skeleton-sample.component.ts'), loading);
const spec = read(sample + '/sample.component.spec.ts');
assert.match(spec, /describe\.skip\(/);
assert.match(spec, /beforeEach\(/);
assert.match(spec, /it\('should create'/);
assert.match(spec, /\/\/ expect\(/);
assert.doesNotMatch(spec, /^\s*(?:import |let |expect\(|await |fixture\.)/m);
const enabled = 'libs/shared/ui/connected';
run(
  'library',
  enabled,
  '--tests',
  '--qualifiedName',
  '--tags=domain:shared,type:ui',
  '--interactive=false',
  '--skipPackageJson=true',
  '--importPathPrefix=@example'
);
const path = enabled + '/src/lib/card';
run('component', path, '--module=shared-ui-connected', '--interactive=false');
assert.deepEqual(fs.readdirSync(path).sort(), [
  'card.component.html',
  'card.component.scss',
  'card.component.spec.ts',
  'card.component.ts',
]);
const other = enabled + '/src/lib/summary';
const pair = [
  'component',
  other,
  '--module=shared-ui-connected',
  '--skeletonType=card',
  '--skipTests',
  '--interactive=false',
];
assert.throws(() => run(...pair, '--standalone'), /requires an NgModule/);
assert.equal(fs.existsSync(other), false);
run(...pair);
assert.deepEqual(fs.readdirSync(other).sort(), [
  'skeleton-summary.component.ts',
  'summary.component.html',
  'summary.component.scss',
  'summary.component.ts',
]);
assert.match(
  fs.readFileSync(other + '/skeleton-summary.component.ts', 'utf8'),
  /c-skeleton-card/
);
const standaloneArgs = [
  'skeleton',
  path,
  '--module=shared-ui-connected',
  '--skeletonType=table',
  '--interactive=false',
];
run(...standaloneArgs, '--dry-run');
assert.ok(!fs.existsSync(path + '/skeleton-card.component.ts'));
run(...standaloneArgs);
assert.throws(() => run(...standaloneArgs), /already exists/);
const classNames = fs
  .readFileSync(enabled + '/src/lib/shared-ui-connected.module.ts', 'utf8')
  .match(/declarations:\s*\[([^\]]*)\]/)[1]
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean)
  .sort();
assert.deepEqual(classNames, [
  'CardComponent',
  'SkeletonCardComponent',
  'SkeletonSummaryComponent',
  'SummaryComponent',
]);
assert.match(
  fs.readFileSync(path + '/skeleton-card.component.ts', 'utf8'),
  /class="row"/
);
run('document', path, '--agents', '--interactive=false');
assert.equal(
  JSON.parse(fs.readFileSync(path + '/card.api.json', 'utf8')).component,
  'CardComponent'
);
const nxBin = join(root, 'node_modules/.bin/nx');
function targets(name) {
  return JSON.parse(
    execFileSync(nxBin, ['show', 'project', name, '--json'], {
      encoding: 'utf8',
      timeout: 45000,
    })
  ).targets;
}
const disabledTargets = targets('atlas-probe');
assert.ok(disabledTargets.lint);
assert.ok(!disabledTargets.test);
assert.ok(targets('shared-ui-connected').test);
assert.match(
  fs.readFileSync(enabled + '/src/lib/shared-ui-connected.module.ts', 'utf8'),
  /class SharedUiConnectedModule/
);
assert.match(
  fs.readFileSync(enabled + '/jest.config.ts', 'utf8'),
  /^\/\* eslint-disable \*\//
);
assert.match(
  fs.readFileSync(enabled + '/jest.config.ts', 'utf8'),
  /displayName:\s*['"]shared-ui-connected['"]/
);
assert.deepEqual(
  JSON.parse(fs.readFileSync(enabled + '/project.json', 'utf8')).tags,
  ['domain:shared', 'type:ui']
);
assert.ok(
  JSON.parse(fs.readFileSync('tsconfig.base.json', 'utf8')).compilerOptions
    .paths['@example/shared/ui/connected']
);
assert.ok(fs.existsSync(dir + '/tsconfig.spec.json'));
assert.doesNotMatch(read('src/test-setup.ts'), /@ts-expect-error/);
assert.doesNotMatch(read('README.md'), /nx test atlas-probe/);
assert.ok(
  !Object.keys(disabledTargets).some((name) => name.startsWith('test-ci'))
);
write('consumer.json', {
  extends: './tsconfig.base.json',
  compilerOptions: { noEmit: true, types: [] },
  angularCompilerOptions: { strictTemplates: true },
  files: [
    dir + '/src/index.ts',
    enabled + '/src/index.ts',
    dir + '/' + sample + '/sample.stories.ts',
  ],
});
assert.match(read('jest.config.ts'), /displayName:\s*['"]atlas-probe/);
assert.doesNotMatch(read('project.json'), /jest\.config\.cts/);
assert.ok(fs.existsSync(dir + '/src/test-setup.ts'));
const ngc = join(root, 'node_modules/.bin/ngc');
try {
  execFileSync(ngc, ['-p', 'consumer.json'], { stdio: 'pipe', timeout: 45000 });
} catch (e) {
  throw new Error(e.stdout + '\n' + e.stderr);
}
// The generated suite stays skipped. Add a separate, real test in the
// disposable consumer to prove that --tests can execute Angular assertions.
fs.writeFileSync(
  path + '/consumer.spec.ts',
  `import { TestBed } from '@angular/core/testing';
import { CardComponent } from './card.component';
import { SkeletonSummaryComponent } from '../summary/skeleton-summary.component';
describe('consumer', () => {
  it('creates a module component',async () => {
    await TestBed.configureTestingModule({declarations:[CardComponent, SkeletonSummaryComponent]}).compileComponents();
    expect(TestBed.createComponent(CardComponent).componentInstance).toBeTruthy();
    const loading = TestBed.createComponent(SkeletonSummaryComponent);
    loading.detectChanges();
    expect(loading.nativeElement.querySelector('.c-skeleton-shape-line').closest('[aria-hidden]').getAttribute('aria-hidden')).toBe('true');
  });
});
`
);
execFileSync(
  nxBin,
  [
    'run-many',
    '--target=test',
    '--output-style=static',
    '--skip-nx-cache',
    '--runInBand',
    '--ci',
  ],
  { stdio: 'inherit', timeout: 60000 }
);
const reconnect = ['enable-tests', dir, '--interactive=false'];
run(...reconnect, '--dry-run');
assert.ok(!targets('atlas-probe').test);
run(...reconnect);
assert.ok(targets('atlas-probe').test);
assert.ok(targets('shared-ui-connected').test);
assert.match(read('README.md'), /nx test atlas-probe/);
const standalone = 'libs/shared/ui/independent';
run(
  'library',
  standalone,
  '--standalone=true',
  '--unitTestRunner=none',
  '--skipPackageJson=true',
  '--skipFormat=true',
  '--interactive=false'
);
const configFile = fs
  .readdirSync(standalone)
  .find((path) =>
    /^(?:\.eslintrc\.json|eslint\.config\.[cm]?[jt]s)$/.test(path)
  );
assert.ok(configFile);
assert.doesNotMatch(
  fs.readFileSync(join(standalone, configFile), 'utf8'),
  /@angular-eslint\/prefer-standalone/
);
console.log(
  'PASS Angular',
  ng,
  'Nx',
  nx,
  'modules, ESLint, aliases, files, skeletons, dry runs, strict templates, Nx test selection'
);
