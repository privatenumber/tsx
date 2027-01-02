import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
	describe, test, expect, skip,
} from 'manten';
import { execaNode } from 'execa';
import { createFixture } from 'fs-fixture';
import { tsxEsmApiPath, tsxEsmPath, type NodeApis } from '../utils/tsx';
import { createPackageJson, createTsconfig } from '../fixtures';
import { processInteract } from '../utils/process-interact.js';
import { isFeatureSupported, moduleRegisterHooksCjsReload, type Version } from '../../src/utils/node-features.js';
import { cjsNamespace } from './compat/cjs-namespace.js';

// Lightweight tests for behaviors that vary across Node versions.
// Run on every Node version in the CI matrix.
export const versionSensitiveTests = (node: NodeApis) => describe('Version-sensitive', async () => {
	cjsNamespace(node);
	if (node.supports.moduleRegister) {
		for (const preload of ['dep', './preload/index.cjs']) {
			for (const plainFirst of [true, false]) {
				test(`isolates CommonJS child caches (${preload}, plain first: ${plainFirst})`, async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({}),
						// Avoid Node's separate CJS reexport preparse path on older releases.
						'config.cts': 'const dep = require("dep"); module.exports = dep;',
						'other.cts': 'const dep = require("dep"); module.exports = dep;',
						'preload/index.cjs': 'module.exports = require("dep");',
						'node_modules/dep': {
							'package.json': createPackageJson({ name: 'dep' }),
							'index.js': 'exports.child = require("./child.js"); exports.again = () => require("./child.js");',
							'child.js': 'module.exports = {};',
						},
						'index.mjs': `
							import assert from 'node:assert/strict';
							import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

							const loadPlain = async () => (await import(${JSON.stringify(preload)})).default;
							const loadNamespaced = async () => {
								const result = await tsImport('./config.cts', import.meta.url);
								return result.default ?? result;
							};
							const first = await ${plainFirst ? 'loadPlain' : 'loadNamespaced'}();
							const second = await ${plainFirst ? 'loadNamespaced' : 'loadPlain'}();
							const thirdResult = await tsImport('./other.cts', import.meta.url);
							const third = thirdResult.default ?? thirdResult;
							assert.notEqual(first, second);
							assert.notEqual(first.child, second.child);
							assert.notEqual(third, first);
							assert.notEqual(third, second);
							assert.notEqual(third.child, first.child);
							assert.notEqual(third.child, second.child);
							for (const instance of [first, second, third]) {
								assert.equal(instance.again(), instance.child);
							}
						`,
					});

					await execaNode(fixture.getPath('index.mjs'), {
						nodePath: node.path,
						nodeOptions: [],
					});
				});
			}
		}
	}

	if (node.supports.moduleRegisterHooksCjsReload) {
		test('composes with other registerHooks loaders', async () => {
			// Node now routes imported CJS through the normal require path even
			// when synchronous hooks provide source.
			// https://github.com/nodejs/node/blob/v26.13.0/lib/internal/modules/esm/translators.js#L240-L252
			const usesNativeRequire = isFeatureSupported([
				[24, 18, 0],
				// 25.x: not backported (verified 25.9.0).
				[26, 2, 0],
			], node.version.split('.').map(Number) as Version);
			await using fixture = await createFixture({
				'observer.mjs': `
					import { registerHooks } from 'node:module';

					const events = [];
					const record = (event) => {
						events.push(event);
					};

					registerHooks({
						resolve(specifier, context, nextResolve) {
							const result = nextResolve(specifier, context);
							if (specifier.endsWith('.ts')) {
								record({
									hook: 'resolve',
									specifier,
									format: result.format ?? null,
								});
							}
							return result;
						},
						load(url, context, nextLoad) {
							const result = nextLoad(url, context);
							if (url.endsWith('.ts')) {
								record({
									hook: 'load',
									file: url.slice(url.lastIndexOf('/') + 1),
									format: result.format ?? null,
									sourceType: typeof result.source,
								});
								if (typeof result.source === 'string') {
									result.source = result.source.replace('loaded', 'composed');
								}
							}
							return result;
						},
					});

					process.once('beforeExit', () => {
						console.log(JSON.stringify(events));
					});
					`,
				'entry.ts': `
					import { value } from './value.ts';

					console.log(\`entry:\${value}\`);
					`,
				'value.ts': 'export const value: string = "loaded";',
			});

			const run = async (
				nodeOptions: string[],
				expectedEvents: unknown[],
				expectedValue: string,
			) => {
				const process = await execaNode(fixture.getPath('entry.ts'), {
					nodePath: node.path,
					nodeOptions,
					reject: false,
				});

				expect(process.exitCode).toBe(0);
				expect(process.stderr).toBe('');
				const stdoutLines = process.stdout.split('\n');
				expect(stdoutLines[0]).toBe(`entry:${expectedValue}`);
				expect(JSON.parse(stdoutLines[1])).toEqual(expectedEvents);
			};
			const observerUrl = pathToFileURL(fixture.getPath('observer.mjs')).toString();

			await run(
				['--import', observerUrl, '--import', tsxEsmPath],
				[
					{
						hook: 'resolve',
						specifier: pathToFileURL(fixture.getPath('entry.ts')).toString(),
						format: null,
					},
					{
						hook: 'load',
						file: 'entry.ts',
						format: 'commonjs',
						sourceType: 'object',
					},
					{
						hook: 'resolve',
						specifier: usesNativeRequire ? './value.ts' : pathToFileURL(fixture.getPath('value.ts')).toString(),
						format: null,
					},
					{
						hook: 'load',
						file: 'value.ts',
						format: 'commonjs',
						sourceType: usesNativeRequire ? 'string' : 'object',
					},
				],
				usesNativeRequire ? 'composed' : 'loaded',
			);
			await run(
				['--import', tsxEsmPath, '--import', observerUrl],
				[
					{
						hook: 'resolve',
						specifier: pathToFileURL(fixture.getPath('entry.ts')).toString(),
						format: 'commonjs',
					},
					{
						hook: 'load',
						file: 'entry.ts',
						format: 'commonjs',
						sourceType: 'string',
					},
					{
						hook: 'resolve',
						specifier: usesNativeRequire ? './value.ts' : pathToFileURL(fixture.getPath('value.ts')).toString(),
						format: 'commonjs',
					},
					{
						hook: 'load',
						file: 'value.ts',
						format: usesNativeRequire ? 'module' : 'commonjs',
						sourceType: 'string',
					},
				],
				'composed',
			);
		});

		test('runs when a TypeScript pre-import registers an async loader', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'hook.ts': `
					import { register } from 'node:module';

					register('fixture-loader/hook.mjs', import.meta.url);
					`,
				// enum forces tsx to actually transform the entrypoint; Node native
				// type-stripping rejects it, so the assertion proves the loader ran.
				'main.ts': 'enum Mode { Run = "run" } console.log("entrypoint:" + Mode.Run);',
				'node_modules/fixture-loader/hook.mjs': `
					export const resolve = async (specifier, context, nextResolve) => (
						nextResolve(specifier, context)
					);
					`,
			});

			const { exitCode, stdout } = await node.tsx(['main.ts'], {
				cwd: fixture.path,
				env: {
					NODE_OPTIONS: `--import ${pathToFileURL(fixture.getPath('hook.ts')).toString()}`,
				},
			});

			expect(exitCode).toBe(0);
			expect(stdout).toBe('entrypoint:run');
		});

		test('runs when a direct TypeScript pre-import registers an async loader', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				// .mts hook exercises the non-.ts branch of isTypeScriptImport,
				// and the --import=<specifier> form below exercises the equals-form
				// branch of collectImportSpecifiers.
				'hook.mts': `
					import { register } from 'node:module';

					register('fixture-loader/hook.mjs', import.meta.url);
					`,
				'main.ts': 'enum Mode { Run = "run" } console.log("entrypoint:" + Mode.Run);',
				'node_modules/fixture-loader/hook.mjs': `
					export const resolve = async (specifier, context, nextResolve) => (
						nextResolve(specifier, context)
					);
					`,
			});

			const process = await execaNode('main.ts', {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: [
					'--import=./hook.mts',
					'--import',
					tsxEsmPath,
				],
				reject: false,
			});

			expect(process.exitCode).toBe(0);
			expect(process.stdout).toBe('entrypoint:run');
		});

		test('runs when a direct TypeScript pre-import precedes tsx as an absolute path', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'hook.ts': `
					import { register } from 'node:module';

					register('fixture-loader/hook.mjs', import.meta.url);
					`,
				// enum forces tsx to actually transform the entrypoint; Node native
				// type-stripping rejects it, so the assertion proves the loader ran.
				'main.ts': 'enum Mode { Run = "run" } console.log("entrypoint:" + Mode.Run);',
				'node_modules/fixture-loader/hook.mjs': `
					export const resolve = async (specifier, context, nextResolve) => (
						nextResolve(specifier, context)
					);
					`,
			});

			const process = await execaNode('main.ts', {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: [
					'--import',
					'./hook.ts',
					'--import',
					decodeURI(new URL(tsxEsmPath).pathname),
				],
				reject: false,
			});

			expect(process.exitCode).toBe(0);
			expect(process.stdout).toBe('entrypoint:run');
		});

		test('dynamic TypeScript import evaluates with an async loader hook', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'async-hooks.mjs': `
					export const resolve = async (specifier, context, nextResolve) => (
						nextResolve(specifier, context)
					);

					export const load = async (url, context, nextLoad) => (
						nextLoad(url, context)
					);
					`,
				'entry.ts': `
					import { register } from 'node:module';

					register('./async-hooks.mjs', import.meta.url);

					const imported = await import('./sibling.ts');

					console.log(JSON.stringify({
						keys: Object.keys(imported),
						value: imported.value,
					}));
					`,
				'sibling.ts': `
					console.log('sibling evaluated');

					export const value = 'loaded';
					`,
			});

			const process = await execaNode('entry.ts', {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: [
					'--import',
					tsxEsmPath,
				],
				reject: false,
			});

			expect(process.exitCode).toBe(0);
			expect(process.stdout.split('\n')).toEqual([
				'sibling evaluated',
				JSON.stringify({
					keys: ['value'],
					value: 'loaded',
				}),
			]);
		});

		test('sync ESM hook preserves CJS JSON require', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'require("fake-mocha/lib/mocha.js");',
				'node_modules/fake-mocha': {
					'package.json': createPackageJson({ type: 'commonjs' }),
					lib: {
						'mocha.js': `
							const mocharc = require("./mocharc.json");

							console.log(JSON.stringify(mocharc));
							`,
						'mocharc.json': JSON.stringify({
							diff: true,
							extension: ['js', 'cjs', 'mjs'],
						}),
					},
				},
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.exitCode).toBe(0);
			expect(process.stderr).toBe('');
			expect(JSON.parse(process.stdout)).toEqual({
				diff: true,
				extension: ['js', 'cjs', 'mjs'],
			});
		});

		test('sync ESM hook preserves literal hash characters in CommonJS paths', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'require("./file#1.js");',
				'file#1.js': 'console.log("literal-hash");',
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.exitCode).toBe(0);
			expect(process.stderr).toBe('');
			expect(process.stdout).toBe('literal-hash');
		});

		// https://github.com/privatenumber/tsx/issues/800
		test('sync ESM hook resolves directory requires inside dependencies', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'console.log(JSON.stringify(require("dep")));',
				node_modules: {
					// Bare dependency required with a trailing slash, like
					// readable-stream's `require('process/')`. The trailing slash
					// must not be treated as a relative directory.
					'bare-dep': {
						'package.json': createPackageJson({
							type: 'commonjs',
							main: './index.js',
						}),
						'index.js': 'module.exports = "bare-ok";',
					},
					dep: {
						'package.json': createPackageJson({
							type: 'commonjs',
							main: './lib/sub/entry.js',
						}),
						lib: {
							// `require('..')` from the nested entry resolves here.
							'index.js': 'module.exports = { parent: "parent-ok" };',
							sub: {
								'entry.js': `
									const parent = require('..');
									const bare = require('bare-dep/');
									module.exports = { parent: parent.parent, bare };
									`,
							},
						},
					},
				},
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.stderr).toBe('');
			expect(process.exitCode).toBe(0);
			expect(JSON.parse(process.stdout)).toEqual({
				parent: 'parent-ok',
				bare: 'bare-ok',
			});
		});

		// https://github.com/privatenumber/tsx/issues/800
		test('sync ESM hook resolves a dependency directory require to a TypeScript index', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'console.log(require("ts-dep").tag);',
				'node_modules/ts-dep': {
					'package.json': createPackageJson({
						type: 'commonjs',
						main: './lib/sub/entry.js',
					}),
					lib: {
						// TypeScript directory index, with no index.js sibling: the
						// type annotation proves it is transformed, not found as JS.
						'index.ts': 'export const tag: string = "ts-index";',
						sub: {
							'entry.js': 'module.exports = require("..");',
						},
					},
				},
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.stderr).toBe('');
			expect(process.exitCode).toBe(0);
			expect(process.stdout).toBe('ts-index');
		});

		// https://github.com/privatenumber/tsx/issues/800
		test('sync ESM hook resolves a dependency directory require via package.json "main"', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'console.log(require("main-dep").from);',
				'node_modules/main-dep': {
					'package.json': createPackageJson({
						type: 'commonjs',
						main: './lib/sub/entry.js',
					}),
					lib: {
						// Nested package.json "main" with no index file: require('..')
						// must fall back to it rather than a synthesized index.
						'package.json': createPackageJson({ main: './real-main.js' }),
						'real-main.js': 'module.exports = { from: "real-main" };',
						sub: {
							'entry.js': 'module.exports = require("..");',
						},
					},
				},
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.stderr).toBe('');
			expect(process.exitCode).toBe(0);
			expect(process.stdout).toBe('real-main');
		});

		// https://github.com/privatenumber/tsx/issues/800
		test('sync ESM hook resolves a trailing-slash package require to a TypeScript main', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'entry.cjs': 'console.log(require("driver-dep").v);',
				node_modules: {
					'driver-dep': {
						'package.json': createPackageJson({
							type: 'commonjs',
							main: './entry.js',
						}),
						// Trailing-slash require of a package whose main is TS-only:
						// must still retry TypeScript extensions on the package main.
						'entry.js': 'module.exports = require("ts-main-pkg/");',
					},
					'ts-main-pkg': {
						'package.json': createPackageJson({
							type: 'commonjs',
							main: './main.js',
						}),
						'main.ts': 'export const v: string = "ts-main";',
					},
				},
			});

			const process = await node.hook(['entry.cjs'], fixture.path);

			expect(process.stderr).toBe('');
			expect(process.exitCode).toBe(0);
			expect(process.stdout).toBe('ts-main');
		});

		await test('watch reruns when imported TypeScript file changes', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'commonjs' }),
				'index.ts': `
					import { value } from './value.ts';
					console.log(value);
					`,
				'value.ts': 'export const value = "first";',
			});

			const tsxProcess = node.tsx(['watch', '--clear-screen=false', 'index.ts'], fixture.path);

			let output = '';
			await processInteract(
				tsxProcess.stdout!,
				[
					async ({ output: stdout }) => {
						output = stdout;
						if (output.includes('first')) {
							await setTimeout(1000);
							await fixture.writeFile('value.ts', 'export const value = "second";');
							return true;
						}
					},
					({ output: stdout }) => {
						output = stdout;
						return output.includes('[tsx] change in ./value.ts Rerunning...');
					},
					({ output: stdout }) => {
						output = stdout;
						return output.includes('second');
					},
				],
				10_000,
			);

			tsxProcess.kill();
			await tsxProcess;

			expect(output).toContain('first');
			expect(output).toContain('[tsx] change in ./value.ts Rerunning...');
			expect(output).toContain('second');
		}, 12_000);

		test('CLI runs without warnings', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'index.ts': 'console.log("loaded" as string)',
			});

			const { exitCode, stderr, stdout } = await node.tsx(['index.ts'], {
				cwd: fixture.path,
				env: {
					NODE_OPTIONS: '--throw-deprecation',
				},
			});
			expect(exitCode).toBe(0);
			expect(stderr).toBe('');
			expect(stdout).toBe('loaded');
		});

		test('ESM loader avoids module.register deprecation', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'index.ts': 'console.log("loaded" as string)',
			});

			const { exitCode, stderr, stdout } = await execaNode(fixture.getPath('index.ts'), {
				nodePath: node.path,
				nodeOptions: ['--throw-deprecation', '--import', tsxEsmPath],
				reject: false,
			});
			expect(exitCode).toBe(0);
			expect(stderr).not.toContain('DEP0205');
			expect(stdout).toBe('loaded');
		});

		test('register API avoids module.register deprecation', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'register.mjs': `
					import { register } from ${JSON.stringify(tsxEsmApiPath)};

					const unregister = register();
					const { message } = await import('./file');
					console.log(message);
					await unregister();
					`,
				'file.ts': 'export const message = "loaded" as string;',
			});

			const { exitCode, stderr, stdout } = await execaNode(fixture.getPath('register.mjs'), [], {
				nodePath: node.path,
				nodeOptions: ['--throw-deprecation'],
				reject: false,
			});
			expect(exitCode).toBe(0);
			expect(stderr).not.toContain('DEP0205');
			expect(stdout).toBe('loaded');
		});
	}

	// https://github.com/privatenumber/tsx/issues/743
	test('uses root exports before nested package manifests', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from 'dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				dependency: {
					'package.json': createPackageJson({
						exports: {
							'./subpath': {
								import: './public.js',
								require: './require.js',
							},
						},
					}),
					'public.js': 'exports.source = "root-exports";',
					'require.js': 'exports.source = "require-exports";',
					subpath: {
						'package.json': createPackageJson({
							exports: './ignored.js',
							main: '../lib/main.js',
						}),
						'ignored.js': 'exports.source = "nested-exports";',
						'index.js': 'exports.source = "index";',
					},
					lib: {
						'main.js': 'exports.source = "nested-main";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('root-exports');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('resolves relative dependency directories with root exports', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': 'import "dependency/entry";',
			node_modules: {
				dependency: {
					'package.json': createPackageJson({
						type: 'module',
						exports: {
							'./entry': './entry.js',
						},
					}),
					'entry.js': 'import { source } from "./subpath"; console.log(source);',
					subpath: {
						'index.ts': 'export const source: string = "relative-index";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('relative-index');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('does not bypass root exports with nested package entries', async () => {
		const entrySource = `
			const outcome = await import('dependency/subpath').then(
				() => 'resolved',
				error => error.code,
			);

			console.log(outcome);
			`;
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.mjs': entrySource,
			'entry.ts': entrySource,
			node_modules: {
				dependency: {
					'package.json': createPackageJson({
						exports: {
							'./subpath': './subpath',
						},
					}),
					subpath: {
						'package.json': createPackageJson({
							main: '../lib/main.js',
						}),
						'index.js': 'exports.source = "index";',
					},
					lib: {
						'main.js': 'exports.source = "nested-main";',
					},
				},
			},
		});

		const nativeProcess = await execaNode(fixture.getPath('entry.mjs'), {
			nodePath: node.path,
			cwd: fixture.path,
			reject: false,
		});
		const tsxProcess = await node.tsx(['entry.ts'], fixture.path);

		expect(nativeProcess.exitCode).toBe(0);
		expect(nativeProcess.stderr).toBe('');
		expect(nativeProcess.stdout).toBe('ERR_UNSUPPORTED_DIR_IMPORT');
		expect(tsxProcess.exitCode).toBe(nativeProcess.exitCode);
		expect(tsxProcess.stderr).toBe(nativeProcess.stderr);
		expect(tsxProcess.stdout).toBe(nativeProcess.stdout);
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('does not bypass package imports with nested package entries', async () => {
		const entrySource = `
			const outcome = await import('#feature/option').then(
				() => 'resolved',
				error => error.code,
			);

			console.log(outcome);
			`;
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				type: 'module',
				imports: {
					'#feature/option': 'dependency/subpath',
				},
			}),
			'entry.mjs': entrySource,
			'entry.ts': entrySource,
			node_modules: {
				dependency: {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({ main: '../lib/main.js' }),
						'index.js': 'exports.source = "index";',
					},
					lib: {
						'main.js': 'exports.source = "nested-main";',
					},
				},
			},
		});

		const nativeProcess = await execaNode(fixture.getPath('entry.mjs'), {
			nodePath: node.path,
			cwd: fixture.path,
			reject: false,
		});
		const tsxProcess = await node.tsx(['entry.ts'], fixture.path);

		expect(nativeProcess.exitCode).toBe(0);
		expect(nativeProcess.stderr).toBe('');
		expect(nativeProcess.stdout).toBe('ERR_UNSUPPORTED_DIR_IMPORT');
		expect(tsxProcess.exitCode).toBe(nativeProcess.exitCode);
		expect(tsxProcess.stderr).toBe(nativeProcess.stderr);
		expect(tsxProcess.stdout).toBe(nativeProcess.stdout);
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('resolves nested package main before index and ignores nested exports', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from 'dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				dependency: {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({
							exports: './ignored.js',
							main: '../lib/main.js',
						}),
						'ignored.js': 'exports.source = "nested-exports";',
						'index.js': 'exports.source = "index";',
					},
					lib: {
						'main.js': 'exports.source = "nested-main";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('nested-main');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('resolves an exact nested package main before extension fallbacks', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from 'dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				dependency: {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({ main: '../lib/entry' }),
					},
					lib: {
						entry: 'exports.source = "exact-main";',
						'entry.js': 'exports.source = "extension-fallback";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('exact-main');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('resolves nested scoped package main before index', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from '@scope/dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				'@scope/dependency': {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({ main: '../lib/main.js' }),
						'index.js': 'exports.source = "index";',
					},
					lib: {
						'main.js': 'exports.source = "nested-main";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('nested-main');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('falls back to a dependency index when nested package main misses', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from 'dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				dependency: {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({
							main: '../lib/missing.js',
						}),
						'index.js': 'exports.source = "index";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stdout).toBe('index');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('resolves a nested package main directory', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { source } from 'dependency/subpath';

				console.log(source);
				`,
			node_modules: {
				dependency: {
					'package.json': '{}',
					subpath: {
						'package.json': createPackageJson({ main: '../lib' }),
					},
					lib: {
						'index.js': 'exports.source = "main-directory-index";',
					},
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('main-directory-index');
	});

	// https://github.com/privatenumber/tsx/issues/743
	test('matches Node errors when dependency package entries miss', async () => {
		const entrySource = `
			import { fileURLToPath } from 'node:url';

			const entryPath = fileURLToPath(import.meta.url);
			const outcome = await import('dependency/subpath').then(
				() => 'resolved',
				error => JSON.stringify({
					code: error.code,
					url: error.url,
					message: error.message.replace(entryPath, '<entry>'),
					stackHeader: error.stack?.split('\\n')[0].replace(entryPath, '<entry>'),
				}),
			);

			console.log(outcome);
			`;
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.mjs': entrySource,
			'entry.ts': entrySource,
			node_modules: {
				dependency: {
					'package.json': '{}',
					'subpath/package.json': createPackageJson({
						main: '../lib/missing.js',
					}),
				},
			},
		});

		const nativeProcess = await execaNode(fixture.getPath('entry.mjs'), {
			nodePath: node.path,
			cwd: fixture.path,
			reject: false,
		});
		const tsxProcess = await node.tsx(['entry.ts'], fixture.path);

		expect(nativeProcess.exitCode).toBe(0);
		expect(nativeProcess.stderr).toBe('');
		const nativeOutcome = JSON.parse(nativeProcess.stdout);
		expect(nativeOutcome).toMatchObject({
			code: 'ERR_UNSUPPORTED_DIR_IMPORT',
			url: pathToFileURL(fixture.getPath('node_modules/dependency/subpath')).toString(),
		});
		expect(nativeOutcome.message).not.toContain('/index');
		expect(nativeOutcome.stackHeader).not.toContain('/index');
		expect(tsxProcess.exitCode).toBe(nativeProcess.exitCode);
		expect(tsxProcess.stderr).toBe(nativeProcess.stderr);
		expect(JSON.parse(tsxProcess.stdout)).toEqual(nativeOutcome);
	});

	// Regression guards for https://github.com/privatenumber/tsx/issues/761 and #737:
	// a dependency that ships ESM via exports.import but omits "type" was
	// classified as CJS and lost its named or default exports. The contract relies on
	// Node's default-on syntax detection (>= 20.19.0 / >= 22.7.0). requireEsm is
	// a conservative existing capability gate that includes each supported release line.
	if (node.supports.requireEsm) {
		test('imports ESM-syntax package with omitted "type" via exports.import', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'entry.ts': `
					import ModuleA, { hello } from 'module-a';

					console.log(new ModuleA().hello(), hello());
					`,
				'node_modules/module-a': {
					'package.json': createPackageJson({
						name: 'module-a',
						exports: {
							'.': { import: './index.js' },
						},
					}),
					'index.js': `
						export default class ModuleA {
							hello() {
								return 'hello world from esm';
							}
						}

						export const hello = () => 'hello world from esm';
						`,
				},
			});

			const { exitCode, stderr, stdout } = await node.tsx(['entry.ts'], fixture.path);

			expect(exitCode).toBe(0);
			expect(stderr).toBe('');
			expect(stdout).toBe('hello world from esm hello world from esm');
		});

		// https://github.com/privatenumber/tsx/issues/867
		test('imports named, namespace, and dynamic exports from typeless ESM-syntax .js', async () => {
			await using fixture = await createFixture({
				'helper.js': `
					export const value = 42;
					export const id = {};
					`,
				'entry.mjs': `
					import * as namespace from './helper.js';
					import { value, id } from './helper.js';

					const dynamic = await import('./helper.js');
					console.log(JSON.stringify({
						value,
						namespaceValue: namespace.value,
						dynamicValue: dynamic.value,
						sameInstance: id === namespace.id && id === dynamic.id,
					}));
					`,
			});

			const expected = JSON.stringify({
				value: 42,
				namespaceValue: 42,
				dynamicValue: 42,
				sameInstance: true,
			});

			const nodeVersion = node.version.split('.').map(Number) as Version;
			const usesSyncHooksByDefault = isFeatureSupported(moduleRegisterHooksCjsReload, nodeVersion);

			const nativeProcess = await execaNode(fixture.getPath('entry.mjs'), [], {
				nodePath: node.path,
				nodeOptions: [],
				cwd: fixture.path,
				reject: false,
			});
			expect(nativeProcess.exitCode).toBe(0);
			expect(nativeProcess.stdout).toBe(expected);

			if (usesSyncHooksByDefault) {
				const tsxProcess = await node.tsx(['entry.mjs'], fixture.path);
				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stderr).toBe('');
				expect(tsxProcess.stdout).toBe(expected);
			}

			const esmHookProcess = await execaNode(fixture.getPath('entry.mjs'), {
				nodePath: node.path,
				nodeOptions: ['--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(esmHookProcess.exitCode).toBe(0);
			expect(esmHookProcess.stderr).toBe('');
			expect(esmHookProcess.stdout).toBe(expected);

			// Also exercise the async load hook on sync-capable Node versions via an .mts preload.
			if (usesSyncHooksByDefault) {
				await fixture.writeFile('preload.mts', 'export {};');
				const esmAsyncHookProcess = await execaNode(fixture.getPath('entry.mjs'), [], {
					nodePath: node.path,
					nodeOptions: ['--no-warnings', '--import', './preload.mts', '--import', tsxEsmPath],
					cwd: fixture.path,
					reject: false,
				});
				expect(esmAsyncHookProcess.exitCode).toBe(0);
				expect(esmAsyncHookProcess.stderr).toBe('');
				expect(esmAsyncHookProcess.stdout).toBe(expected);
			}

			// Typeless ESM-syntax .js can also import TypeScript children.
			await fixture.writeFile('dep.ts', 'enum Extra { Value = 7 }\nexport const extra: number = Extra.Value;');
			await fixture.writeFile('helper-ts.js', 'import { extra } from "./dep.ts";\nexport const total = 42 + extra;');
			await fixture.writeFile('entry-ts.mjs', 'import { total } from "./helper-ts.js";\nconsole.log(total);');

			if (usesSyncHooksByDefault) {
				const tsxWithTsChild = await node.tsx(['entry-ts.mjs'], fixture.path);
				expect(tsxWithTsChild.exitCode).toBe(0);
				expect(tsxWithTsChild.stderr).toBe('');
				expect(tsxWithTsChild.stdout).toBe('49');
			}

			const esmWithTsChild = await execaNode(fixture.getPath('entry-ts.mjs'), [], {
				nodePath: node.path,
				nodeOptions: [
					...(usesSyncHooksByDefault ? ['--no-warnings', '--import', './preload.mts'] : []),
					'--import',
					tsxEsmPath,
				],
				cwd: fixture.path,
				reject: false,
			});
			expect(esmWithTsChild.exitCode).toBe(0);
			expect(esmWithTsChild.stderr).toBe('');
			expect(esmWithTsChild.stdout).toBe('49');
		});

		test('preserves strict mode, local bindings, CJS parent identity, hook composition, and require(esm) interop on async load', async () => {
			await using fixture = await createFixture({
				'preload.mts': 'export {};',
				'strict-cts-entry.mjs': 'import "./strict.cts";',
				'strict.cts': '"use strict"; const frozen = Object.freeze({ value: 0 }); frozen.value = 1;',
				'strict-js-entry.mjs': 'import "./strict.js";',
				'strict.js': '"use strict"; export const x = 1; const frozen = Object.freeze({ value: 0 }); frozen.value = 1;',
				'bindings-entry.mjs': 'import "./bindings.cts"; import "./bindings.js";',
				'bindings.cts': 'const Symbol = "cts"; const globalThis = "ok"; console.log(Symbol, globalThis);',
				'bindings.js': 'export const marker = 1; const Symbol = "js"; const globalThis = "ok"; console.log(Symbol, globalThis);',
				'parent-entry.mjs': 'import "./parent-helper.js";',
				'parent-helper.js': 'export const marker = true; const child = require("./child.cjs"); console.log(JSON.stringify({ sameParent: child.parent === module, inChildren: module.children.includes(child.module), inCache: require.cache[__filename] === module }));',
				'child.cjs': 'module.exports = { module, parent: module.parent };',
				'first.mjs': 'import { register } from "node:module"; register("./hooks.mjs", import.meta.url);',
				'hooks.mjs': `
					export const load = async (url, context, nextLoad) => {
						const result = await nextLoad(url, context);
						if (new URL(url).pathname.endsWith('/hooked.js')) {
							return { ...result, source: 'exports.value = 99;' };
						}
						if (new URL(url).pathname.endsWith('/hooked-esm.js')) {
							return { ...result, source: 'export const value = 88;' };
						}
						if (new URL(url).pathname.endsWith('/hooked-empty.js')) {
							return { ...result, source: '' };
						}
						if (new URL(url).pathname.endsWith('/hooked-child.cjs')) {
							return { ...result, source: 'module.exports = 99;' };
						}
						return result;
					};
					`,
				'hooked.js': 'export const value = 1;',
				'hooked-entry.mjs': 'import { value } from "./hooked.js"; console.log(value);',
				'hooked-esm.js': 'export const value = 1;',
				'hooked-esm-entry.mjs': 'import { value } from "./hooked-esm.js"; console.log(value);',
				'hooked-empty.js': 'export const marker = 1; console.log("disk");',
				'hooked-empty-entry.mjs': 'import "./hooked-empty.js"; console.log("done");',
				'cts-hook-entry.mjs': 'import "./cts-hook.cts";',
				'cts-hook.cts': 'console.log(require("./hooked-child.cjs"));',
				'hooked-child.cjs': 'module.exports = 1;',
				'query-dirname-entry.mjs': 'import "./query-dirname.js?x=1";',
				'query-dirname.js': 'export const marker = true; console.log(__dirname === require("node:path").dirname(__filename));',
				'query-resolve-entry.mjs': 'await import("./query-resolve.js?probe=alpha");',
				'query-resolve.js': 'export const marker = true; console.log(import.meta.resolve("node:fs"));',
				'query-mjs-child-entry.mjs': 'import "./query-mjs-child.js?x=1";',
				'query-mjs-child.js': 'import { answer } from "./child.mjs"; export const marker = true; console.log(answer);',
				'child.mjs': 'export const answer = 42;',
				'query-cts-entry.mjs': 'import "./query-cts.cts?x=1";',
				'query-cts.cts': 'console.log(require("./query-cts-child.cjs"));',
				'query-cts-child.cjs': 'module.exports = 1;',
				'query-ts-child-entry.mjs': 'import "./query-ts-child.js?x=1";',
				'query-ts-child.js': 'import { Answer } from "./esm-child/index.ts"; console.log(Answer.Value);',
				'esm-child/package.json': createPackageJson({ type: 'module' }),
				'esm-child/index.ts': 'export enum Answer { Value = 42 }',
				'module-exports-helper.js': 'globalThis.runs = (globalThis.runs ?? 0) + 1; const value = 42; export { value as "module.exports" }; export const note = "a";',
				'module-exports-entry.mjs': 'import { note } from "./module-exports-helper.js"; import { createRequire } from "node:module"; console.log(globalThis.runs, note, createRequire(import.meta.url)("./module-exports-helper.js"));',
				'module-exports-side-effect.mjs': 'import "./module-exports-helper.js"; import { createRequire } from "node:module"; console.log(globalThis.runs, createRequire(import.meta.url)("./module-exports-helper.js"));',
				'single-init-helper.js': 'globalThis.runs = (globalThis.runs ?? 0) + 1; export const id = {};',
				'single-init-import-first.mjs': 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const a = await import("./single-init-helper.js"); const b = require("./single-init-helper.js"); console.log(globalThis.runs, a.id === b.id);',
				'single-init-require-first.mjs': 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const b = require("./single-init-helper.js"); const a = await import("./single-init-helper.js"); console.log(globalThis.runs, a.id === b.id);',
				'prop-module-helper.js': 'export const settings = { module: "esnext" };',
				'prop-module-middle.js': 'import { settings } from "./prop-module-helper.js"; console.log(settings.module);',
				'prop-module-entry.mjs': 'import "./prop-module-middle.js";',
				'prop-module-direct.mjs': 'import { settings } from "./prop-module-helper.js"; console.log(settings.module);',
				'spread-require-entry.mjs': 'import "./spread-require-helper.js";',
				'spread-require-helper.js': 'export const config = { ...require("./spread-config.cjs") }; console.log(config.value);',
				'spread-config.cjs': 'module.exports = { value: 42 };',
				'star-leaf.js': 'export const value = 42;',
				'star-leaf-index.js': 'export * from "./star-leaf.js";',
				'star-leaf-direct.mjs': 'import { value } from "./star-leaf.js"; console.log(value);',
				'star-leaf-via-index.mjs': 'import { value } from "./star-leaf-index.js"; console.log(value);',
				'star-cjs.cjs': 'exports.fromStar = 77;',
				'star-reexport.js': 'export * from "./star-cjs.cjs"; export * as starNs from "./star-cjs.cjs";',
				'star-entry.mjs': 'import { fromStar, starNs } from "./star-reexport.js"; console.log(fromStar, starNs.fromStar);',
				'explicit-cjs/package.json': createPackageJson({ type: 'commonjs' }),
				'explicit-cjs/helper.js': 'export const value = 42;',
				'explicit-cjs/entry.mjs': 'import { value } from "./helper.js"; console.log(value);',
			});

			const nodeVersion = node.version.split('.').map(Number) as Version;
			const usesSyncHooksByDefault = isFeatureSupported(moduleRegisterHooksCjsReload, nodeVersion);
			const asyncPreloadFlags = usesSyncHooksByDefault ? ['--no-warnings', '--import', './preload.mts'] : [];
			const tsxLoaderUrl = pathToFileURL(path.resolve('dist/loader.mjs')).toString();

			const strictCtsResult = await node.tsx(['strict-cts-entry.mjs'], fixture.path);
			expect(strictCtsResult.exitCode).toBe(1);
			expect(strictCtsResult.stderr).toContain('TypeError');

			const strictJsResult = await node.tsx(['strict-js-entry.mjs'], fixture.path);
			expect(strictJsResult.exitCode).toBe(1);
			expect(strictJsResult.stderr).toContain('TypeError');

			const strictJsEsmResult = await execaNode(fixture.getPath('strict-js-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(strictJsEsmResult.exitCode).toBe(1);
			expect(strictJsEsmResult.stderr).toContain('TypeError');

			const bindingsResult = await node.tsx(['bindings-entry.mjs'], fixture.path);
			expect(bindingsResult.exitCode).toBe(0);
			expect(bindingsResult.stdout).toBe('cts ok\njs ok');

			const bindingsEsmResult = await execaNode(fixture.getPath('bindings-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(bindingsEsmResult.exitCode).toBe(0);
			expect(bindingsEsmResult.stdout).toBe('cts ok\njs ok');

			const parentResult = await node.tsx(['parent-entry.mjs'], fixture.path);
			expect(parentResult.exitCode).toBe(0);
			expect(parentResult.stdout).toBe(JSON.stringify({
				sameParent: true,
				inChildren: true,
				inCache: true,
			}));

			const hookedSourceResult = await execaNode(fixture.getPath('hooked-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', './first.mjs', '--import', tsxLoaderUrl],
				cwd: fixture.path,
				reject: false,
			});
			expect(hookedSourceResult.exitCode).toBe(0);
			expect(hookedSourceResult.stdout).toBe('99');

			const hookedEsmSourceResult = await execaNode(fixture.getPath('hooked-esm-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', './first.mjs', '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(hookedEsmSourceResult.exitCode).toBe(0);
			expect(hookedEsmSourceResult.stdout).toBe('88');

			const hookedEmptyResult = await execaNode(fixture.getPath('hooked-empty-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', './first.mjs', '--import', tsxLoaderUrl],
				cwd: fixture.path,
				reject: false,
			});
			expect(hookedEmptyResult.exitCode).toBe(0);
			expect(hookedEmptyResult.stdout).toBe('done');

			const hookedEmptyEsmResult = await execaNode(fixture.getPath('hooked-empty-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', './first.mjs', '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(hookedEmptyEsmResult.exitCode).toBe(0);
			expect(hookedEmptyEsmResult.stdout).toBe('done');

			const ctsHookResult = await execaNode(fixture.getPath('cts-hook-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', './first.mjs', '--import', tsxLoaderUrl],
				cwd: fixture.path,
				reject: false,
			});
			expect(ctsHookResult.exitCode).toBe(0);
			expect(ctsHookResult.stdout).toBe('99');

			const queryDirnameResult = await node.tsx(['query-dirname-entry.mjs'], fixture.path);
			expect(queryDirnameResult.exitCode).toBe(0);
			expect(queryDirnameResult.stdout).toBe('true');

			const moduleExportsEsmResult = await execaNode(fixture.getPath('module-exports-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(moduleExportsEsmResult.exitCode).toBe(0);
			expect(moduleExportsEsmResult.stdout).toBe('1 a 42');

			const moduleExportsFullResult = await node.tsx(['module-exports-side-effect.mjs'], fixture.path);
			expect(moduleExportsFullResult.exitCode).toBe(0);
			expect(moduleExportsFullResult.stdout).toBe('1 42');

			for (const entry of ['single-init-import-first.mjs', 'single-init-require-first.mjs']) {
				const fullLoaderResult = await node.tsx([entry], fixture.path);
				expect(fullLoaderResult.exitCode).toBe(0);
				expect(fullLoaderResult.stdout).toBe('1 true');

				const esmLoaderResult = await execaNode(fixture.getPath(entry), {
					nodePath: node.path,
					nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
					cwd: fixture.path,
					reject: false,
				});
				expect(esmLoaderResult.exitCode).toBe(0);
				expect(esmLoaderResult.stdout).toBe('1 true');
			}

			const propModuleMiddleResult = await node.tsx(['prop-module-entry.mjs'], fixture.path);
			expect(propModuleMiddleResult.exitCode).toBe(0);
			expect(propModuleMiddleResult.stdout).toBe('esnext');

			const propModuleDirectEsmResult = await execaNode(fixture.getPath('prop-module-direct.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(propModuleDirectEsmResult.exitCode).toBe(0);
			expect(propModuleDirectEsmResult.stdout).toBe('esnext');

			const spreadRequireResult = await node.tsx(['spread-require-entry.mjs'], fixture.path);
			expect(spreadRequireResult.exitCode).toBe(0);
			expect(spreadRequireResult.stdout).toBe('42');

			const starLeafPreloadResult = await execaNode(fixture.getPath('star-leaf-direct.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath, '--import', './star-leaf-index.js'],
				cwd: fixture.path,
				reject: false,
			});
			expect(starLeafPreloadResult.exitCode).toBe(0);
			expect(starLeafPreloadResult.stdout).toBe('42');

			const starLeafViaIndexResult = await execaNode(fixture.getPath('star-leaf-via-index.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(starLeafViaIndexResult.exitCode).toBe(0);
			expect(starLeafViaIndexResult.stdout).toBe('42');

			const starReexportEsmResult = await execaNode(fixture.getPath('star-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(starReexportEsmResult.exitCode).toBe(0);
			expect(starReexportEsmResult.stdout).toBe('77 77');

			if (nodeVersion[0] >= 22) {
				const queryTsChildResult = await execaNode(fixture.getPath('query-ts-child-entry.mjs'), {
					nodePath: node.path,
					nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
					cwd: fixture.path,
					reject: false,
				});
				expect(queryTsChildResult.exitCode).toBe(0);
				expect(queryTsChildResult.stdout).toBe('42');
			}

			const explicitCjsResult = await execaNode(fixture.getPath('explicit-cjs/entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(explicitCjsResult.exitCode).toBe(1);
			expect(explicitCjsResult.stderr).toContain('SyntaxError');

			const queryResolveResult = await execaNode(fixture.getPath('query-resolve-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(queryResolveResult.exitCode).toBe(0);
			expect(queryResolveResult.stdout).toBe('node:fs');

			const queryMjsChildResult = await execaNode(fixture.getPath('query-mjs-child-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(queryMjsChildResult.exitCode).toBe(0);
			expect(queryMjsChildResult.stdout).toBe('42');

			const queryCtsResult = await execaNode(fixture.getPath('query-cts-entry.mjs'), {
				nodePath: node.path,
				nodeOptions: [...asyncPreloadFlags, '--import', tsxEsmPath],
				cwd: fixture.path,
				reject: false,
			});
			expect(queryCtsResult.exitCode).toBe(0);
			expect(queryCtsResult.stdout).toBe('1');
		});
	}

	// #338: Yarn PnP exposed this CommonJS loader source boundary.
	// https://github.com/privatenumber/tsx/issues/338
	test('composes with a PnP-shaped CommonJS loader', async () => {
		await using fixture = await createFixture({
			'entry.mts': `
				enum Message {
					Loaded = 'pnp-loaded',
				}

				import dependency from 'pnp-dependency';

				console.log(dependency.message === Message.Loaded);
				`,
			'pnp-dependency.cjs': 'module.exports = { message: "pnp-loaded" };',
			'pnp-loader.mjs': `
				const dependencyUrl = new URL('./pnp-dependency.cjs', import.meta.url).href;

				export const resolve = async (specifier, context, nextResolve) => {
					if (specifier === 'pnp-dependency') {
						return {
							shortCircuit: true,
							url: dependencyUrl,
						};
					}

					return nextResolve(specifier, context);
				};

				export const load = async (url, context, nextLoad) => {
					if (url === dependencyUrl) {
						return {
							format: 'commonjs',
							shortCircuit: true,
							source: undefined,
						};
					}

					return nextLoad(url, context);
				};
				`,
		});

		const process = await node.tsx(['entry.mts'], {
			cwd: fixture.path,
			env: {
				NODE_OPTIONS: `--no-warnings --experimental-loader ${pathToFileURL(fixture.getPath('pnp-loader.mjs')).toString()}`,
			},
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('true');
	});

	if (node.supports.moduleRegister) {
		// Node 20.6-20.10 throws before falling back to read the child source.
		// https://github.com/nodejs/node/pull/50825
		test('Node loaders fall back to a nullish CommonJS source', async () => {
			await using fixture = await createFixture({
				'entry.cjs': 'require("./dependency.cjs").load();',
				'dependency.cjs': 'exports.load = () => console.log("dependency-loaded");',
				'loader.mjs': `
					import { readFileSync } from 'node:fs';

					export const load = async (url, context, nextLoad) => {
						if (url.endsWith('/dependency.cjs')) {
							return nextLoad(url, context);
						}

						return {
							format: context.format,
							shortCircuit: true,
							source: readFileSync(new URL(url)),
						};
					};
					`,
				'register.mjs': `
					import { register } from 'node:module';

					register('./loader.mjs', import.meta.url);
					`,
			});

			const process = await execaNode(fixture.getPath('entry.cjs'), [], {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: [
					'--no-warnings',
					'--import',
					pathToFileURL(fixture.getPath('register.mjs')).toString(),
				],
				reject: false,
			});

			expect(process.exitCode).toBe(0);
			expect(process.stderr).toBe('');
			expect(process.stdout).toBe('dependency-loaded');
		});
	}

	test('preserves ESM dependency paths with allowJs', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'tsconfig.json': createTsconfig({
				compilerOptions: { allowJs: true },
			}),
			'entry.ts': 'import { value } from "dependency"; console.log(value);',
			node_modules: {
				dependency: {
					'package.json': createPackageJson({
						name: 'dependency',
						type: 'module',
						exports: './index.js',
					}),
					'index.js': 'export { value } from "./value.js";',
					'value.js': 'export const value = "from-js";',
					'value.ts': 'export const value = "from-ts";',
				},
			},
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('from-js');
	});

	test('classifies JavaScript parents from their URL pathname', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': 'import "./parent.js?source=file.ts";',
			'parent.js': 'import { value } from "./value.js"; console.log(value);',
			'value.js': 'export const value = "from-js";',
			'value.ts': 'export const value = "from-ts";',
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('from-js');
	});

	test('resolves tsconfig paths from a local parent URL containing node_modules', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'tsconfig.json': createTsconfig({
				compilerOptions: {
					allowJs: true,
					baseUrl: '.',
					paths: {
						alias: ['./value.ts'],
					},
				},
			}),
			'entry.ts': 'await import("./parent.js?source=/node_modules/");',
			'parent.js': 'import { value } from "alias"; console.log(value);',
			'value.ts': 'export const value = "from-path-alias";',
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('from-path-alias');
	});

	test('preserves URL metadata through TypeScript extension fallback', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				type: 'module',
				imports: {
					'#mapped': './mapped.ts',
				},
			}),
			'entry.ts': `
				import { value } from '#mapped';
				import { url as fragment } from './fragment.js#fragment';
				import { url as query } from './query.js?first?second#fragment';

				console.log(JSON.stringify({ value, fragment, query }));
				`,
			'mapped.ts': 'export const value = "package-import";',
			'fragment.ts': 'export const url = import.meta.url;',
			'query.ts': 'export const url = import.meta.url;',
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(JSON.parse(process.stdout)).toEqual({
			value: 'package-import',
			fragment: `${pathToFileURL(fixture.getPath('fragment.ts'))}#fragment`,
			query: `${pathToFileURL(fixture.getPath('query.ts'))}?first?second#fragment`,
		});
	});

	test('canonicalizes fragments after TypeScript extension fallback', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				await import('./value.js#hello world');
				await import('./value.js#hello%20world');

				console.log(globalThis.fragmentLoadCount);
				`,
			'value.ts': `
				globalThis.fragmentLoadCount = (globalThis.fragmentLoadCount ?? 0) + 1;
				`,
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('1');
	});

	test('does not read namespace markers from fragments', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.ts': `
				import { value } from './value.ts#?tsx-namespace=foreign';

				console.log(value);
				`,
			'value.ts': `
				enum Value {
					Loaded = 'loaded',
				}

				export const value = Value.Loaded;
				`,
		});

		const process = await node.tsx(['entry.ts'], fixture.path);

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('loaded');
	});

	test('ESM imports preserve CommonJS-classified TypeScript contracts', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'commonjs' }),
			'runner.mts': `
				console.log(JSON.stringify({
					static: (await import('./named/static.mts')).default,
					staticCts: ${node.supports.cjsInterop ? "(await import('./cts/static-cts.mts')).default" : 'null'},
					staticNamespace: (await import('./namespace/static-namespace.mts')).default,
					staticNamespaceRequire: (await import('./namespace-require/static-namespace-require.mts')).default,
					dynamicBeforeStatic: (await import('./order/dynamic-before-static.mts')).default,
					staticRequire: (await import('./require/static-require.mts')).default,
					dynamic: (await import('./dynamic/dynamic.mts')).default,
					dynamicRequire: (await import('./dynamic-require/dynamic-require.mts')).default,
					defaultImportKeepsCjsGlobals: (await import('./default-cjs-global/import.mts')).default,
					commentedNamedBindings: (await import('./commented/import.mjs')).default,
					queryIdentity: (await import('./query/import.mts')).default,
				}));
				`,
			'named/config.ts': `
				import { suffix } from './suffix.ts';

				export const metaUrl = import.meta.url;
				export function defineConfig(value: string) {
					return \`\${value}:\${suffix}\`;
				}
				export default { defineConfig };
				`,
			'named/suffix.ts': 'export const suffix = "suffix";',
			'named/static.mts': `
				import { defineConfig, metaUrl } from './config';

				export default {
					metaUrl,
					namedResult: defineConfig('static'),
					namedType: typeof defineConfig,
				};
				`,
			'cts/config.cts': `
				export const value = "cts-named";
				export default { value };
				`,
			'cts/static-cts.mts': `
				import { value } from './config.cts';

				export default value;
				`,
			'namespace/config.ts': `
				import { suffix } from './suffix.ts';

				export const metaUrl = import.meta.url;
				export function defineConfig(value: string) {
					return \`\${value}:\${suffix}\`;
				}
				export default { defineConfig };
				`,
			'namespace/suffix.ts': 'export const suffix = "suffix";',
			'namespace/static-namespace.mts': `
				import * as config from './config.ts';

				export default {
					defaultResult: config.default.defineConfig('static-namespace-default'),
					hasNamed: Object.hasOwn(config, 'defineConfig'),
					metaUrl: config.metaUrl,
					namedResult: config.defineConfig?.('static-namespace-named') ?? null,
					namedType: typeof config.defineConfig,
				};
				`,
			'namespace-require/path.ts': `
				export const sep = require("node:path").sep;
				export default { sep };
				`,
			'namespace-require/static-namespace-require.mts': `
				import * as path from './path.ts';

				export default path.default.sep;
				`,
			'order/config.ts': `
				import { suffix } from './suffix.ts';

				export const metaUrl = import.meta.url;
				export function defineConfig(value: string) {
					return \`\${value}:\${suffix}\`;
				}
				export default { defineConfig };
				`,
			'order/suffix.ts': 'export const suffix = "suffix";',
			'order/static-after-dynamic.mts': `
				import { defineConfig } from './config.ts';

				export default defineConfig('static-after-dynamic');
				`,
			'order/dynamic-before-static.mts': `
				const namespace = await import('./config.ts');
				const staticAfterDynamic = await import('./static-after-dynamic.mts');

				export default [
					namespace.defineConfig?.('dynamic-before-static') ?? null,
					staticAfterDynamic.default,
				];
				`,
			'require/config-require.ts': `
				export const sep = require("node:path").sep;
				export default { sep };
				`,
			'require/static-require.mts': `
				import configDefault from './config-require.ts';
				import * as configNamespace from './config-require.ts';

				export default [
					configDefault.sep,
					configNamespace.default.sep,
				];
				`,
			'dynamic/config.ts': `
				import { suffix } from './suffix.ts';

				export const metaUrl = import.meta.url;
				export function defineConfig(value: string) {
					return \`\${value}:\${suffix}\`;
				}
				export default { defineConfig };
				`,
			'dynamic/suffix.ts': 'export const suffix = "suffix";',
			'dynamic/dynamic.mts': `
				const namespace = await import('./config.ts');

				export default {
					defaultResult: namespace.default.defineConfig('dynamic-default'),
					hasNamed: Object.hasOwn(namespace, 'defineConfig'),
					metaUrl: namespace.metaUrl,
					namedResult: namespace.defineConfig?.('dynamic-named') ?? null,
					namedType: typeof namespace.defineConfig,
				};
				`,
			'dynamic-require/config-require.ts': `
				export const sep = require("node:path").sep;
				export default { sep };
				`,
			'dynamic-require/dynamic-require.mts': `
				const namespace = await import('./config-require.ts');

				export default namespace.default.sep;
				`,
			'default-cjs-global/config.ts': `
				if (!require.cache) {
					throw new Error("require.cache should be defined");
				}

				module.exports = {
					cacheDefined: true,
				};
				`,
			'default-cjs-global/import.mts': `
				import config from './config.ts?x=1';

				export default config;
				`,
			'commented/config.ts': `
				export const sep = require("node:path").sep;
				export default { sep };
				`,
			'commented/import.mjs': `
				import /* { sep } */ config from './config.ts';

				export default config.sep;
				`,
			'query/config.ts': `
				globalThis.__tsxQueryLoadCount = (globalThis.__tsxQueryLoadCount ?? 0) + 1;

				export const count = globalThis.__tsxQueryLoadCount;
				export const url = import.meta.url;
				export default { count, url };
				`,
			'query/import.mts': `
				import { count as firstCount, url as firstUrl } from './config.ts?x=1';
				import { count as secondCount, url as secondUrl } from './config.ts?x=2';
				import { count as firstAgainCount, url as firstAgainUrl } from './config.ts?x=1';

				export default {
					first: {
						count: firstCount,
						url: firstUrl,
					},
					second: {
						count: secondCount,
						url: secondUrl,
					},
					firstAgain: {
						count: firstAgainCount,
						url: firstAgainUrl,
					},
				};
				`,
		});

		const process = await node.tsx(['runner.mts'], fixture.path);
		expect(process.failed).toBe(false);
		expect(process.stderr).toBe('');
		expect(JSON.parse(process.stdout)).toEqual({
			static: {
				metaUrl: pathToFileURL(fixture.getPath('named/config.ts')).toString(),
				namedResult: 'static:suffix',
				namedType: 'function',
			},
			staticCts: node.supports.cjsInterop ? 'cts-named' : null,
			staticNamespace: (
				node.supports.esmLoadReadFile
					? {
						defaultResult: 'static-namespace-default:suffix',
						hasNamed: true,
						metaUrl: pathToFileURL(fixture.getPath('namespace/config.ts')).toString(),
						namedResult: 'static-namespace-named:suffix',
						namedType: 'function',
					}
					: {
						defaultResult: 'static-namespace-default:suffix',
						hasNamed: false,
						namedResult: null,
						namedType: 'undefined',
					}
			),
			staticNamespaceRequire: path.sep,
			dynamicBeforeStatic: [
				'dynamic-before-static:suffix',
				'static-after-dynamic:suffix',
			],
			staticRequire: [
				path.sep,
				path.sep,
			],
			dynamic: {
				defaultResult: 'dynamic-default:suffix',
				hasNamed: true,
				metaUrl: pathToFileURL(fixture.getPath('dynamic/config.ts')).toString(),
				namedResult: 'dynamic-named:suffix',
				namedType: 'function',
			},
			dynamicRequire: path.sep,
			defaultImportKeepsCjsGlobals: {
				cacheDefined: true,
			},
			commentedNamedBindings: path.sep,
			queryIdentity: {
				first: {
					count: 1,
					url: `${pathToFileURL(fixture.getPath('query/config.ts'))}?x=1`,
				},
				second: {
					count: 2,
					url: `${pathToFileURL(fixture.getPath('query/config.ts'))}?x=2`,
				},
				firstAgain: {
					count: 1,
					url: `${pathToFileURL(fixture.getPath('query/config.ts'))}?x=1`,
				},
			},
		});
	});

	test('TypeScript import paths preserve literal question marks', async () => {
		if (process.platform === 'win32') {
			skip('Windows paths cannot contain literal question marks');
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mts': 'import "./file%3Fname.ts";',
			'file?name.ts': 'console.log("literal-question");',
		});

		const tsxProcess = await node.tsx(['import.mts'], fixture.path);

		expect(tsxProcess.failed).toBe(false);
		expect(tsxProcess.stderr).toBe('');
		expect(tsxProcess.stdout).toBe('literal-question');
	});

	test('file URL imports preserve literal question marks', async () => {
		if (process.platform === 'win32') {
			skip('Windows paths cannot contain literal question marks');
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mts': `
				import { pathToFileURL } from 'node:url';

				await import(pathToFileURL('./file?name.ts').toString());
				`,
			'file?name.ts': 'console.log("literal-question");',
		});

		const tsxProcess = await node.tsx(['import.mts'], fixture.path);

		expect(tsxProcess.failed).toBe(false);
		expect(tsxProcess.stderr).toBe('');
		expect(tsxProcess.stdout).toBe('literal-question');
	});

	// https://github.com/privatenumber/tsx/issues/750
	test('tsImport imports data URLs', async () => {
		if (!node.supports.moduleRegister) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mjs': `
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				await tsImport('./data-import.ts', import.meta.url);
				`,
			'data-import.ts': `
				const childUrl = new URL('./data-child.ts', import.meta.url);
				const source = 'import ' + JSON.stringify(childUrl) + '; console.log("data URL");';
				await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

				console.log('after import');
				`,
			'data-child.ts': 'enum Data { Url = "child" } console.log(Data.Url);',
		});

		const process = await execaNode(fixture.getPath('import.mjs'), [], {
			nodePath: node.path,
			reject: false,
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('child\ndata URL\nafter import');
	});

	test('tsImport treats uppercase data URL queries as source', async () => {
		if (!node.supports.moduleRegister) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mjs': `
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				await tsImport('./data-import.ts', import.meta.url);
				`,
			'data-import.ts': `
				const childUrl = new URL('./data-child.ts', import.meta.url);
				const source = 'import ' + JSON.stringify(childUrl) + '; //?tsx-namespace=payload';
				await import('DATA:text/javascript,' + source);

				console.log('after import');
				`,
			'data-child.ts': 'enum Data { Url = "child" } console.log(Data.Url);',
		});

		const process = await execaNode(fixture.getPath('import.mjs'), [], {
			nodePath: node.path,
			reject: false,
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('child\nafter import');
	});

	test('tsImport isolates data URLs with user namespace fragments', async () => {
		if (!node.supports.moduleRegister) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mjs': `
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				await tsImport('./data-import.ts', import.meta.url);
				await tsImport('./data-import.ts', import.meta.url);
				`,
			'data-import.ts': 'await import(\'data:text/javascript,globalThis.dataUrlLoads = (globalThis.dataUrlLoads || 0) + 1; console.log(globalThis.dataUrlLoads)#tsx-namespace=foreign\');',
		});

		const process = await execaNode(fixture.getPath('import.mjs'), [], {
			nodePath: node.path,
			reject: false,
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('1\n2');
	});

	test('tsImport preserves data URL fragments in onImport', async () => {
		if (!node.supports.moduleRegister) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'import.mjs': `
				import { setTimeout } from 'node:timers/promises';
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				const importedUrls = [];
				await tsImport('./data-import.ts', {
					parentURL: import.meta.url,
					onImport(url) {
						importedUrls.push(url);
					},
				});
				await setTimeout(100);

				const dataUrlHashes = importedUrls
					.filter(url => url.startsWith('data:'))
					.map(url => new URL(url).hash);
				console.log(JSON.stringify(dataUrlHashes));
				`,
			'data-import.ts': `
				await import('data:text/javascript,console.log("no fragment")');
				await import('data:text/javascript,console.log("user fragment")#user&&fragment&tsx-namespace=foreign');
				`,
		});

		const process = await execaNode(fixture.getPath('import.mjs'), [], {
			nodePath: node.path,
			reject: false,
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		expect(process.stdout).toBe('no fragment\nuser fragment\n["","#user&&fragment&tsx-namespace=foreign"]');
	}, {
		retry: 3,
	});

	test('tsImport keeps CommonJS-classified TypeScript loads isolated when calls share a timestamp', async () => {
		if (!node.supports.esmLoadReadFile) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'commonjs' }),
			'import.mjs': `
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				Date.now = () => 0;

				const first = await tsImport('./file.ts', import.meta.url);
				const second = await tsImport('./file.ts', import.meta.url);
				const plainLoaded = await import('./file.ts').then(
					() => true,
					() => false,
				);

				console.log(JSON.stringify({
					first: {
						count: first.count,
						url: first.url,
					},
					second: {
						count: second.count,
						url: second.url,
					},
					plainLoaded,
				}));
				`,
			'file.ts': `
				globalThis.__tsxLoadCount = (globalThis.__tsxLoadCount ?? 0) + 1;

				export const count = globalThis.__tsxLoadCount;
				export const url = import.meta.url;
				export default { count, url };
				`,
		});

		const process = await execaNode(fixture.getPath('import.mjs'), [], {
			nodePath: node.path,
			nodeOptions: ['--no-warnings'],
			reject: false,
		});

		expect(process.exitCode).toBe(0);
		expect(process.stderr).toBe('');
		const result = JSON.parse(process.stdout);
		const firstUrl = new URL(result.first.url);
		const secondUrl = new URL(result.second.url);
		const fileUrl = pathToFileURL(fixture.getPath('file.ts'));
		expect(firstUrl.protocol).toBe(fileUrl.protocol);
		expect(firstUrl.pathname).toBe(fileUrl.pathname);
		expect(secondUrl.protocol).toBe(fileUrl.protocol);
		expect(secondUrl.pathname).toBe(fileUrl.pathname);
		const namespaces = [firstUrl, secondUrl].map((url) => {
			// This fixture supplies no query: each load should add one namespace.
			const values = [
				...url.searchParams.getAll('tsx-namespace'),
				...url.searchParams.getAll('namespace'),
			];
			expect(values).toHaveLength(1);
			expect(values[0]).toBeTruthy();
			return values[0];
		});
		expect(namespaces[0]).not.toBe(namespaces[1]);
		expect(result).toEqual({
			first: {
				count: 1,
				url: firstUrl.href,
			},
			second: {
				count: 2,
				url: secondUrl.href,
			},
			plainLoaded: false,
		});
	});

	if (node.supports.moduleRegisterHooksCjsReload) {
		// https://github.com/privatenumber/tsx/issues/821
		test('tsImport loads CommonJS TypeScript after the global ESM preload', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'config.cts': 'export default { loaded: true };',
				'runner.mjs': `
					import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

					await tsImport('./config.cts', import.meta.url);
					console.log('loaded');
					`,
			});

			const process = await execaNode(fixture.getPath('runner.mjs'), [], {
				nodePath: node.path,
				nodeOptions: ['--import', tsxEsmPath],
				reject: false,
			});

			expect(process.exitCode).toBe(0);
			expect(process.stderr).toBe('');
			expect(process.stdout).toBe('loaded');
		});
	}

	// Each tsImport() registers a fresh copy of the hooks. Hook state must
	// be per-registration: the async module.register() path loads a
	// cache-busted `esm/index.mjs?<unique-id>` per call, and if the state
	// lands in a bundler chunk shared across those copies, every chained
	// registration claims the latest namespace. Each chain entry then
	// re-applies TS extension guessing to the failed candidates of the
	// hook below it, multiplying resolution work per call until imports
	// stop settling (issue #806).
	test('repeated tsImport() of a failing import rejects every call (issue #806)', async () => {
		if (!node.supports.moduleRegister) {
			return;
		}

		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'fail.ts': "import './missing.js';",
			'main.mjs': `
				import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

				Date.now = () => 0;

				for (let i = 1; i <= 7; i += 1) {
					const outcome = await tsImport('./fail.ts', import.meta.url).then(
						() => 'unexpectedly resolved',
						error => error.code,
					);
					console.log(i, outcome);
				}
				`,
		});

		const { stdout, stderr, exitCode } = await execaNode(
			fixture.getPath('main.mjs'),
			[],
			{
				nodePath: node.path,
				nodeOptions: ['--no-warnings'],
				reject: false,
				timeout: 30_000,
			},
		);

		expect(stderr).toBe('');
		expect(stdout).toBe(
			Array.from({ length: 7 }, (_, index) => `${index + 1} ERR_MODULE_NOT_FOUND`).join('\n'),
		);
		expect(exitCode).toBe(0);
	});

	test('CJS namespace import shape depends on Node version', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'index.ts': `
				import * as pkgCommonjs from 'pkg-commonjs';
				console.log(JSON.stringify(pkgCommonjs));
				`,
			node_modules: {
				'pkg-commonjs': {
					'package.json': createPackageJson({
						type: 'commonjs',
						main: './index.js',
					}),
					'index.js': `
						export const named = 2;
						export default 1;
						`,
				},
			},
		});

		const tsxProcess = await node.tsx(['index.ts'], fixture.path);

		expect(tsxProcess.failed).toBe(false);
		const namespace = JSON.parse(tsxProcess.stdout);
		const supportsTransformedCjsNamespace = (
			node.supports.cjsInterop
			&& node.supports.moduleRegisterHooksCjsReload
		);

		if (supportsTransformedCjsNamespace && node.supports.cjsNamespaceModuleExports) {
			expect(namespace).toEqual({
				default: {
					default: 1,
					named: 2,
				},
				'module.exports': {
					default: 1,
					named: 2,
				},
				named: 2,
			});
		} else if (node.supports.cjsNamespaceModuleExports) {
			expect(namespace).toEqual({
				default: {
					default: 1,
					named: 2,
				},
				'module.exports': {
					default: 1,
					named: 2,
				},
			});
		} else if (supportsTransformedCjsNamespace) {
			expect(namespace).toEqual({
				default: {
					default: 1,
					named: 2,
				},
				named: 2,
			});
		} else {
			expect(namespace).toEqual({
				default: {
					default: 1,
					named: 2,
				},
			});
		}
		expect(tsxProcess.stderr).toBe('');
	});

	// Prettier and similar config loaders try require() first, then fall back to import()
	// for Node's ESM error codes. The test preserves that protocol, not package-specific behavior.
	// https://github.com/prettier/prettier/blob/e240f15e75f5662fc89c415e92e87de5109c6536/src/config/prettier-config/load-external-config.js#L4-L34
	test('CommonJS top-level await errors preserve dynamic import fallback', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'entry.cjs': `
				const loadConfig = async () => {
					let error
					try {
						require('./config.js')
					} catch (caught) {
						error = {
							code: caught.code,
							message: caught.message,
							name: caught.name,
						}
					}

					const { default: value } = await import('./config.js')
					console.log(JSON.stringify({
						error,
						value,
						evaluations: globalThis.evaluations,
					}))
				}

				loadConfig()
				`,
			'config.js': `
				await Promise.resolve()
				globalThis.evaluations = (globalThis.evaluations || 0) + 1
				export default globalThis.evaluations
				`,
		});

		const [nativeProcess, tsxProcess] = await Promise.all([
			execaNode(fixture.getPath('entry.cjs'), {
				nodePath: node.path,
				nodeOptions: [],
				cwd: fixture.path,
				env: {
					NODE_OPTIONS: '',
				},
				reject: false,
			}),
			node.tsx(['entry.cjs'], fixture.path),
		]);

		expect(nativeProcess.exitCode).toBe(0);
		expect(nativeProcess.stderr).toBe('');
		const nativeOutcome = JSON.parse(nativeProcess.stdout);
		const expectedErrorCode = (
			node.supports.requireEsm
				? 'ERR_REQUIRE_ASYNC_MODULE'
				: 'ERR_REQUIRE_ESM'
		);
		expect(nativeOutcome.error.code).toBe(expectedErrorCode);
		expect(nativeOutcome.error.name).toBe('Error');
		if (node.supports.requireEsm) {
			expect(nativeOutcome.error.message).toContain('require() cannot be used on an ESM graph with top-level await.');
		} else {
			expect(nativeOutcome.error.message).toContain('require() of ES Module');
			expect(nativeOutcome.error.message).toContain('import()');
		}
		expect(nativeOutcome).toMatchObject({
			value: 1,
			evaluations: 1,
		});

		expect(tsxProcess.exitCode).toBe(0);
		expect(tsxProcess.stderr).toBe('');
		const tsxOutcome = JSON.parse(tsxProcess.stdout);
		expect(tsxOutcome).toMatchObject({
			value: 1,
			evaluations: 1,
		});
		expect(tsxOutcome.error.code).toBe(nativeOutcome.error.code);
		expect(tsxOutcome.error.name).toBe('TransformError');
		expect(tsxOutcome.error.message).toContain('Top-level await is currently not supported with the "cjs" output format');
	});

	if (node.supports.requireEsm) {
		test('require(esm) supports module.exports interop export', async () => {
			const jsModuleSource = (extension: string) => `
				const value = ${JSON.stringify(`module exports ${extension}`)};
				export { value as "module.exports" };
				export const named = ${JSON.stringify(`named ${extension}`)};
				export default ${JSON.stringify(`default ${extension}`)};
				`;
			const tsModuleSource = (extension: string) => `
				const value: string = ${JSON.stringify(`module exports ${extension}`)};
				export { value as "module.exports" };
				export const named = ${JSON.stringify(`named ${extension}`)};
				export default ${JSON.stringify(`default ${extension}`)};
				`;

			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'load-js.cjs': `
					const load = async (extension) => {
						const required = require(\`./module.\${extension}\`);
						const imported = await import(\`./module.\${extension}\`);
						return {
							imported,
							required,
						};
					};

					(async () => {
						console.log(JSON.stringify({
							js: await load('js'),
							mjs: await load('mjs'),
						}));
					})();
					`,
				'load-all.cjs': `
					const load = async (extension) => {
						const required = require(\`./module.\${extension}\`);
						const imported = await import(\`./module.\${extension}\`);
						return {
							imported,
							required,
						};
					};

					(async () => {
						console.log(JSON.stringify({
							js: await load('js'),
							mjs: await load('mjs'),
							mts: await load('mts'),
							ts: await load('ts'),
						}));
					})();
					`,
				'load-cjs-style-typescript.cjs': `
					const required = require("./cjs-style.ts");

					console.log(JSON.stringify(required));
					`,
				'load-commonjs-package.cjs': `
					console.log(JSON.stringify({
						js: require("./commonjs/module.js"),
						ts: require("./commonjs/module.ts"),
					}));
					`,
				'module.mjs': jsModuleSource('mjs'),
				'module.js': jsModuleSource('js'),
				'module.mts': tsModuleSource('mts'),
				'module.ts': tsModuleSource('ts'),
				'commonjs/package.json': createPackageJson({ type: 'commonjs' }),
				'commonjs/module.js': jsModuleSource('commonjs js'),
				'commonjs/module.ts': tsModuleSource('commonjs ts'),
				'cjs-style.ts': `
					import path = require("node:path");

					module.exports = {
						"module.exports": path.basename(__filename),
						named: "named cjs-style ts",
					};
					`,
			});

			const nativeProcess = await execaNode(fixture.getPath('load-js.cjs'), [], {
				nodePath: node.path,
				nodeOptions: [],
				reject: false,
			});
			expect(nativeProcess.exitCode).toBe(0);
			if (node.supports.requireEsmNoWarning) {
				expect(nativeProcess.stderr).toBe('');
			} else {
				expect(nativeProcess.stderr).toContain('ExperimentalWarning');
				expect(nativeProcess.stderr).toContain('Support for loading ES Module in require()');
			}
			expect(JSON.parse(nativeProcess.stdout)).toEqual({
				js: {
					imported: {
						default: 'default js',
						'module.exports': 'module exports js',
						named: 'named js',
					},
					required: 'module exports js',
				},
				mjs: {
					imported: {
						default: 'default mjs',
						'module.exports': 'module exports mjs',
						named: 'named mjs',
					},
					required: 'module exports mjs',
				},
			});

			const tsxProcess = await node.tsx(['load-all.cjs'], fixture.path);
			expect(tsxProcess.exitCode).toBe(0);
			expect(tsxProcess.stderr).toBe('');
			expect(JSON.parse(tsxProcess.stdout)).toEqual({
				js: {
					imported: {
						default: 'default js',
						'module.exports': 'module exports js',
						named: 'named js',
					},
					required: 'module exports js',
				},
				mjs: {
					imported: {
						default: 'default mjs',
						'module.exports': 'module exports mjs',
						named: 'named mjs',
					},
					required: 'module exports mjs',
				},
				mts: {
					imported: {
						default: 'default mts',
						'module.exports': 'module exports mts',
						named: 'named mts',
					},
					required: 'module exports mts',
				},
				ts: {
					imported: {
						default: 'default ts',
						'module.exports': 'module exports ts',
						named: 'named ts',
					},
					required: 'module exports ts',
				},
			});

			const cjsStyleTypeScriptProcess = await node.tsx(['load-cjs-style-typescript.cjs'], fixture.path);
			expect(cjsStyleTypeScriptProcess.exitCode).toBe(0);
			expect(cjsStyleTypeScriptProcess.stderr).toBe('');
			expect(JSON.parse(cjsStyleTypeScriptProcess.stdout)).toEqual({
				'module.exports': 'cjs-style.ts',
				named: 'named cjs-style ts',
			});

			const commonjsPackageProcess = await node.tsx(['load-commonjs-package.cjs'], fixture.path);
			expect(commonjsPackageProcess.exitCode).toBe(0);
			expect(commonjsPackageProcess.stderr).toBe('');
			expect(JSON.parse(commonjsPackageProcess.stdout)).toEqual({
				js: {
					default: 'default commonjs js',
					'module.exports': 'module exports commonjs js',
					named: 'named commonjs js',
				},
				ts: {
					default: 'default commonjs ts',
					'module.exports': 'module exports commonjs ts',
					named: 'named commonjs ts',
				},
			});
		});
	}

	test('import.meta path properties follow Node file module support', async () => {
		await using fixture = await createFixture({
			'direct.js': `
				console.log(JSON.stringify({
					dirname: import.meta.dirname,
					filename: import.meta.filename,
					ownsDirname: Object.hasOwn(import.meta, 'dirname'),
					ownsFilename: Object.hasOwn(import.meta, 'filename'),
					ownsUrl: Object.hasOwn(import.meta, 'url'),
					url: import.meta.url,
				}));
				`,
			'require.cjs': 'require("./required.js");',
			'required.js': `
				console.log(JSON.stringify({
					dirname: import.meta.dirname,
					filename: import.meta.filename,
					ownsDirname: Object.hasOwn(import.meta, 'dirname'),
					ownsFilename: Object.hasOwn(import.meta, 'filename'),
					ownsUrl: Object.hasOwn(import.meta, 'url'),
					url: import.meta.url,
				}));
				export const loaded = true;
				`,
			'require-typescript.cjs': 'console.log(JSON.stringify(require("./module-type/required.ts").default));',
			'module-type': {
				'package.json': createPackageJson({ type: 'module' }),
				'required.ts': `
					import path from 'node:path';

					export default {
						directory: import.meta.dirname,
						filename: import.meta.filename,
						resolvedDirectory: path.resolve(import.meta.dirname, 'output'),
					};
					`,
			},
		});

		const directProcess = await node.tsx(['direct.js'], fixture.path);
		expect(directProcess.failed).toBe(false);
		expect(directProcess.stderr).toBe('');
		const directFilePath = fixture.getPath('direct.js');
		if (node.supports.importMetaPathProperties) {
			expect(JSON.parse(directProcess.stdout)).toEqual({
				dirname: path.dirname(directFilePath),
				filename: directFilePath,
				ownsDirname: true,
				ownsFilename: true,
				ownsUrl: true,
				url: pathToFileURL(directFilePath).toString(),
			});
		} else {
			expect(JSON.parse(directProcess.stdout)).toEqual({
				ownsDirname: false,
				ownsFilename: false,
				ownsUrl: true,
				url: pathToFileURL(directFilePath).toString(),
			});
		}

		const requireProcess = await node.tsx(['require.cjs'], fixture.path);
		expect(requireProcess.failed).toBe(false);
		expect(requireProcess.stderr).toBe('');
		const requiredFilePath = fixture.getPath('required.js');
		if (node.supports.importMetaPathProperties) {
			expect(JSON.parse(requireProcess.stdout)).toEqual({
				dirname: path.dirname(requiredFilePath),
				filename: requiredFilePath,
				ownsDirname: true,
				ownsFilename: true,
				ownsUrl: true,
				url: pathToFileURL(requiredFilePath).toString(),
			});
		} else {
			expect(JSON.parse(requireProcess.stdout)).toEqual({
				ownsDirname: false,
				ownsFilename: false,
				ownsUrl: true,
				url: pathToFileURL(requiredFilePath).toString(),
			});
		}

		if (node.supports.importMetaPathProperties) {
			const typescriptProcess = await node.tsx(['require-typescript.cjs'], fixture.path);
			expect(typescriptProcess.failed).toBe(false);
			expect(typescriptProcess.stderr).toBe('');
			const moduleDirectory = fixture.getPath('module-type');
			expect(JSON.parse(typescriptProcess.stdout)).toEqual({
				directory: moduleDirectory,
				filename: fixture.getPath('module-type/required.ts'),
				resolvedDirectory: path.resolve(moduleDirectory, 'output'),
			});
		}
	});

	test('require(esm) support controls extensionless .mjs resolution', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'commonjs' }),
			'index.ts': `
				const read = (specifier) => {
					try {
						return require(specifier).default;
					} catch (error) {
						return error.code;
					}
				};

				console.log(JSON.stringify({
					index: read('./mjs/index'),
					directory: read('./mjs/'),
				}));
				`,
			mjs: {
				'index.mjs': 'export default 1;',
			},
		});

		const tsxProcess = await node.tsx(['index.ts'], fixture.path);

		expect(tsxProcess.failed).toBe(false);
		if (node.supports.requireEsmExtensionlessMjs) {
			expect(tsxProcess.stdout).toBe('{"index":1,"directory":1}');
		} else {
			expect(tsxProcess.stdout).toBe('{"index":"MODULE_NOT_FOUND","directory":"MODULE_NOT_FOUND"}');
		}
		expect(tsxProcess.stderr).toBe('');
	});

	test('module package main resolution keeps the Node 18 behavior boundary', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ type: 'module' }),
			'index.ts': `
				import A from 'pkg';
				console.log(
					(typeof A === 'object' && A && 'default' in A)
						? A.default
						: A,
				);
				`,
			'node_modules/pkg': {
				'package.json': createPackageJson({
					name: 'pkg',
					main: './test.js',
				}),
				'test.ts': 'export default 1',
			},
		});

		const tsxProcess = await node.tsx(['index.ts'], {
			cwd: fixture.path,
		});

		if (!node.supports.modulePackageMainResolution) {
			expect(tsxProcess.failed).toBe(true);
			expect(tsxProcess.all).toContain('ERR_INTERNAL_ASSERTION');
			return;
		}

		expect(tsxProcess.failed).toBe(false);
		expect(tsxProcess.stdout).toBe('1');
		expect(tsxProcess.stderr).toBe('');
	});

	if (
		node.supports.cliTestFlag

		// node --test is broken in v20.0.0
		// https://github.com/nodejs/node/issues/48467
		&& node.version !== '20.0.0'
	) {
		test('Node.js test runner', async () => {
			await using fixture = await createFixture({
				'test.ts': `
					import { test } from 'node:test';
					import assert from 'assert';

					test('some passing test', () => {
						assert.strictEqual(1, 1 as number);
					});
					`,
			});

			const tsxProcess = await node.tsx(
				[
					'--test',
					...(
						node.supports.testRunnerGlob
							? []
							: ['test.ts']
					),
				],
				fixture.path,
			);

			if (node.supports.testRunnerGlob) {
				expect(tsxProcess.stdout).toMatch(/some passing test( \(.+ms\))?\n/);
			} else {
				expect(tsxProcess.stdout).toMatch('# pass 1\n');
			}
			expect(tsxProcess.exitCode).toBe(0);
		}, 20_000);
	}
});
