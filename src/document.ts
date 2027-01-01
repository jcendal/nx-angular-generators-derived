import { formatFiles, type Tree } from '@nx/devkit';
import * as ts from 'typescript';
import { componentPath } from './skeleton';

type Options = {
  path: string;
  story?: boolean;
  agents?: boolean;
  api?: boolean;
  skipFormat?: boolean;
};
const marker = '<!-- nx-angular-generators-derived -->';
function guide(tree: Tree, file: string, content: string) {
  if (tree.exists(file) && !tree.read(file, 'utf-8')?.startsWith(marker))
    throw new Error('Refusing to overwrite ' + file);
  tree.write(file, marker + '\n' + content);
}

export function inspectComponent(file: string, source: string) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function decorator(
    node: ts.ClassDeclaration | ts.ClassElement,
    name: string
  ) {
    if (!ts.canHaveDecorators(node)) return;
    for (const item of ts.getDecorators(node) ?? []) {
      const call = item.expression;
      if (ts.isCallExpression(call) && call.expression.getText(ast) === name)
        return call;
    }
  }
  function option(obj: ts.Expression | undefined, key: string) {
    if (obj && ts.isObjectLiteralExpression(obj)) {
      for (const member of obj.properties)
        if (ts.isPropertyAssignment(member) && member.name.getText(ast) === key)
          return member.initializer;
    }
  }
  const classes = ast.statements
    .filter(ts.isClassDeclaration)
    .filter((c) => decorator(c, 'Component'));
  const cls = classes[0];
  if (classes.length !== 1 || !cls.name)
    throw new Error('Expected exactly one named @Component.');
  const meta = decorator(cls, 'Component')!.arguments[0];
  const selector = option(meta, 'selector');
  if (
    !selector ||
    !ts.isStringLiteralLike(selector) ||
    !/^[a-z][a-z0-9-]*$/.test(selector.text)
  )
    throw new Error('Expected an element selector.');
  function bindings(kind: string) {
    return cls.members.flatMap((member) => {
      const binding = decorator(member, kind);
      if (!binding || !member.name) return [];
      const field = member.name.getText(ast);
      const arg = binding.arguments[0];
      const alias = option(arg, 'alias') ?? arg;
      const type =
        ts.isPropertyDeclaration(member) || ts.isSetAccessor(member)
          ? ts.isPropertyDeclaration(member)
            ? member.type
            : member.parameters[0]?.type
          : undefined;
      return [
        {
          field,
          name: alias && ts.isStringLiteralLike(alias) ? alias.text : field,
          type: type?.getText(ast) ?? null,
          required: option(arg, 'required')?.kind === ts.SyntaxKind.TrueKeyword,
        },
      ];
    });
  }
  return {
    component: cls.name.text,
    source: file,
    selector: selector.text,
    inputs: bindings('Input'),
    outputs: bindings('Output'),
  };
}

export default async function documentComponent(tree: Tree, options: Options) {
  const dir = componentPath(options.path);
  const base = dir.split('/').pop()!;
  const path = dir + '/' + base;
  const file = path + '.component.ts';
  if (!tree.isFile(file))
    throw new Error('Expected an existing component directory.');
  const info = inspectComponent(file, tree.read(file, 'utf-8')!);
  const loading = dir + '/skeleton-' + base + '.component.ts';
  const skeleton = tree.exists(loading)
    ? inspectComponent(loading, tree.read(loading, 'utf-8')!)
    : undefined;
  const example = '<' + info.selector + '></' + info.selector + '>';
  if (options.story) {
    const story = path + '.stories.ts';
    if (tree.exists(story)) throw new Error('Refusing to overwrite ' + story);
    const imports = [
      'import { ' + info.component + " } from './" + base + ".component';",
    ];
    if (skeleton)
      imports.push(
        'import { ' +
          skeleton.component +
          " } from './skeleton-" +
          base +
          ".component';"
      );
    const title = dir.replace(/^libs\//, '').replace('/src/lib/', '/');
    tree.write(
      story,
      imports.join('\n') +
        `

export default {
  title: '${title}',
  component: ${info.component},
  tags: ['autodocs'],
};

export const Default = {};
` +
        (skeleton
          ? `
export const Loading = {
  render: () => ({
    moduleMetadata: { declarations: [${skeleton.component}] },
    template: '<${skeleton.selector}></${skeleton.selector}>',
  }),
};
`
          : '')
    );
  }
  if (options.api !== false) {
    const out = path + '.api.json';
    if (
      tree.exists(out) &&
      JSON.parse(tree.read(out, 'utf-8')!).generatedBy !==
        'nx-angular-generators-derived'
    )
      throw new Error('Refusing to overwrite ' + out);
    tree.write(
      out,
      JSON.stringify(
        {
          generatedBy: 'nx-angular-generators-derived',
          ...info,
          example,
          skeleton: skeleton?.selector ?? null,
        },
        null,
        2
      ) + '\n'
    );
  }
  if (options.agents) {
    const list = (items: typeof info.inputs) =>
      items.map((x) => x.name + (x.required ? ' (required)' : '')).join(', ') ||
      'None';
    guide(
      tree,
      dir + '/AGENTS.md',
      `# ${info.component}

Source file [${base}.component.ts](./${base}.component.ts)

## Usage

\`\`\`html
${example}
\`\`\`

Supply all required inputs. Check the owning module's exports before external use.

- Inputs — ${list(info.inputs)}
- Outputs — ${list(info.outputs)}
- Loading selector — ${skeleton?.selector ?? 'None'}
`
    );
  }
  if (!options.skipFormat) await formatFiles(tree);
}
