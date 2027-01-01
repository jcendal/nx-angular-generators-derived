#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

type Options = Record<string, string>;
const packageName = '@jcendal/nx-angular-generators-derived';

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

export function getLastPathSegment(path: string): string {
  return normalize(path).split('/').pop() || '';
}

export function parseArgs(args: string[]) {
  const [generatorType, path, ...flags] = args;
  if (
    !generatorType ||
    !path ||
    generatorType.startsWith('-') ||
    path.startsWith('-') ||
    !getLastPathSegment(path)
  ) {
    throw new Error(
      'Usage: nx-angular-generators-derived <generator> <path> [--option=value]'
    );
  }
  const options: Options = {};
  for (let i = 0; i < flags.length; i++) {
    const match = /^--([\w.-]+)(?:=([\s\S]*))?$/.exec(flags[i]);
    if (
      !match ||
      ['__proto__', 'constructor', 'prototype'].includes(match[1])
    ) {
      throw new Error('Expected a named --option or --option=value.');
    }
    const key = match[1];
    let value = match[2];
    if (value === undefined && flags[i + 1] && !flags[i + 1].startsWith('--')) {
      value = flags[++i];
    }
    if (value === undefined && key.startsWith('no-')) {
      options[key.slice(3)] = 'false';
    } else {
      options[key] = value ?? 'true';
    }
  }
  return { generatorType, path: normalize(path), options };
}

export function buildNxArgs(
  generatorType: string,
  path: string,
  options: Options,
  angularMajor?: number
): string[] {
  const library = generatorType === 'library';
  const directory = normalize(path);
  const name = getLastPathSegment(directory);
  const flags = { ...options };
  const migrated = angularMajor !== undefined && angularMajor >= 20;
  const directoryCommand = ['skeleton', 'document', 'enable-tests'].includes(
    generatorType
  );
  const derived =
    angularMajor !== undefined &&
    angularMajor >= 18 &&
    (library || directoryCommand || generatorType === 'component');
  const collection = derived ? packageName : '@nx/angular';
  const args = [
    'g',
    `${collection}:${generatorType}`,
    library || directoryCommand ? directory : `${directory}/${name}`,
  ];
  if (!library && !directoryCommand) {
    args.push('--name=' + (flags.name || name));
    delete flags.name;
  }
  if (flags.module && !flags.module.endsWith('.module.ts')) {
    flags.module += '.module.ts';
  }
  if (library && 'importPathPrefix' in flags) {
    const prefix = normalize(flags.importPathPrefix.trim());
    if (prefix)
      flags.importPath ??= `${prefix}/${directory.replace(/^libs\//, '')}`;
    delete flags.importPathPrefix;
  }
  if (angularMajor !== undefined) {
    if (library || ['component', 'directive', 'pipe'].includes(generatorType)) {
      flags.standalone ??= 'false';
    }
    if (
      migrated &&
      ['component', 'directive', 'service'].includes(generatorType)
    ) {
      flags.type ??= generatorType;
    }
    if (
      migrated &&
      ['module', 'pipe', 'guard', 'interceptor', 'resolver'].includes(
        generatorType
      )
    ) {
      flags.typeSeparator ??= '.';
    }
    if (
      generatorType === 'component' &&
      angularMajor >= 22 &&
      flags.changeDetection === 'Default'
    ) {
      flags.changeDetection = 'Eager';
    }
  }
  for (const [key, value] of Object.entries(flags))
    args.push(`--${key}=${value}`);
  return args;
}

// Keep the historical string API for display. The CLI passes argv directly to Node.
export function buildNxCommand(
  generatorType: string,
  path: string,
  options: Options
): string {
  return ['npx', 'nx', ...buildNxArgs(generatorType, path, options)]
    .map((arg) =>
      /^[a-zA-Z0-9_@.\/:=,-]+$/.test(arg)
        ? arg
        : "'" + arg.replace(/'/g, "'\\''") + "'"
    )
    .join(' ');
}

function main() {
  const { generatorType, path, options } = parseArgs(process.argv.slice(2));
  const workspace = createRequire(join(process.cwd(), 'package.json'));
  const major = Number(
    workspace('@angular/core/package.json').version.split('.')[0]
  );
  const profile: number | undefined = require('../package.json').angularMajor;
  if (profile !== undefined && major !== profile) {
    throw new Error(
      `Angular ${major} detected. Install ${packageName}@angular-${major} for this workspace.`
    );
  }
  const result = spawnSync(
    process.execPath,
    [
      workspace.resolve('nx/bin/nx'),
      ...buildNxArgs(generatorType, path, options, major),
    ],
    { stdio: 'inherit' }
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Generator failed');
    process.exitCode = 1;
  }
}
