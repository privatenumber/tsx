import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execaNode } from 'execa';
import { describe, test, expect } from 'manten';
import { createFixture } from 'fs-fixture';
import { outdent } from 'outdent';
import {
	tsxCjsPath,
	tsxCjsApiPath,
	tsxEsmPath,
	tsxEsmApiPath,
	tsxEsmApiCjsPath,
	type NodeApis,
} from '../utils/tsx.js';
import { createPackageJson, createTsconfig, expectErrors } from '../fixtures.js';

const tsFiles = {
	'file.ts': outdent`
	import { foo } from './foo'
	import { json } from './json.json'
	export const message = \`\${foo} \${json} \${(typeof __filename === 'undefined' ? import.meta.url : __filename).split(/[\\\\/]/).pop()}\` as string
	export { async } from './foo'
	`,
	'file1.ts': outdent`
	import { foo } from './foo?1'
	import { json } from './json.json?1'
	export const message = \`\${foo} \${json} \${(typeof __filename === 'undefined' ? import.meta.url : __filename).split(/[\\\\/]/).pop()}\` as string
	export { async } from './foo?1'
	`,
	'foo.ts': outdent`
	import { setTimeout } from 'node:timers/promises'
	import { bar } from './bar.js'
	enum Foo {
		Foo = 'foo',
	}
	export const foo = \`\${Foo.Foo} \${bar}\` as string
	export const async = setTimeout(10).then(() => require('./async')).catch((error) => error);
	`,

	cjs: {
		node_modules: {
			'pkg/index.js': 'module.exports = 1',
		},
		'exports-no.cts': outdent`
		// Supports decorators
		const log = (target, key, descriptor) => descriptor;
		class Example {
			@log
			greet() {}
		}
		console.log("cts loaded" as string)
		`,
		'exports-yes.cts': 'module.exports = require("./reexport.cjs") as string; require("pkg");',
		'esm-syntax.js': 'export const esmSyntax = "esm syntax"',
		'reexport.cjs': outdent`
		exports.cjsReexport = "cjsReexport";
		exports.esmSyntax = require("./esm-syntax.js").esmSyntax;
		`,
	},

	'bar.ts': 'export type A = 1; export { bar } from "pkg"',
	'async.ts': 'export default "async"',
	'json.json': JSON.stringify({ json: 'json' }),
	node_modules: {
		pkg: {
			'package.json': createPackageJson({
				name: 'pkg',
				type: 'module',
				exports: './pkg.js',
			}),
			'pkg.js': 'import "node:process"; export const bar = "bar";',
		},
		'@a/b.cjs': {
			'package.json': createPackageJson({
				name: '@a/b.cjs',
				type: 'module',
				exports: './pkg.js',
			}),
			'pkg.js': 'import "node:process"; export const bar = "bar";',
		},
	},
	'tsconfig.json': createTsconfig({
		compilerOptions: {
			experimentalDecorators: true,
		},
	}),
	...expectErrors,
};

const expectImportedFiles = (
	stdout: string,
	expected: string[],
) => {
	const lexerPattern = /^lexer-[a-zA-Z0-9]+\.mjs$/;
	const lines = stdout.split('\n').filter(Boolean);
	const actual = lines.filter(line => !lexerPattern.test(line));

	expect(actual.sort()).toEqual([...expected].sort());
	expect(lines.every(line => lexerPattern.test(line) || expected.includes(line))).toBe(true);
};

export const api = (node: NodeApis) => describe('API', () => {
	describe('CommonJS', () => {
		test('cli', async () => {
			await using fixture = await createFixture({
				'index.ts': outdent`
				import { message } from './file';

				console.log(message, new Error().stack);
				`,
				...tsFiles,
			});

			const { stdout } = await execaNode(fixture.getPath('index.ts'), {
				nodePath: node.path,
				nodeOptions: ['--require', tsxCjsPath],
			});
			expect(stdout).toContain('foo bar');
			expect(stdout).toContain('index.ts:3:22');
		});

		test('loader overwritable from Module', async () => {
			await using fixture = await createFixture({
				'index.mjs': outdent`
				import Module from 'node:module';
				const _require = Module.createRequire(import.meta.url);
				_require.extensions['.ts'] = () => {};
				`,
			});

			await execaNode(fixture.getPath('index.mjs'), {
				nodePath: node.path,
				nodeOptions: ['--require', tsxCjsPath],
			});
		});

		test('works with append-transform (nyc)', async () => {
			await using fixture = await createFixture({
				'index.js': outdent`
				import path from 'node:path';
				import './ts.ts'
				`,
				'ts.ts': 'export const ts = "ts" as string',
				'hook.js': outdent`
				const path = require('path');
				const appendTransform = require('append-transform')
				appendTransform((code, filename) => {
					if (filename.endsWith(path.sep + 'index.js')) {
						console.log('js working');
					}
					return code;
				});
				appendTransform((code, filename) => {
					if (filename.endsWith(path.sep + 'ts.ts')) {
						console.log('ts working');
					}
					return code;
				}, '.ts');
				`,
				'node_modules/append-transform': ({ symlink }) => symlink(path.resolve('node_modules/append-transform'), 'junction'),
			});

			const { stdout } = await execaNode('./index.js', {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: [
					'--require',
					'./hook.js',
					'--require',
					tsxCjsPath,
				],
			});

			expect(stdout).toBe('js working\nts working');
		});

		test('supports synthetic modules from nyc', async () => {
			await using fixture = await createFixture({
				'index.cjs': outdent`
				const Module = require('node:module')
				const path = require('node:path')
				let source

				Module._extensions['.js']({
					_compile(code) {
						source = code
					},
				}, path.join(__dirname, 'source.js'))

				console.log(source)
				`,
				'source.js': 'module.exports = "source"',
			});

			const { stdout } = await execaNode('./index.cjs', {
				cwd: fixture.path,
				nodePath: node.path,
				nodeOptions: ['--require', tsxCjsPath],
			});

			expect(stdout).toBe('module.exports = "source"');
		});

		describe('register', () => {
			test('double unregister preserves another global registration', async () => {
				await using fixture = await createFixture({
					'index.cjs': outdent`
					const assert = require('node:assert/strict');
					const { register } = require(${JSON.stringify(tsxCjsApiPath)});
					// This counter tells synchronous ESM hooks to delegate to the global CJS loader.
					const count = Symbol.for('tsx:global-cjs-loader-count');
					const first = register();
					const second = register();
					assert.equal(globalThis[count], 2);
					first();
					first();
					assert.equal(globalThis[count], 1);
					assert.equal(require('./file.ts'), 42);
					second();
					second();
					assert.equal(globalThis[count], 0);
					`,
					'file.ts': 'const value: number = 42; module.exports = value;',
				});
				await execaNode(fixture.getPath('index.cjs'), {
					nodePath: node.path,
					nodeOptions: [],
				});
			});

			test('register / unregister', async () => {
				await using fixture = await createFixture({
					'register.cjs': outdent`
					const { register } = require(${JSON.stringify(tsxCjsApiPath)});
					try {
						require('./file');
					} catch {
						console.log('Fails as expected');
					}

					const unregister = register();

					const loaded = require('./file');
					console.log(loaded.message);

					// Remove from cache
					const loadedPath = require.resolve('./file');
					delete require.cache[loadedPath];

					unregister();

					try {
						require('./file');
					} catch {
						console.log('Unregistered');
					}
					`,
					...tsFiles,
				});

				const { stdout } = await execaNode(fixture.getPath('register.cjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toBe('Fails as expected\nfoo bar json file.ts\nUnregistered');
			});

			test('namespaced child loads compose and unregister independently', async () => {
				await using fixture = await createFixture({
					'index.cjs': outdent`
					const assert = require('node:assert/strict');
					const { register } = require(${JSON.stringify(tsxCjsApiPath)});
					const plain = require('./parent.cjs');
					const first = register({ namespace: 'first /?&#' });
					const second = register({ namespace: 'second' });
					const a = first.require('./parent.cjs', __filename);
					const b = second.require('./parent.cjs', __filename);
					assert.notEqual(a.child, plain.child);
					assert.notEqual(b.child, plain.child);
					assert.notEqual(a.child, b.child);
					assert.equal(a.load(), a.child);
					assert.equal(b.load(), b.child);
					assert.equal(a.json, plain.json);
					assert.equal(b.json, plain.json);
					const cachedChild = first.resolve('./child.cjs', __filename);

					first.unregister();
					assert.equal(a.load(), a.child);
					assert.equal(b.load(), b.child);
					assert.equal(a.fresh(), require('./fresh.cjs'));
					delete require.cache[cachedChild];
					assert.equal(a.load(), plain.child);
					second.unregister();
					assert.equal(b.load(), b.child);
					assert.equal(require('./parent.cjs'), plain);
					`,
					'parent.cjs': outdent`
					const assert = require('node:assert/strict');
					assert.equal(require('path'), require('node:path'));
					exports.child = require('./child.cjs');
					exports.load = () => require('./child.cjs');
					exports.fresh = () => require('./fresh.cjs');
					exports.json = require('./shared.json');
					assert.equal(require.cache[require.resolve('./child.cjs')].exports, exports.child);
					`,
					'child.cjs': 'module.exports = {};',
					'fresh.cjs': 'module.exports = {};',
					'shared.json': '{}',
				});

				await execaNode(fixture.getPath('index.cjs'), {
					nodePath: node.path,
					nodeOptions: [],
				});
			});

			test('duplicate namespaces across bundles unregister independently', async () => {
				await using fixture = await createFixture({
					'index.mjs': outdent`
					import assert from 'node:assert/strict';
					import Module from 'node:module';
					import { pathToFileURL } from 'node:url';

					const require = Module.createRequire(import.meta.url);
					const apiPath = ${JSON.stringify(tsxCjsApiPath)};
					const cjsApi = require(apiPath);
					const esmApi = await import(pathToFileURL(apiPath.slice(0, -3) + 'mjs'));
					const plain = require('./parent.cjs');
					const plainChild = plain.load();

					for (const order of [[0, 1], [1, 0]]) {
						const registrations = [
							cjsApi.register({ namespace: 'shared' }),
							esmApi.register({ namespace: 'shared' }),
						];
						const scoped = registrations[0].require('./parent.cjs', import.meta.url);
						assert.equal(registrations[1].require('./parent.cjs', import.meta.url), scoped);
						const child = scoped.load();
						assert.notEqual(child, plainChild);

						registrations[order[0]].unregister();
						registrations[order[0]].unregister();
						assert.equal(scoped.load(), child);
						registrations[order[1]].unregister();
						assert.equal(scoped.load(), child);
					}
					`,
					'parent.cjs': 'exports.load = () => require("./child.cjs");',
					'child.cjs': 'module.exports = {};',
				});

				await execaNode(fixture.getPath('index.mjs'), {
					nodePath: node.path,
					nodeOptions: [],
				});
			});

			test('namespace', async () => {
				await using fixture = await createFixture({
					'require.cjs': outdent`
					const { expectErrors } = require('expect-errors');
					const path = require('node:path');
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});

					const api = tsx.register({ namespace: 'abcd' });

					expectErrors(
						// Loading explicit/resolved file path should be ignored by loader (extensions)
						[() => require('./file.ts'), ${JSON.stringify(node.supports.nativeTypeScript ? 'Cannot find module' : 'SyntaxError')}],

						// resolver should preserve full file path when ignoring
						[() => require('./file.ts?asdf'), "Cannot find module './file.ts?asdf'"]
					);

					const { message, async } = api.require('./file', __filename);
					console.log(message);
					async.then(m => console.log(m.default));

					api.require('./tsx?query=1', __filename);
					api.require('./jsx', __filename);
					api.require('./dir?query=3', __filename);
					`,
					...tsFiles,

					'tsx.tsx': 'console.log(\'tsx\');',
					'jsx.jsx': 'console.log(\'jsx\');',
					'dir/index.jsx': 'console.log(\'dir\');',
				});

				const { stdout } = await execaNode(fixture.getPath('require.cjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toBe('foo bar json file.ts\ntsx\njsx\ndir\nasync');
			});

			test('does not format stack traces when a require hook calls _resolveFilename with two arguments', async () => {
				await using fixture = await createFixture({
					'index.cjs': outdent`
					const assert = require('node:assert/strict');
					const Module = require('node:module');
					const { register } = require(${JSON.stringify(tsxCjsApiPath)});

					const originalRequire = Module.prototype.require;
					Module.prototype.require = function (request) {
						Module._resolveFilename(request, this);
						return originalRequire.call(this, request);
					};

					const assertNoStackFormatting = (load) => {
						const originalPrepareStackTrace = Error.prepareStackTrace;
						const originalStackTraceLimit = Error.stackTraceLimit;
						let prepareStackTraceCalls = 0;
						Error.prepareStackTrace = (error, callSites) => {
							prepareStackTraceCalls += 1;
							return originalPrepareStackTrace
								? originalPrepareStackTrace(error, callSites)
								: '';
						};
						Error.stackTraceLimit = 7;
						try {
							load();
							assert.equal(prepareStackTraceCalls, 0);
							assert.equal(Error.stackTraceLimit, 7);
						} finally {
							Error.prepareStackTrace = originalPrepareStackTrace;
							Error.stackTraceLimit = originalStackTraceLimit;
						}
					};

					const unregisterPlain = register();
					let plain;
					assertNoStackFormatting(() => {
						plain = require('./entry.ts');
					});
					assert.equal(plain.value, 'child');
					assert.match(plain.getStack(), /entry\.ts:4:/);
					unregisterPlain();

					const scoped = register({ namespace: 'hook-test' });
					let namespaced;
					assertNoStackFormatting(() => {
						namespaced = scoped.require('./entry.ts', __filename);
					});
					assert.equal(namespaced.value, 'child');
					assert.match(namespaced.getStack(), /entry\.ts:4:/);
					scoped.unregister();
					`,
					'entry.ts': outdent`
					import { value } from './child';
					export { value };
					export const getStack = (): string => {
						return new Error('probe').stack!;
					};
					`,
					'child.ts': 'export const value: string = "child";',
				});

				await execaNode(fixture.getPath('index.cjs'), {
					nodePath: node.path,
					nodeOptions: [],
				});
			});
		});

		describe('tsx.require()', () => {
			test('loads', async () => {
				await using fixture = await createFixture({
					'require.cjs': outdent`
					const path = require('node:path');
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});
					try {
						require('./file');
					} catch {
						console.log('Fails as expected');
					}

					const loaded = tsx.require('./file', __filename);
					console.log(loaded.message);

					// Can require core modules
					tsx.require('node:path', __filename);
					tsx.require('fs', __filename);

					// Remove from cache
					const loadedPath = tsx.require.resolve('./file', __filename);
					console.log(loadedPath.split(path.sep).pop());
					delete require.cache[loadedPath];

					try {
						require('./file');
					} catch {
						console.log('Unpolluted global require');
					}
					`,
					...tsFiles,
				});

				const { stdout } = await execaNode('./require.cjs', [], {
					cwd: fixture.path,
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toMatch(/Fails as expected\nfoo bar json file.ts\nfile.ts\?namespace=\d+\nUnpolluted global require/);
			});

			test('resolves when imported from ESM', async () => {
				// The ESM build has no CommonJS `module` binding to use as the resolve parent
				const tsxCjsApiEsmUrl = pathToFileURL(tsxCjsApiPath.replace(/\.cjs$/, '.mjs')).href;
				await using fixture = await createFixture({
					'resolve.mjs': outdent`
					import assert from 'node:assert/strict';
					import path from 'node:path';
					import { createRequire } from 'node:module';
					import { require as tsxRequire, register } from ${JSON.stringify(tsxCjsApiEsmUrl)};

					const nativeRequire = createRequire(import.meta.url);

					assert.equal(tsxRequire.resolve('node:fs', import.meta.url), 'node:fs');
					assert.match(
						tsxRequire.resolve('./file', import.meta.url),
						/[\\\\/]file\\.ts\\?namespace=\\d+$/,
					);

					const api = register({ namespace: 'esm-resolve' });
					assert.equal(api.resolve('node:fs', import.meta.url), 'node:fs');
					assert.equal(
						api.resolve('./file', new URL(import.meta.url)),
						path.join(path.dirname(nativeRequire.resolve('./resolve.mjs')), 'file.ts?namespace=esm-resolve'),
					);

					// Bare specifiers resolve from the caller, and require() agrees with resolve()
					assert.equal(
						api.resolve('pkg', import.meta.url).split('?')[0],
						nativeRequire.resolve('pkg'),
					);
					assert.equal(api.require('pkg', import.meta.url).bar, 'bar');
					assert.equal(api.require('./file', import.meta.url).message, 'foo bar json file.ts');
					api.unregister();
					`,
					...tsFiles,
				});

				await execaNode(fixture.getPath('resolve.mjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});
			});

			// Counts work instead of timing it: a warm call must not rebuild its parent module
			test('repeated calls reuse the caller parent', async () => {
				await using fixture = await createFixture({
					'index.cjs': outdent`
					const assert = require('node:assert/strict');
					const Module = require('node:module');
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});
					const api = tsx.register({ namespace: 'warm' });

					const calls = () => {
						tsx.require.resolve('node:fs', __filename);
						tsx.require.resolve('./file', __filename);
						tsx.require('./file', __filename);
						api.resolve('pkg', __filename);
						api.require('./file', __filename);
						api.require('node:path', __filename);
					};
					calls();

					const { _nodeModulePaths } = Module;
					let lookupPathBuilds = 0;
					Module._nodeModulePaths = (...args) => {
						lookupPathBuilds += 1;
						return _nodeModulePaths(...args);
					};
					for (let index = 0; index < 1000; index += 1) {
						calls();
					}
					Module._nodeModulePaths = _nodeModulePaths;

					assert.equal(lookupPathBuilds, 0);
					`,
					...tsFiles,
				});

				await execaNode(fixture.getPath('index.cjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});
			});

			test('catchable', async () => {
				await using fixture = await createFixture({
					'require.cjs': outdent`
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});
					try { tsx.require('./syntax-error', __filename); } catch {}
					`,
					'syntax-error.ts': 'if',
				});

				const { all } = await execaNode(fixture.getPath('require.cjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
					all: true,
				});
				expect(all).toBe('');
			});

			test('chainable', async () => {
				await using fixture = await createFixture({
					'require.cjs': outdent`
					const path = require('node:path');
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});

					const unregister = tsx.register();
					console.log(require('./file').message);
					delete require.cache[require.resolve('./file')];

					const loaded = tsx.require('./file', __filename);
					console.log(loaded.message);

					// Remove from cache
					const loadedPath = tsx.require.resolve('./file', __filename);
					delete require.cache[loadedPath];

					console.log(require('./file').message);
					delete require.cache[require.resolve('./file')];

					unregister();

					try {
						require('./file');
					} catch {
						console.log('Unregistered');
					}
					`,
					...tsFiles,
				});

				const { stdout } = await execaNode(fixture.getPath('require.cjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toBe('foo bar json file.ts\nfoo bar json file.ts\nfoo bar json file.ts\nUnregistered');
			});

			test('works with proxyquire (eslint tests)', async () => {
				await using fixture = await createFixture({
					'index.js': outdent`
					const proxyquire = require('proxyquire');
					const tsx = require(${JSON.stringify(tsxCjsApiPath)});

					tsx.register();

					proxyquire('./test.js', {
						path: {
							sep: 'hello world',
						},
					});
					`,

					'test.js': outdent`
					const path = require('path');
					console.log(path.sep);
					`,

					'node_modules/proxyquire': ({ symlink }) => symlink(path.resolve('node_modules/proxyquire'), 'junction'),
				});

				const { stdout } = await execaNode('./index.js', {
					cwd: fixture.path,
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toBe('hello world');
			});
		});
	});

	describe('module', () => {
		test('cli', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({ type: 'module' }),
				'index.ts': outdent`
				import { message } from "./file";
				console.log(message, new Error().stack);
				`,
				...tsFiles,
			});

			const { stdout } = await execaNode(fixture.getPath('index.ts'), {
				nodePath: node.path,
				nodeOptions: [node.supports.moduleRegister ? '--import' : '--loader', tsxEsmPath],
			});
			expect(stdout).toContain('foo bar');
			expect(stdout).toContain('index.ts:2:22');
		});

		test('cli - cjsInterop', async () => {
			await using fixture = await createFixture({
				'index.mts': 'import "./file"',
				...tsFiles,
			});

			const { stderr } = await execaNode(fixture.getPath('index.mts'), {
				nodePath: node.path,
				nodeOptions: [node.supports.moduleRegister ? '--import' : '--loader', tsxEsmPath],
				reject: false,
			});
			expect(stderr).not.toContain('data:text/javascript');
		});

		if (node.supports.moduleRegister) {
			test('module.register', async () => {
				await using fixture = await createFixture({
					'package.json': createPackageJson({ type: 'module' }),
					'module-register.mjs': outdent`
					import { register } from 'node:module';

					await import('./file.ts').catch((error) => {
						console.log('Fails as expected');
					});

					register(${JSON.stringify(tsxEsmPath)}, {
						parentURL: import.meta.url,
						data: true,
					})

					const { message } = await import('./file1.ts?nocache')
					console.log(message)
					`,
					...tsFiles,
				});

				const { stdout } = await execaNode(fixture.getPath('module-register.mjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
				});

				expect(stdout).toBe('Fails as expected\nfoo bar json file1.ts?nocache');
			});

			describe('register / unregister', () => {
				test('register / unregister', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'register.mjs': outdent`
						import { register } from ${JSON.stringify(tsxEsmApiPath)};
						try {
							await import('./file.ts?1');
						} catch {
							console.log('Fails as expected 1');
						}

						{
							const unregister = register();

							const { message } = await import('./file1');
							console.log(message);

							await unregister();
						}

						try {
							await import('./file1.ts?3');
						} catch {
							console.log('Fails as expected 2');
						}

						{
							const unregister = register();

							const { message } = await import('./file1?4');
							console.log(message);

							await unregister();
						}
						`,
						...tsFiles,
					});

					const { stdout } = await execaNode(fixture.getPath('register.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
						reject: false,
					});
					expect(stdout).toBe('Fails as expected 1\nfoo bar json file1.ts\nFails as expected 2\nfoo bar json file1.ts?4');
				});

				test('onImport', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'register.mjs': outdent`
						import { register } from ${JSON.stringify(tsxEsmApiPath)};

						const unregister = register({
							onImport(file) {
								console.log(file.split('/').pop());
							},
						});

						await import('./file');
						`,
						...tsFiles,
					});

					const { stdout } = await execaNode(fixture.getPath('register.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});
					expectImportedFiles(stdout, [
						'file.ts',
						'foo.ts',
						'json.json',
						'promises',
						'bar.ts',
						'pkg.js',
						'node:process',
					]);
				}, {
					retry: 3,
				});

				test('namespace & onImport', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'register.mjs': outdent`
						import { setTimeout } from 'node:timers/promises';
						import { register } from ${JSON.stringify(tsxEsmApiPath)};

						const api = register({
							namespace: 'private',
							onImport(file) {
								console.log(file.split('/').pop());
							},
						});

						await api.import('./file', import.meta.url);

						await setTimeout(100)
						`,
						...tsFiles,
					});

					const { stdout } = await execaNode(fixture.getPath('register.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});
					expectImportedFiles(stdout, [
						'file.ts',
						'foo.ts',
						'json.json',
						'bar.ts',
						'pkg.js',
					]);
				}, {
					retry: 3,
				});

				test('namespaced import of .mts importing CommonJS .ts without CJS loader', async () => {
					await using fixture = await createFixture({
						'register.mjs': outdent`
						import assert from 'node:assert/strict';
						import { register } from ${JSON.stringify(tsxEsmApiPath)};

						const first = register({ namespace: 'first' });
						const second = register({ namespace: 'second' });

						const a = await first.import('./main.mts', import.meta.url);
						const b = await second.import('./main.mts', import.meta.url);

						assert.equal(a.value, 'ok');
						assert.equal(b.value, 'ok');
						assert.notEqual(a.id, b.id);

						await first.unregister();
						await second.unregister();

						const unregister = register();
						const withQuery = await import('./main-query.mts');
						assert.equal(withQuery.value, 'ok');
						await unregister();
						`,
						'main.mts': 'export { value, id } from "./helper.ts";',
						'main-query.mts': 'export { value, id } from "./helper.ts?foo=1";',
						'helper.ts': outdent`
						enum Status {
							Ok = 'ok',
						}
						export const value: string = Status.Ok;
						export const id = {};
						`,
					});

					await execaNode(fixture.getPath('register.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});
				});

				describe('tsconfig', () => {
					test('should ignore detected unresolvable tsconfig', async () => {
						await using fixture = await createFixture({
							'tsconfig.json': createTsconfig({
								extends: 'doesnt-exist',
							}),
							'register.mjs': outdent`
							import { register } from ${JSON.stringify(tsxEsmApiPath)};
							register();
							`,
						});

						await execaNode('register.mjs', [], {
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
						});
					});

					test('disable lookup', async () => {
						await using fixture = await createFixture({
							'tsconfig.json': createTsconfig({
								extends: 'doesnt-exist',
							}),
							'register.mjs': outdent`
							import { register } from ${JSON.stringify(tsxEsmApiPath)};
							register({
								tsconfig: false,
							});
							`,
						});

						await execaNode('register.mjs', [], {
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
						});
					});

					test('custom path', async () => {
						await using fixture = await createFixture({
							'package.json': createPackageJson({ type: 'module' }),
							'tsconfig.json': createTsconfig({
								extends: 'doesnt-exist',
							}),
							'tsconfig-custom.json': createTsconfig({
								compilerOptions: {
									jsxFactory: 'Array',
									jsxFragmentFactory: 'null',
								},
							}),
							'register.mjs': outdent`
							import { register } from ${JSON.stringify(tsxEsmApiPath)};
							register({
								tsconfig: './tsconfig-custom.json',
							});
							await import('./tsx.tsx');
							`,
							'tsx.tsx': outdent`
							console.log(<>hi</>);
							`,
						});

						const { stdout } = await execaNode('register.mjs', [], {
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
						});
						expect(stdout).toBe('[ null, null, \'hi\' ]');
					});

					test('custom path - invalid', async () => {
						await using fixture = await createFixture({
							'package.json': createPackageJson({ type: 'module' }),
							'register.mjs': outdent`
							import { register } from ${JSON.stringify(tsxEsmApiPath)};
							register({
								tsconfig: './doesnt-exist',
							});
							await import('./tsx.tsx');
							`,
							'tsx.tsx': outdent`
							console.log(<>hi</>);
							`,
						});

						const { exitCode, stderr } = await execaNode('register.mjs', [], {
							reject: false,
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
						});
						expect(exitCode).toBe(1);
						expect(stderr).toMatch('Cannot resolve tsconfig at path');
					});

					test('falls back to env var', async () => {
						await using fixture = await createFixture({
							'package.json': createPackageJson({ type: 'module' }),
							'tsconfig.json': createTsconfig({
								extends: 'doesnt-exist',
							}),
							'tsconfig-custom.json': createTsconfig({
								compilerOptions: {
									jsxFactory: 'Array',
									jsxFragmentFactory: 'null',
								},
							}),
							'register.mjs': outdent`
							import { register } from ${JSON.stringify(tsxEsmApiPath)};
							register();
							await import('./tsx.tsx');
							`,
							'tsx.tsx': outdent`
							console.log(<>hi</>);
							`,
						});

						const { stdout } = await execaNode('register.mjs', [], {
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
							env: {
								TSX_TSCONFIG_PATH: 'tsconfig-custom.json',
							},
						});
						expect(stdout).toBe('[ null, null, \'hi\' ]');
					});
				});
			});

			describe('tsImport()', () => {
				test('module', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'import.mjs': outdent`
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

						await import('./file.ts').catch((error) => {
							console.log('Fails as expected 1');
						});

						const { message } = await tsImport('./file.ts', import.meta.url);
						console.log(message);

						// Loads cts vis CJS namespace even if there are no exports
						await tsImport('./cjs/exports-no.cts', import.meta.url).catch((error) => console.log(error.constructor.name))

						const cts = await tsImport('./cjs/exports-yes.cts', import.meta.url).then(({ cjsReexport, esmSyntax }) => \`\${cjsReexport} \${esmSyntax}\`, err => err.constructor.name);
						console.log(cts);

						const cjs = await tsImport('./cjs/reexport.cjs?query', import.meta.url).then(({ cjsReexport, esmSyntax }) => \`\${cjsReexport} \${esmSyntax}\`, err => err.constructor.name);
						console.log(cjs);

						await tsImport('@a/b.cjs', import.meta.url);

						const { message: message2 } = await tsImport('./file.ts?with-query', import.meta.url);
						console.log(message2);

						// Global not polluted
						await import('./file.ts?nocache').catch((error) => {
							console.log('Fails as expected 2');
						});
						`,
						...tsFiles,
					});

					const { stdout } = await execaNode('./import.mjs', [], {
						cwd: fixture.path,
						nodePath: node.path,
						nodeOptions: [],
					});

					expect(stdout).toMatch(new RegExp([
						'Fails as expected 1',
						String.raw`foo bar json file\.ts\?tsx-namespace=[^\n]+`,
						'cts loaded',
						'cjsReexport esm syntax',
						'cjsReexport esm syntax',
						String.raw`foo bar json file\.ts\?with-query&tsx-namespace=[^\n]+`,
						'Fails as expected 2',
					].join(String.raw`\n`)));
				});

				test('commonjs', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'import.cjs': outdent`
						const { tsImport } = require(${JSON.stringify(tsxEsmApiCjsPath)});

						(async () => {
							await import('./file.ts').catch((error) => {
								console.log('Fails as expected 1');
							});

							const { message } = await tsImport('./file.ts', __filename);
							console.log(message);

							const { message: mtsMessage } = await tsImport('./file.mts', __filename);
							console.log(mtsMessage);

							const { message: message2 } = await tsImport('./file.ts?with-query', __filename);
							console.log(message2);

							const cts = await tsImport('./cjs/exports-yes.cts?query', __filename).then(({ cjsReexport, esmSyntax }) => \`\${cjsReexport} \${esmSyntax}\`, err => err.constructor.name);
							console.log(cts);

							const cjs = await tsImport('./cjs/reexport.cjs?query', __filename).then(({ cjsReexport, esmSyntax }) => \`\${cjsReexport} \${esmSyntax}\`, err => err.constructor.name);
							console.log(cjs);

							await tsImport('@a/b.cjs', __filename);

							// Global not polluted
							await import('./file.ts?nocache').catch((error) => {
								console.log('Fails as expected 2');
							});
						})();
						`,
						'file.mts': 'export const message = "foo bar"',
						...tsFiles,
					});

					const { stdout } = await execaNode(fixture.getPath('import.cjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});

					expect(stdout).toMatch(new RegExp([
						'Fails as expected 1',
						String.raw`foo bar json file\.ts\?tsx-namespace=[^\n]+`,
						'foo bar',
						String.raw`foo bar json file\.ts\?with-query&tsx-namespace=[^\n]+`,
						'cjsReexport esm syntax',
						'cjsReexport esm syntax',
						'Fails as expected 2',
					].join(String.raw`\n`)));
				});

				test('requires an ESM dependency from a CommonJS-context .ts under tsImport()', async () => {
					if (!node.supports.requireEsm) {
						return;
					}

					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'commonjs' }),
						'import.mjs': outdent`
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

						const configUrl = new URL('./config.ts', import.meta.url).toString();
						const { value } = await tsImport(configUrl, import.meta.url);
						console.log('value:', value);
						`,
						'config.ts': outdent`
						export { value } from './dep.mjs';
						`,
						'dep.mjs': 'export const value = 1;',
					});

					const { stdout, stderr } = await execaNode(fixture.getPath('import.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});

					expect(stderr).toBe('');
					expect(stdout).toBe('value: 1');
				});

				test('CommonJS .ts and .js inputs expose require.cache and require.extensions', async () => {
					await using fixture = await createFixture({
						// CommonJS package so Node classifies the .ts and .js inputs as CommonJS.
						'package.json': createPackageJson({}),
						// The child needs transformation (enum), so a successful require
						// proves the tsx namespace propagated into child resolution.
						'child.ts': outdent`
						enum Mode {
							Value = 'child-transformed',
						}
						export const childValue: string = Mode.Value;
						`,
						'probe.ts': outdent`
						const child = require('./child.ts');
						export const cacheType = typeof require.cache;
						export const extensionsType = typeof require.extensions;
						export const resolveType = typeof require.resolve;
						export const childValue: string = child.childValue;
						export const filename: string = __filename;
						`,
						'probe.js': outdent`
						const child = require('./child.ts');
						export const cacheType = typeof require.cache;
						export const extensionsType = typeof require.extensions;
						export const resolveType = typeof require.resolve;
						export const childValue = child.childValue;
						export const filename = __filename;
						`,
						'import.mjs': outdent`
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};
						import { pathToFileURL } from 'node:url';

						const commonjsTypeScript = await tsImport(pathToFileURL('./probe.ts').toString(), import.meta.url);
						const commonjs = await tsImport(pathToFileURL('./probe.js').toString(), import.meta.url);
						console.log(JSON.stringify({
							commonjsTypeScript: {
								cacheType: commonjsTypeScript.cacheType,
								extensionsType: commonjsTypeScript.extensionsType,
								resolveType: commonjsTypeScript.resolveType,
								childValue: commonjsTypeScript.childValue,
								filename: commonjsTypeScript.filename,
							},
							commonjs: {
								cacheType: commonjs.cacheType,
								extensionsType: commonjs.extensionsType,
								resolveType: commonjs.resolveType,
								childValue: commonjs.childValue,
								filename: commonjs.filename,
							},
						}));
						`,
					});

					const { stdout } = await execaNode('./import.mjs', [], {
						cwd: fixture.path,
						nodePath: node.path,
						nodeOptions: [],
					});

					const expectedRequireSurface = {
						cacheType: 'object',
						extensionsType: 'object',
						resolveType: 'function',
						childValue: 'child-transformed',
					};
					expect(JSON.parse(stdout)).toEqual({
						commonjsTypeScript: {
							...expectedRequireSurface,
							filename: fixture.getPath('probe.ts'),
						},
						commonjs: {
							...expectedRequireSurface,
							filename: fixture.getPath('probe.js'),
						},
					});
				});

				if (node.supports.moduleRegisterHooksCjsReload) {
					test('commonjs-typescript source from a composed registerHooks hook exposes require.cache and require.extensions', async () => {
						await using fixture = await createFixture({
							'package.json': createPackageJson({}),
							'child.ts': outdent`
							enum Mode {
								Value = 'child-transformed',
							}
							export const childValue: string = Mode.Value;
							`,
							'probe.ts': outdent`
							export const cacheType = typeof require.cache;
							export const extensionsType = typeof require.extensions;
							let childValue: string;
							try {
								childValue = require('./child.ts').childValue;
							} catch {
								childValue = 'child-require-failed';
							}
							export { childValue };
							`,
							'import.mjs': outdent`
							import module from 'node:module';
							import { readFileSync } from 'node:fs';
							import { fileURLToPath, pathToFileURL } from 'node:url';
							import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

							// Registered before tsx, so tsx's load hook delegates to this
							// one, which supplies commonjs-typescript source without a
							// responseURL.
							module.registerHooks({
								load(url, context, nextLoad) {
									const filePath = url.startsWith('file:') ? fileURLToPath(url) : url;
									if (filePath.endsWith('probe.ts')) {
										return {
											format: 'commonjs-typescript',
											source: readFileSync(filePath, 'utf8'),
											shortCircuit: true,
										};
									}
									return nextLoad(url, context);
								},
							});

							const result = await tsImport(pathToFileURL('./probe.ts').toString(), import.meta.url);
							console.log(JSON.stringify({
								cacheType: result.cacheType,
								extensionsType: result.extensionsType,
								childValue: result.childValue,
							}));
							`,
						});

						const { stdout } = await execaNode('./import.mjs', [], {
							cwd: fixture.path,
							nodePath: node.path,
							nodeOptions: [],
						});

						expect(JSON.parse(stdout)).toEqual({
							cacheType: 'object',
							extensionsType: 'object',
							childValue: 'child-transformed',
						});
					});
				}

				test('namespace allows async nested calls without cross contamination', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'import.mjs': outdent`
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};
						tsImport('./file.ts', import.meta.url);
						import('./file.ts').catch(() => console.log('Fails as expected'))
						`,
						'file.ts': 'await import(\'./foo.ts\')',
						'foo.ts': `
						enum Test {
							Foo = 'foo',
						}
						console.log(Test.Foo);
						`,
					});

					const { stdout, stderr } = await execaNode(fixture.getPath('import.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
						reject: false,
					});

					expect(stdout.split('\n').sort()).toEqual(['Fails as expected', 'foo'].sort());
					expect(stderr).toBe('');
				});

				test('onImport & doesnt cache files', async () => {
					await using fixture = await createFixture({
						'package.json': createPackageJson({ type: 'module' }),
						'import.mjs': outdent`
						import { setTimeout } from 'node:timers/promises';
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};
						const dependenciesA = [];
						await tsImport('./file.ts', {
							parentURL: import.meta.url,
							onImport(file) {
								dependenciesA.push(file);
							},
						});

						const dependenciesB = [];
						await tsImport('./file.ts', {
							parentURL: import.meta.url,
							onImport(file) {
								dependenciesB.push(file);
							},
						});

						// wait for async import() to finish
						await setTimeout(100)

						if (JSON.stringify(dependenciesA) !== JSON.stringify(dependenciesB)) {
							console.log({
								dependenciesA,
								dependenciesB,
							});
							process.exitCode = 1
						}
						`,
						'file.ts': 'import "./foo.ts"; import(\'./bar.ts\')',
						'foo.ts': 'console.log(\'foo\' as string)',
						'bar.ts': 'import(\'./foo.ts\')',
					});

					const { stdout } = await execaNode(fixture.getPath('import.mjs'), [], {
						nodePath: node.path,
						nodeOptions: [],
					});
					expect(stdout).toBe('foo\nfoo');
				});

				test('tsconfig disable', async () => {
					await using fixture = await createFixture({
						...tsFiles,
						'package.json': createPackageJson({ type: 'module' }),
						'tsconfig.json': createTsconfig({ extends: 'doesnt-exist' }),
						'import.mjs': outdent`
						import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};

						await tsImport('./file.ts', {
							parentURL: import.meta.url,
							tsconfig: false,
						});
						`,
					});

					await execaNode('import.mjs', [], {
						cwd: fixture.path,
						nodePath: node.path,
						nodeOptions: [],
					});
				});
			});
		} else {
			test('no module.register error', async () => {
				await using fixture = await createFixture({
					'package.json': createPackageJson({ type: 'module' }),
					'register.mjs': outdent`
					import { register } from ${JSON.stringify(tsxEsmApiPath)};

					{
						const unregister = register();

						const { message } = await import('./file?2');
						console.log(message);

						await unregister();
					}
					`,
					...tsFiles,
				});

				const { stderr } = await execaNode(fixture.getPath('register.mjs'), [], {
					nodePath: node.path,
					nodeOptions: [],
					reject: false,
				});
				expect(stderr).toMatch(`This version of Node.js (v${node.version}) does not support module.register(). Please upgrade to Node v18.19 or v20.6 and above.`);
			});
		}
	});
});
