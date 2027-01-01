import {
  formatFiles,
  readNxJson,
  type Tree,
  type GeneratorCallback,
} from '@nx/devkit';

import generateSkeleton from './skeleton';
import documentComponent from './document';

type Options = Record<string, unknown> & {
  path: string;
  skeleton?: boolean;
  skeletonType?: string;
  story?: boolean;
  agents?: boolean;
  api?: boolean;
  module?: string;
  prefix?: string;
  skipFormat?: boolean;
};

export default async function generateComponent(tree: Tree, options: Options) {
  const { componentGenerator } = require('@nx/angular/generators') as {
    componentGenerator: (
      tree: Tree,
      options: Options
    ) => Promise<GeneratorCallback | void>;
  };
  const generators = readNxJson(tree).generators ?? {};
  const {
    skeletonType,
    skeleton = !!skeletonType,
    story,
    agents,
    api,
    ...upstream
  } = options;
  const merged = {
    standalone: false,
    type: 'component',
    ...generators['@nx/angular']?.component,
    ...generators['@nx/angular:component'],
    ...upstream,
  };
  const major = Number(
    require('@angular/core/package.json').version.split('.')[0]
  );
  if (major >= 22 && merged.changeDetection === 'Default')
    merged.changeDetection = 'Eager';
  const directory = options.path.split('/').slice(0, -1).join('/');
  const base = options.path.split('/').pop()!;
  const loadingName = 'skeleton-' + base;
  if (
    (story || agents || api) &&
    (merged.type !== 'component' ||
      merged.skipSelector ||
      merged.exportDefault ||
      (merged.name && merged.name !== base))
  ) {
    throw new Error(
      'Documentation requires a named component with the default file name and element selector.'
    );
  }
  if (skeleton) {
    if (
      merged.standalone ||
      merged.skipImport ||
      merged.type !== 'component' ||
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(base) ||
      base.startsWith('skeleton-')
    ) {
      throw new Error(
        '--skeleton requires an NgModule component with a kebab-case name.'
      );
    }
    if (
      tree
        .children(directory)
        .some(
          (file) =>
            file === loadingName ||
            file.startsWith(loadingName + '.component.') ||
            file.startsWith(base + '.component.')
        )
    ) {
      throw new Error(
        'The component or its skeleton already exists. No files were generated.'
      );
    }
  }
  const existing = new Set(tree.listChanges().map((change) => change.path));
  const result = await componentGenerator(tree, {
    ...merged,
    skipFormat: true,
  });

  // Some Nx templates include an empty standalone-only imports property even
  // for NgModule declarations (NG2010). Limit the repair to the new component.
  for (const change of tree.listChanges()) {
    if (
      change.type !== 'CREATE' ||
      existing.has(change.path) ||
      !change.path.endsWith('.ts')
    )
      continue;
    const source = tree.read(change.path, 'utf-8');
    if (source && change.path.endsWith('.spec.ts')) {
      tree.write(change.path, commentSpec(source));
      continue;
    }
    if (
      !source?.includes('@Component(') ||
      !/standalone:\s*false\b/.test(source)
    )
      continue;
    let fixed = source.replace(/^[ \t]*imports:\s*\[\s*\],\s*?\r?\n/m, '');
    // Angular 22 defaults to OnPush. Keep the explicit workspace convention.
    if (
      major >= 22 &&
      merged.changeDetection === 'OnPush' &&
      !fixed.includes('changeDetection:')
    ) {
      fixed = fixed
        .replace(
          /import \{ Component([, }])/,
          'import { ChangeDetectionStrategy, Component$1'
        )
        .replace(
          '@Component({',
          '@Component({\n  changeDetection: ChangeDetectionStrategy.OnPush,'
        );
    }
    if (fixed !== source) tree.write(change.path, fixed);
  }
  if (skeleton) {
    await generateSkeleton(tree, {
      path: directory,
      module: merged.module,
      prefix: merged.prefix,
      skeletonType,
      skipFormat: true,
    });
  }
  if (story || agents || api)
    await documentComponent(tree, {
      path: directory,
      story,
      agents,
      api: api || agents,
      skipFormat: true,
    });
  if (!merged.skipFormat) await formatFiles(tree);
  return result;
}

// Leave the test structure visible, but do not report an empty assertion as
// passing. Only transform the scaffold just created in this Nx Tree.
function commentSpec(source: string) {
  const lines = source.split(/\r?\n/);
  if (
    !lines.some((line) => /^describe\(/.test(line)) ||
    !lines.some((line) => /^\s*it\(/.test(line))
  ) {
    throw new Error(
      'Unrecognized Angular spec template. Use --skipTests or review the new template.'
    );
  }
  return lines
    .map((line) => {
      if (/^describe\(/.test(line))
        return line.replace('describe(', 'describe.skip(');
      if (
        !line.trim() ||
        /^  (?:beforeEach|it)\(/.test(line) ||
        /^(?:  )?\}\);$/.test(line)
      )
        return line;
      return line.replace(/^(\s*)/, '$1// ');
    })
    .join('\n');
}
