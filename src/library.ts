import {
  formatFiles,
  joinPathFragments,
  readJson,
  readNxJson,
  updateNxJson,
  type Tree,
  type GeneratorCallback,
} from '@nx/devkit';

type Options = Record<string, unknown> & {
  directory: string;
  tests?: boolean;
  agents?: boolean;
  inferTags?: boolean;
  tags?: string;
  qualifiedName?: boolean;
  name?: string;
};

// Nx reads the module separator from the Tree, not the library CLI schema.
// Make the default visible only while the upstream generator builds its files.
export default async function generateLibrary(tree: Tree, options: Options) {
  const { libraryGenerator } = require('@nx/angular/generators') as {
    libraryGenerator: (
      tree: Tree,
      options: Options
    ) => Promise<GeneratorCallback>;
  };
  const config = readNxJson(tree);
  const generators = config.generators ?? {};
  const defaults = {
    ...generators['@nx/angular']?.library,
    ...generators['@nx/angular:library'],
  };
  const { tests, qualifiedName, agents, inferTags, ...upstream } = options;
  const merged = {
    strict: true,
    linter: 'eslint',
    unitTestRunner: 'jest',
    standalone: false,
    ...defaults,
    ...upstream,
  };
  if (inferTags && !options.tags) merged.tags = semanticTags(options.directory);
  if (qualifiedName) {
    const qualified = options.directory
      .replace(/\\/g, '/')
      .replace(/^libs\//, '')
      .split('/')
      .filter(Boolean)
      .join('-');
    if (
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(qualified) ||
      (options.name && options.name !== qualified)
    ) {
      throw new Error(
        '--qualifiedName requires a kebab-case path without a conflicting --name.'
      );
    }
    merged.name = qualified;
  }
  if (tests && merged.unitTestRunner !== 'jest') {
    throw new Error('--tests requires the Jest test runner.');
  }
  const key = '@nx/angular:module';
  const original = generators[key];
  updateNxJson(tree, {
    ...config,
    generators: { ...generators, [key]: { ...original, typeSeparator: '.' } },
  });
  const previous = new Set(tree.listChanges().map((change) => change.path));
  const callback = await libraryGenerator(tree, {
    ...merged,
    skipFormat: true,
  });
  if (merged.linter === 'eslint' && String(merged.standalone) === 'false') {
    configureModuleLint(tree, previous, options.directory);
  }
  keepJestFileName(tree, previous);
  if (merged.unitTestRunner === 'jest')
    configureTests(tree, previous, tests === true, qualifiedName === true);
  if (agents) {
    const dir = options.directory;
    const guide = dir + '/AGENTS.md';
    if (tree.exists(guide)) throw new Error('Refusing to overwrite ' + guide);
    const project = readJson(tree, dir + '/project.json');
    const barrel = dir + '/src/index.ts';
    if (!tree.exists(barrel)) throw new Error('Expected a library barrel.');
    const exports = tree.read(barrel, 'utf-8')!;
    const title = [project.name, merged.importPath].filter(Boolean).join(' | ');
    tree.write(
      guide,
      '# ' +
        title +
        '\n\n## Public entry point\n\n[Source](./src/index.ts)\n\n```typescript\n' +
        exports.trim() +
        '\n```\n\n## Rules\n\nUse the public entry point and verify NgModule exports before importing components.\n'
    );
  }
  // Preserve all other changes made by Nx, including newly registered plugins.
  const updated = readNxJson(tree);
  if (updated.generators) {
    if (original === undefined) delete updated.generators[key];
    else updated.generators[key] = original;
    updateNxJson(tree, updated);
  }
  if (!merged.skipFormat) await formatFiles(tree);
  return callback;
}

// Nx puts the Angular selector rules in the TypeScript override in both
// legacy JSON and flat configs. Keep the exception local to that override.
function configureModuleLint(
  tree: Tree,
  previous: Set<string>,
  directory: string
) {
  const root = joinPathFragments(directory, '');
  for (const { path, type } of tree.listChanges()) {
    if (type !== 'CREATE' || previous.has(path)) continue;
    if (!path.startsWith(root + '/')) continue;
    const file = path.slice(root.length + 1);
    if (!/^(?:\.eslintrc\.json|eslint\.config\.[cm]?[jt]s)$/.test(file))
      continue;

    const source = tree.read(path, 'utf-8')!;
    if (source.includes('@angular-eslint/prefer-standalone')) continue;
    const updated = source.replace(
      /(["'])@angular-eslint\/component-selector\1\s*:/,
      '$1@angular-eslint/prefer-standalone$1: $1off$1, $&'
    );
    if (updated === source)
      throw new Error('Missing Angular selector rules in ' + path);
    tree.write(path, updated);
  }
}

// Legacy consumers update displayName in jest.config.ts after generation.
// Keep the CommonJS syntax. An ESM package needs the explicit .cts extension.
function keepJestFileName(tree: Tree, previous: Set<string>) {
  if (readJson(tree, 'package.json').type === 'module') return;
  const created = tree
    .listChanges()
    .filter((c) => c.type === 'CREATE' && !previous.has(c.path));
  for (const { path } of created) {
    if (!path.endsWith('/jest.config.cts')) continue;
    const directory = path.slice(0, -'jest.config.cts'.length);
    const local = directory + 'package.json';
    if (tree.exists(local) && readJson(tree, local).type === 'module') continue;
    const target = directory + 'jest.config.ts';
    if (tree.exists(target))
      throw new Error('Jest configuration already exists.');
    tree.rename(path, target);
    for (const entry of created) {
      if (!entry.path.startsWith(directory) || !entry.path.endsWith('.json'))
        continue;
      const source = tree.read(entry.path, 'utf-8');
      if (source?.includes('jest.config.cts')) {
        tree.write(
          entry.path,
          source.replace(/jest\.config\.cts/g, 'jest.config.ts')
        );
      }
    }
  }
}

// Keep the Jest files available for future tests. Earlier Nx versions store
// an explicit executor. Newer versions discover the same target from a plugin.
function configureTests(
  tree: Tree,
  previous: Set<string>,
  connected: boolean,
  qualified: boolean
) {
  const created = new Set(
    tree
      .listChanges()
      .filter(
        (change) => change.type === 'CREATE' && !previous.has(change.path)
      )
      .map((change) => change.path)
  );
  const projectPath = [...created].find((path) =>
    path.endsWith('/project.json')
  );
  if (!projectPath)
    throw new Error(
      'Expected a new project.json. Existing projects are never reconfigured.'
    );
  const directory = projectPath.slice(0, -'project.json'.length);
  const configPath = [...created].find(
    (path) =>
      path.startsWith(directory) &&
      /^jest\.config\.[cm]?[jt]s$/.test(path.slice(directory.length))
  );
  if (!configPath)
    throw new Error('The Angular generator did not create a Jest config.');
  if (qualified) {
    const jest = tree.read(configPath, 'utf-8')!;
    if (!jest.startsWith('/* eslint-disable */'))
      tree.write(configPath, '/* eslint-disable */\n' + jest);
  }
  const setup = directory + 'src/test-setup.ts';
  if (created.has(setup)) {
    const source = tree.read(setup, 'utf-8')!;
    const clean = source
      .replace(
        /^\s*\/\/\s*@ts-expect-error[^\n]*jest-preset-angular[^\n]*\n/m,
        ''
      )
      // Nx 20.1 uses an untyped global. Retain the preset options under
      // strict TS without a suppression or a global type declaration.
      .replace(
        /^globalThis\.ngJest = (\{[\s\S]*?^\});/m,
        'Object.assign(globalThis, { ngJest: $1 });'
      );
    if (clean !== source) tree.write(setup, clean);
  }
  if (connected) return;

  const project = readJson(tree, projectPath);
  if (project.targets?.test?.executor === '@nx/jest:jest') {
    delete project.targets.test;
    tree.write(projectPath, JSON.stringify(project, null, 2) + '\n');
  }
  const nx = readNxJson(tree);
  let changed = false;
  nx.plugins = nx.plugins?.map((entry) => {
    const plugin = typeof entry === 'string' ? { plugin: entry } : entry;
    if (
      plugin.plugin !== '@nx/jest/plugin' ||
      plugin.exclude?.includes(configPath)
    )
      return entry;
    changed = true;
    return { ...plugin, exclude: [...(plugin.exclude ?? []), configPath] };
  });
  if (changed) updateNxJson(tree, nx);
  const readme = directory + 'README.md';
  if (created.has(readme)) {
    const source = tree.read(readme, 'utf-8')!;
    tree.write(
      readme,
      source.replace(
        /^Run `nx test .+?` to execute the unit tests\.$/m,
        'Jest files are present. This library is excluded from Nx test runs.'
      )
    );
  }
}

export function semanticTags(directory: string) {
  const [root, domain, ...segments] = directory.split('/');
  if (root !== 'libs' || !['rac', 'transfers', 'shared'].includes(domain))
    throw new Error('Unknown domain. Pass --tags explicitly.');
  const tags = ['domain:' + domain];
  if (domain !== 'shared') {
    const scope = segments.shift();
    if (!scope || !/^[a-z][a-z0-9-]*$/.test(scope))
      throw new Error('Missing scope. Pass --tags explicitly.');
    tags.push('scope:' + scope);
  }
  const kinds = [
    'ui',
    'layout',
    'feature',
    'data-access',
    'shell',
    'core',
    'styles',
    'utils',
    'dto',
    'assets',
    'i18n',
    'tracing',
  ];
  const matches = segments.filter((segment) => kinds.includes(segment));
  if (matches.length !== 1)
    throw new Error('Ambiguous library type. Pass --tags explicitly.');
  return [
    ...tags,
    'type:' + (matches[0] === 'utils' ? 'util' : matches[0]),
  ].join(',');
}
