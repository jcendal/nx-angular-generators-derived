# Nx Angular Generators Derived

Generate Angular libraries and components with classic module names using your
workspace's Nx installation. Choose the release matching your Angular major.

| Angular       | npm tag    | Generator | Tested Nx versions      |
| ------------- | ---------- | --------- | ----------------------- |
| 18.2          | angular-18 | 18.0.0    | 20.1.0, 20.8.4          |
| 19.2          | angular-19 | 19.0.0    | 20.8.4, 21.6.11         |
| 20.3          | angular-20 | 20.0.0    | 21.6.11, 22.7.12        |
| 21.2          | angular-21 | 21.0.0    | 22.7.12, 23.3.3, 24.2.1 |
| 22.1 and 22.3 | angular-22 | 22.0.0    | 24.2.1                  |

These are release profiles. Check tag availability before installation or use
the local tarball. The original 1.4.1 line does not support the new flags.

Pair nx, @nx/devkit and @nx/angular at the same exact version. Use the
[Angular compatibility matrix](https://angular.dev/reference/versions) for Node
and TypeScript. The release CLI checks the installed Angular major. Update the
generator alongside Angular. For example, on Angular 21 use

```sh
npm install --save-dev --save-exact @jcendal/nx-angular-generators-derived@angular-21
```

## Generate files

Run these commands from the workspace root. The first command only previews
changes. Remove the flag to generate files.

```sh
npx nx-angular-generators-derived library libs/shared/ui/toasts --importPathPrefix=@example --dry-run
npx nx-angular-generators-derived library libs/shared/ui/toasts --importPathPrefix=@example
npx nx-angular-generators-derived component libs/shared/ui/toasts/src/lib/notice --module=toasts
```

For an existing script called g, use
`npm run g -- component <directory> --module=toasts`. The example derives the
import path `@example/shared/ui/toasts`, creates `toasts.module.ts` and declares
`NoticeComponent` in that module. The component lives in
`notice/notice.component.ts` with its template, stylesheet and test. The module
name can include the .module.ts suffix. Paths with spaces and values containing
equals signs are passed as separate arguments without a shell.

## Library and component options

```sh
npx nx-angular-generators-derived library libs/shared/ui/toasts --qualifiedName --importPathPrefix=@example --tags=domain:shared,type:ui
npx nx-angular-generators-derived component libs/shared/ui/toasts/src/lib/notice --module=shared-ui-toasts --skeleton
npx nx-angular-generators-derived library libs/shared/ui/cards --tests --importPathPrefix=@example
```

- For NgModule libraries, the generator disables
  `@angular-eslint/prefer-standalone` in the new library's TypeScript rules.
  This applies to legacy ESLint JSON and flat configs. Standalone libraries,
  existing configs and other Angular rules keep their defaults.
- Libraries using Jest retain the config, test setup and spec TypeScript config.
  By default Nx skips the new library in test runs. The adapter removes its
  explicit Jest target and excludes only its config from any registered
  @nx/jest/plugin. Calling Jest directly can still run these files. Pass
  `--tests` at creation to retain the upstream test target or inference. This
  option requires Jest. Existing libraries stay unchanged.
- For an existing library, review its Nx graph before enabling tests. Restore
  the project's test executor from a matching enabled library with the correct
  local Jest path, or remove only its config path from the Jest plugin
  exclusions when using inference. Verify with `nx show project <name>`.
- `--qualifiedName` uses all segments under libs/ for the Nx project, module,
  README and Jest display name. It keeps the public import path and adds the
  workspace lint header to the generated Jest config. The short project name
  remains the default. Pass tags explicitly with `--tags`.
- Components keep their spec file with a skipped suite and commented test
  implementation. Restore the implementation and change `describe.skip` to
  `describe` to run a real test. `--skipTests` omits this file. A library's
  `--tests` option does not enable placeholder assertions.
- `--skeleton` declares a second OnPush component in the same NgModule. It adds
  just `notice/skeleton-notice.component.ts` with an inline template and styles.
  The placeholder uses the host's c-skeleton-shape and c-skeleton-shape-line
  classes. If the workspace contains
  `libs/shared/styles/src/themes/default/eccocar.scss`, configure that Sass
  include path for inline SCSS. Wire the selector into your own loading state.
  The generator rejects duplicate files and standalone or skipImport mode.

## Optional scaffolds and existing projects

```sh
npx nx-angular-generators-derived library libs/shared/ui/toasts --agents --inferTags --qualifiedName --importPathPrefix=@example
npx nx-angular-generators-derived component libs/shared/ui/toasts/src/lib/notice --module=shared-ui-toasts --skeletonType=card --story --agents --api
npx nx-angular-generators-derived enable-tests libs/shared/ui/toasts --dry-run
npx nx-angular-generators-derived document libs/shared/ui/toasts/src/lib/notice --agents
```

- Use `--inferTags` on a recognized libs/shared, libs/rac or libs/transfers path
  with one identifiable kind. Explicit `--tags` takes precedence.
- `--agents` creates an AGENTS.md guide at the new library or component.
  Component guides and API JSON are generated files. Regenerate with `document`
  after editing inputs or outputs. Hand-written guides are protected. The parser
  reads directly declared @Input and @Output decorators on a single class with
  an element selector. It reports aliases, required flags and explicit types. It
  does not infer inherited bindings or runtime values.
- `--story` adds a CSF file with Default and, when available, Loading. This
  requires a configured Angular Storybook for preview. Supply real args,
  providers and imports as the component evolves. Existing stories are
  protected.
- `--skeletonType` implies `--skeleton` and accepts line, avatar, card, list or
  table. For a component that exists, use the same generator directly with
  `npx nx-angular-generators-derived skeleton <component-directory> --module=<name>`.
- `enable-tests` reconnects an existing library with one retained Jest config.
  It restores an executor on classic projects or removes the exact config
  exclusion in plugin workspaces. Review any broader custom filters manually.
  Verify the target with `nx show project <name> --json` and add real tests.

## Workspace defaults

Module declarations are the default for these releases. The wrapper respects
explicit options such as `--standalone=true` or `--skipTests=true`. The
following nx.json settings reproduce the tested SCSS, selector, change detection
and test defaults.

```json
{
  "generators": {
    "@nx/angular:library": {
      "prefix": "app",
      "standalone": false,
      "unitTestRunner": "jest",
      "linter": "eslint"
    },
    "@nx/angular:component": {
      "prefix": "app",
      "style": "scss",
      "standalone": false,
      "changeDetection": "OnPush"
    }
  }
}
```

- Angular 19+ declares module components explicitly as non-standalone and
  removes the empty imports metadata emitted by some Nx versions.
- Angular 20+ retains classic suffixes and the module separator independent of
  changes to the default style guide.
- Newer Nx versions can use jest.config.cts. CommonJS workspaces retain the
  legacy jest.config.ts filename and matching target references. ESM packages
  retain the explicit .cts extension. Flat ESLint configurations require the
  appropriate angular-eslint and typescript-eslint packages in the workspace.
- Angular 22 keeps an explicit OnPush when requested. An explicit Default maps
  to Eager. The CLI delegates the rest of the implementation to the installed
  Angular plugin.

The contract covers the generated Angular library, public alias, NgModule,
component, selector, external files and test. Nx versions can vary formatting,
test scaffolding, lint files and target inference. Consumer-specific scripts
that overwrite generated files must maintain their own compatibility.

## API and verification

The public entry exports getLastPathSegment, parseArgs, buildNxCommand and
buildNxArgs. Use buildNxArgs with the Angular major for an argument vector. The
legacy buildNxCommand produces a display string for the original direct Nx
command. The CLI resolves the installed Nx executable from the consumer.

Run `npm test` in the source checkout. Pack a release with
`npm run pack:angular -- 21.0.0`. Verify the tarball in a disposable workspace
with
`npm run test:consumer -- 21.2-nx24 dist/jcendal-nx-angular-generators-derived-21.0.0.tgz`.
See test/versions.json for the complete matrix. Each consumer runs both dry
runs, real generation, strict Angular compilation and Nx test selection. A
disposable test creates the regular component and renders the skeleton while the
generated test suite stays skipped.

## License

MIT
