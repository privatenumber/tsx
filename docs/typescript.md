# TypeScript

tsx runs TypeScript without checking types. It removes type syntax and transforms code for execution, so a program can run even when TypeScript reports a type error. tsx does not require the `typescript` package to be installed.

Use TypeScript's `tsc` command separately to check types. This page sets up a workflow with two independent commands: one to run your code, and one to check it.

## Development workflow

Run your program with tsx while developing. Editors such as [VS Code](https://code.visualstudio.com/docs/languages/typescript) can show type errors as you edit, without blocking execution.

For projects, also run a whole-project type check before accepting changes, for example in CI. Editor diagnostics do not replace a repeatable project check.

## Installation

In a project with a `package.json`, install tsx, TypeScript, and Node.js type definitions. Check the [Node.js requirements](./compatibility.md#nodejs-support) and [TypeScript compiler requirements](./compatibility.md#typescript-compiler) first. Run all commands on this page from the project root.

::: code-group
```sh [npm]
npm install -D tsx typescript @types/node
```

```sh [pnpm]
pnpm add -D tsx typescript @types/node
```

```sh [yarn]
yarn add -D tsx typescript @types/node
```
:::

`typescript` provides `tsc`. `@types/node` describes Node.js APIs for the type checker; choose a version appropriate for the Node.js version your project supports.

## tsconfig.json

[`tsconfig.json`](https://www.typescriptlang.org/tsconfig/) configures the TypeScript project. tsx also reads supported options from this file, but it does not run the TypeScript compiler.

### Recommendation

Create this configuration file in the project root:

`tsconfig.json`

```jsonc
{
	"compilerOptions": {
		// Treat files as modules even without import/export
		"moduleDetection": "force",

		// Preserve module syntax and use bundler-style resolution
		"module": "Preserve",

		// Check types without emitting JavaScript; tsx runs the source
		"noEmit": true,

		// Allow explicit TypeScript extensions in imports
		"allowImportingTsExtensions": true,

		// Allow JSON and JavaScript imports
		"resolveJsonModule": true,
		"allowJs": true,

		// Enable TypeScript's interoperability checks for CommonJS imports
		"esModuleInterop": true,

		// Check compatibility with single-file transformation
		"isolatedModules": true
	}
}
```

This is a starting configuration for checking code run with tsx, not a configuration for emitting a Node.js build; see the [TypeScript compiler requirements](./compatibility.md#typescript-compiler). Add other checking options, such as [`strict`](https://www.typescriptlang.org/tsconfig/#strict), according to your project's needs.

`module: "Preserve"` does not select the runtime module format; see [CommonJS and ES modules](./modules.md).

Consider enabling [`verbatimModuleSyntax`](https://www.typescriptlang.org/tsconfig/#verbatimModuleSyntax) to require explicit type-only imports and exports. Existing code may need changes such as `import type { User } from './user'`. See TypeScript's [type-only imports and exports](https://www.typescriptlang.org/docs/handbook/modules/reference.html#type-only-imports-and-exports) reference.

### JSX

For `.jsx` and `.tsx` files, tsx respects these JSX transformation options:

- [`jsx`](https://www.typescriptlang.org/tsconfig/#jsx)
- [`jsxFactory`](https://www.typescriptlang.org/tsconfig/#jsxFactory)
- [`jsxFragmentFactory`](https://www.typescriptlang.org/tsconfig/#jsxFragmentFactory)
- [`jsxImportSource`](https://www.typescriptlang.org/tsconfig/#jsxImportSource)

The `.tsx` extension allows JSX syntax; it does not select or install a JSX library for you.

## Type checking

Create this script in the project root:

`example.ts`

```ts
const name: string = 'world'
console.log(`Hello, ${name}!`)
```

### `package.json` script

Add these scripts to your existing `package.json`:

`package.json` (add to existing scripts)

```json
{
    "scripts": {
        "start": "tsx ./example.ts",
        "type-check": "tsc"
    }
}
```

Run them from the project root:

::: code-group
```sh [npm]
npm start
npm run type-check
```

```sh [pnpm]
pnpm start
pnpm type-check
```

```sh [yarn]
yarn start
yarn type-check
```
:::

The first command prints:

```text
Hello, world!
```

The type check exits successfully without output and does not write JavaScript files because the recommended configuration enables `noEmit`.

To see the difference, change the declaration to `const name: number = 'world'` and run both scripts again. tsx still prints the same greeting, but the type check exits unsuccessfully with this diagnostic excerpt:

```text
error TS2322: Type 'string' is not assignable to type 'number'.
```

### Pre-commit hook

Run the same `type-check` script in CI or, optionally, in a Git hook. For hook installation and configuration, see [simple-git-hooks](https://github.com/toplenboren/simple-git-hooks#readme). Keep the project check independent of tsx so running code does not depend on type-checking success.

## Custom `tsconfig.json` path

By default, tsx detects `tsconfig.json` from the current working directory. To choose a different file, copy the configuration above to `tsconfig.custom.json` and pass `--tsconfig` before the script path:

```sh
npx tsx --tsconfig ./tsconfig.custom.json ./example.ts
```

With the original string declaration in `example.ts`, the command prints:

```text
Hello, world!
```

This selects the configuration for tsx, not for `tsc`. To check the same project configuration, change the `type-check` script to `tsc --project ./tsconfig.custom.json` and run it as above.

## Compiler limitations

tsx uses [esbuild](https://esbuild.github.io) to transform TypeScript. This transformation is separate from TypeScript's type checker:

- Only [supported `tsconfig.json` options](https://esbuild.github.io/content-types/#tsconfig-json) affect transformation. Type-checking options do not make tsx check types.
- [`emitDecoratorMetadata`](https://www.typescriptlang.org/tsconfig/#emitDecoratorMetadata) is not supported because it requires type information.
- Direct `eval()` can behave differently after transformation; do not rely on it to access local variables by their original names.

See esbuild's [JavaScript caveats](https://esbuild.github.io/content-types/#javascript-caveats) and [TypeScript caveats](https://esbuild.github.io/content-types/#typescript-caveats) for the transformation constraints. To produce JavaScript files for other users or deployment tools, see [Build for distribution](./compilation.md).

## Troubleshooting

If `tsc` rejects a configuration option or its value, check the installed compiler against the [TypeScript compiler requirements](./compatibility.md#typescript-compiler). Run the project's `type-check` script so it uses the locally installed compiler rather than a global installation.
