import {
  formatFiles,
  readJson,
  readNxJson,
  updateJson,
  updateNxJson,
  type Tree,
} from '@nx/devkit';
import { componentPath } from './skeleton';

export default async function enableTests(
  tree: Tree,
  options: { path: string; skipFormat?: boolean }
) {
  const dir = componentPath(options.path);
  const file = dir + '/project.json';
  const project = readJson(tree, file);
  if (project.projectType !== 'library')
    throw new Error('Expected a library project.json.');
  const configs = tree
    .children(dir)
    .filter((f) => /^jest\.config\.[cm]?[jt]s$/.test(f));
  if (configs.length !== 1)
    throw new Error('Expected one existing Jest configuration.');
  const config = dir + '/' + configs[0];
  const nx = readNxJson(tree);
  let inferred = false,
    changed = false;
  const plugins = nx.plugins?.map((entry) => {
    const plugin = typeof entry === 'string' ? { plugin: entry } : entry;
    if (plugin.plugin !== '@nx/jest/plugin') return entry;
    if (!plugin.exclude?.includes(config)) return entry;
    if (
      ((plugin.options as { targetName?: string } | undefined)?.targetName ??
        'test') !== 'test'
    )
      throw new Error('Review the custom Jest target before enabling tests.');
    inferred = true;
    changed = true;
    return {
      ...plugin,
      exclude: plugin.exclude.filter((exclusion) => exclusion !== config),
    };
  });
  if (
    project.targets?.test &&
    project.targets.test.executor !== '@nx/jest:jest'
  )
    throw new Error('Refusing to overwrite an existing test target.');
  if (changed) updateNxJson(tree, { ...nx, plugins });
  if (
    !inferred &&
    !project.targets?.test &&
    !nx.plugins?.some(
      (entry) =>
        (typeof entry === 'string' ? entry : entry.plugin) === '@nx/jest/plugin'
    )
  ) {
    updateJson(tree, file, (p) => {
      p.targets ??= {};
      p.targets.test = {
        executor: '@nx/jest:jest',
        outputs: ['{workspaceRoot}/coverage/{projectRoot}'],
        options: { jestConfig: config },
      };
      return p;
    });
  } else if (!inferred && !project.targets?.test) {
    const { readProjectConfiguration } = require('@nx/devkit');
    if (!readProjectConfiguration(tree, project.name).targets?.test)
      throw new Error(
        'Review existing Jest plugin filters. No project-specific exclusion was found.'
      );
  }
  const readme = dir + '/README.md';
  if (tree.exists(readme)) {
    const source = tree.read(readme, 'utf-8')!;
    const next = source.replace(
      'Jest files are present. This library is excluded from Nx test runs.',
      'Run `nx test ' + project.name + '` to execute the unit tests.'
    );
    if (next !== source) tree.write(readme, next);
  }
  if (!options.skipFormat) await formatFiles(tree);
}
