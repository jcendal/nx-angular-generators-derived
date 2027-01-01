const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  buildNxArgs,
  buildNxCommand,
  parseArgs,
  getLastPathSegment,
} = require('../lib');

test('legacy API retains classic paths and name order', () => {
  assert.equal(getLastPathSegment('libs/ui/toasts/'), 'toasts');
  assert.equal(
    buildNxCommand('component', 'libs/ui/toasts/', { module: 'ui-kit' }),
    'npx nx g @nx/angular:component libs/ui/toasts/toasts --name=toasts --module=ui-kit.module.ts'
  );
  assert.equal(
    buildNxCommand('library', 'libs/shared/ui/', { importPathPrefix: '@org/' }),
    'npx nx g @nx/angular:library libs/shared/ui --importPath=@org/shared/ui'
  );
});
test('dry runs, negation, paths and values survive argument parsing', () => {
  const parsed = parseArgs([
    'library',
    'libs\\ui\\card/',
    '--dry-run',
    '--no-interactive',
    '--tags=a=b',
    '--prefix',
    'app',
  ]);
  assert.deepEqual(parsed, {
    generatorType: 'library',
    path: 'libs/ui/card',
    options: {
      'dry-run': 'true',
      interactive: 'false',
      tags: 'a=b',
      prefix: 'app',
    },
  });
  assert.throws(() => parseArgs(['component']));
  assert.throws(() => parseArgs(['component', 'a', '--__proto__=x']));
});
test('no duplicate extension and no second name flag', () => {
  const args = buildNxArgs(
    'component',
    'src/card',
    { module: 'ui.module.ts', name: 'card' },
    20
  );
  assert.deepEqual(
    args.filter((a) => a.startsWith('--name=')),
    ['--name=card']
  );
  assert.ok(args.includes('--module=ui.module.ts'));
  assert.ok(args.includes('--standalone=false'));
  assert.ok(args.includes('--type=component'));
});
test('preserves explicit choices and empty import prefix', () => {
  assert.ok(
    !buildNxArgs('library', 'libs/ui', { importPathPrefix: '' }, 21).some((a) =>
      a.startsWith('--importPath')
    )
  );
  const flags = buildNxArgs(
    'component',
    'src/card',
    { type: 'view', standalone: 'true' },
    21
  );
  assert.ok(
    flags.includes('--standalone=true') && flags.includes('--type=view')
  );
  assert.ok(
    buildNxArgs(
      'component',
      'src/card',
      { changeDetection: 'Default' },
      22
    ).includes('--changeDetection=Eager')
  );
});
test('local Nx receives literal values and its failing exit status propagates', (t) => {
  const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'derived-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const core = join(dir, 'node_modules/@angular/core'),
    nx = join(dir, 'node_modules/nx/bin');
  fs.mkdirSync(core, { recursive: true });
  fs.mkdirSync(nx, { recursive: true });
  fs.writeFileSync(
    join(core, 'package.json'),
    JSON.stringify({ version: '20.3.0' })
  );
  fs.writeFileSync(
    join(nx, 'nx.js'),
    'console.log(JSON.stringify(process.argv.slice(2)));process.exitCode=7;'
  );
  const extra = 'a=b with space; $HOME';
  const p = spawnSync(
    process.execPath,
    [
      join(__dirname, '../lib/cli.js'),
      'library',
      'libs/a',
      '--tags=' + extra,
      '--dry-run',
    ],
    { cwd: dir, encoding: 'utf8' }
  );
  assert.equal(p.status, 7);
  const args = JSON.parse(p.stdout);
  assert.ok(args.includes('--tags=' + extra));
  assert.ok(args.includes('--dry-run=true'));
});

test('every release routes both generators to the adapter and forwards optional flags', () => {
  for (const major of [18, 19, 20, 21, 22]) {
    const lib = buildNxArgs(
      'library',
      'libs/shared/ui/card',
      { tests: 'true', qualifiedName: 'true' },
      major
    );
    const cmp = buildNxArgs(
      'component',
      'src/card',
      { skeleton: 'true' },
      major
    );
    assert.equal(lib[1], '@jcendal/nx-angular-generators-derived:library');
    assert.equal(cmp[1], '@jcendal/nx-angular-generators-derived:component');
    assert.ok(
      lib.includes('--tests=true') && lib.includes('--qualifiedName=true')
    );
    assert.ok(cmp.includes('--skeleton=true'));
  }
  assert.equal(
    parseArgs(['library', 'libs/demo', '--no-tests']).options.tests,
    'false'
  );
});
test('decorator API uses public aliases, required options and explicit types', () => {
  const { inspectComponent } = require('../lib/document');
  const info = inspectComponent(
    'summary.component.ts',
    `
 @Component({selector:'app-summary'})
 export class SummaryComponent {
   @Input({alias:'label',required:true}) title!:string;
   @Input() set count(value:number){}
   @Output('select') selected = new EventEmitter<string>();
 }`
  );
  assert.deepEqual(
    info.inputs.map((x) => [x.name, x.type, x.required]),
    [
      ['label', 'string', true],
      ['count', 'number', false],
    ]
  );
  assert.equal(info.outputs[0].name, 'select');
  assert.throws(() => inspectComponent('x.ts', 'class Missing {}'));
});
test('infer unambiguous semantic tags and preserve direct command directories', () => {
  const { semanticTags } = require('../lib/library');
  assert.equal(
    semanticTags('libs/rac/stc-admin/shared/ui/card'),
    'domain:rac,scope:stc-admin,type:ui'
  );
  assert.equal(
    semanticTags('libs/shared/layout/header'),
    'domain:shared,type:layout'
  );
  assert.throws(() => semanticTags('libs/shared/ui/layout/card'));
  for (const action of ['enable-tests', 'document', 'skeleton']) {
    const args = buildNxArgs(action, 'libs/shared/ui/card', {}, 21);
    assert.equal(args[2], 'libs/shared/ui/card');
    assert.equal(args.length, 3);
  }
});
test('skeleton shapes create exactly one inline template and guard existing files', async (t) => {
  const { default: generate } = require('../lib/skeleton');
  const Module = require('node:module');
  const original = Module._load;
  t.mock.method(Module, '_load', function (name, ...rest) {
    if (name === '@nx/angular/generators')
      return {
        componentGenerator: (tree, options) =>
          tree.write(options.path + '.component.ts', ''),
      };
    return original.call(this, name, ...rest);
  });
  const { createTreeWithEmptyWorkspace } = require('@nx/devkit/testing');
  const tree = createTreeWithEmptyWorkspace();
  for (const kind of ['card', 'line', 'list', 'table', 'avatar']) {
    const dir = 'src/' + kind;
    tree.write(dir + '/' + kind + '.component.ts', '');
    const options = { path: dir, skeletonType: kind, skipFormat: true };
    await generate(tree, options);
    const html = tree.read(
      dir + '/skeleton-' + kind + '.component.ts',
      'utf-8'
    );
    assert.match(html, /aria-hidden="true"/);
    assert.ok(html.includes(kind === 'avatar' ? 'circle--sm' : 'shape-line'));
    await assert.rejects(generate(tree, options), /already exists/);
  }
});
