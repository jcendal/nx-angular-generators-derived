import {
  formatFiles,
  joinPathFragments,
  names,
  readNxJson,
  type Tree,
} from '@nx/devkit';

const line = '<div class="c-skeleton-shape c-skeleton-shape-line"></div>';
const avatar =
  '<div class="c-skeleton-shape c-skeleton-shape-circle--sm"></div>';
const row = '<div class="row">' + avatar + line + '</div>';
const shapes = {
  line,
  avatar,
  card: '<div class="c-skeleton-card">' + row + line + '</div>',
  list: row.repeat(3),
  table: ('<div class="row">' + line.repeat(3) + '</div>').repeat(3),
};
type Options = {
  path: string;
  module?: string;
  prefix?: string;
  skeletonType?: string;
  skipFormat?: boolean;
};

export function componentPath(input: string) {
  const path = input.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path))
    throw new Error('Provide a relative workspace directory.');
  return path;
}

export default async function generateSkeleton(tree: Tree, options: Options) {
  const input = componentPath(options.path);
  const directory = input.split('/').pop()!.startsWith('skeleton-')
    ? input.slice(0, input.lastIndexOf('/'))
    : input;
  const base = directory.split('/').pop()!;
  const name = 'skeleton-' + base;
  const target = joinPathFragments(directory, name);
  if (
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(base) ||
    (input !== directory && input !== target) ||
    !tree.exists(directory + '/' + base + '.component.ts')
  )
    throw new Error(
      'Provide the existing component directory that will use the skeleton.'
    );
  if (
    tree
      .children(directory)
      .some((f) => f === name || f.startsWith(name + '.component.'))
  )
    throw new Error('The skeleton already exists.');
  const defaults = readNxJson(tree).generators ?? {};
  const prefix =
    options.prefix ??
    defaults['@nx/angular:component']?.prefix ??
    defaults['@nx/angular']?.component?.prefix ??
    'app';
  if (!/^[a-z][a-z0-9-]*$/.test(prefix))
    throw new Error('Invalid skeleton prefix.');
  const shape = options.skeletonType ?? 'line';
  if (!Object.prototype.hasOwnProperty.call(shapes, shape))
    throw new Error('Unknown skeleton type.');
  const { componentGenerator } = require('@nx/angular/generators');
  const callback = await componentGenerator(tree, {
    path: target,
    name,
    type: 'component',
    module: options.module,
    prefix,
    standalone: false,
    changeDetection: 'OnPush',
    inlineTemplate: true,
    inlineStyle: true,
    style: 'scss',
    skipTests: true,
    skipFormat: true,
  });
  const file = target + '.component.ts';
  if (!tree.exists(file)) throw new Error('Unexpected skeleton output path.');
  const theme = tree.exists(
    'libs/shared/styles/src/themes/default/eccocar.scss'
  )
    ? "    @use 'eccocar' as ecco;\n\n"
    : '';
  const markup =
    shape === 'line'
      ? line.replace('></div>', ' aria-hidden="true"></div>')
      : '<div class="placeholder" aria-hidden="true">' +
        shapes[shape] +
        '</div>';
  const layout = ['card', 'table', 'list'].includes(shape)
    ? `
    .placeholder, .c-skeleton-card {
      display: grid;
      gap: 0.75rem;
    }

    .row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .row > .c-skeleton-shape-line {
      flex: 1;
    }
`
    : '';
  tree.write(
    file,
    `import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: '${prefix}-${name}',
  standalone: false,
  template: \`
    ${markup}
  \`,
  styles: \`
${theme}    :host {
      display: block;
    }
${layout}  \`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ${names(name).className}Component {}
`
  );
  if (!options.skipFormat) await formatFiles(tree);
  return callback;
}
