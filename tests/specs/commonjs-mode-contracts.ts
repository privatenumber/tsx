import {
	describe, test, onTestFail, expect,
} from 'manten';
import { execaNode } from 'execa';
import { createFixture } from 'fs-fixture';
import { outdent } from 'outdent';
import type { NodeApis } from '../utils/tsx.js';
import {
	createPackageJson,
	createTsconfig,
} from '../fixtures.js';

const commonJsModes = [
	{
		label: 'omitted type',
		packageJson: {},
	},
	{
		label: 'explicit commonjs',
		packageJson: { type: 'commonjs' as const },
	},
] as const;

export const commonJsModeContracts = (node: NodeApis) => describe('CommonJS mode contracts', () => {
	test('omitted type and explicit commonjs share the same package main/exports resolution behavior', async () => {
		for (const { label, packageJson } of commonJsModes) {
			await using fixture = await createFixture({
				'package.json': createPackageJson(packageJson),
				'index.js': `
					import exportsValue from 'pkg-exports';
					import mainValue from 'pkg-main';

					console.log(JSON.stringify({
						exportsValue,
						mainValue,
					}));
					`,
				node_modules: {
					'pkg-exports': {
						'package.json': createPackageJson({
							name: 'pkg-exports',
							exports: './test.ts',
						}),
						'test.ts': 'export default "exports";',
					},
					'pkg-main': {
						'package.json': createPackageJson({
							name: 'pkg-main',
							main: './test.ts',
						}),
						'test.ts': 'export default "main";',
					},
				},
			});

			const result = await node.tsx(['index.js'], fixture.path);
			onTestFail(() => {
				console.log(label, result);
			});

			expect({
				failed: result.failed,
				exitCode: result.exitCode,
				stdout: result.stdout,
				stderr: result.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: '{"exportsValue":"exports","mainValue":"main"}',
				stderr: '',
			});
		}
	});

	test('omitted type and explicit commonjs share the same detected tsconfig behavior', async () => {
		for (const { label, packageJson } of commonJsModes) {
			await using fixture = await createFixture({
				'package.json': createPackageJson(packageJson),
				'tsconfig.json': createTsconfig({
					compilerOptions: {
						baseUrl: '.',
						paths: {
							alias: ['./file.ts'],
						},
					},
				}),
				'index.ts': `
					import { value } from 'alias';

					console.log(value);
					`,
				'file.ts': 'export const value = "resolved";',
			});

			const result = await node.tsx(['index.ts'], fixture.path);
			onTestFail(() => {
				console.log(label, result);
			});

			expect({
				failed: result.failed,
				exitCode: result.exitCode,
				stdout: result.stdout,
				stderr: result.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: 'resolved',
				stderr: '',
			});
		}
	});

	test('omitted type and explicit commonjs share the same explicit allowJs behavior', async () => {
		for (const { label, packageJson } of commonJsModes) {
			await using fixture = await createFixture({
				'package.json': createPackageJson(packageJson),
				'tsconfig-allowJs.json': createTsconfig({
					compilerOptions: {
						allowJs: true,
					},
				}),
				'import-typescript-parent.js': `
					import './import-typescript-child.js';
					`,
				'import-typescript-child.ts': `
					console.log('imported');
					`,
			});

			const result = await node.tsx(
				['--tsconfig', 'tsconfig-allowJs.json', 'import-typescript-parent.js'],
				fixture.path,
			);
			onTestFail(() => {
				console.log(label, result);
			});

			expect({
				failed: result.failed,
				exitCode: result.exitCode,
				stdout: result.stdout,
				stderr: result.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: 'imported',
				stderr: '',
			});
		}
	});

	// Regression guard for two closed bugs that lacked paired tests:
	// - https://github.com/privatenumber/tsx/issues/694 -- Node 23.6+ classified
	//   .ts entrypoints as ESM in CJS-shaped packages, breaking __dirname and
	//   __filename ("not defined in ES module scope").
	// - https://github.com/privatenumber/tsx/issues/726 -- v4.20 returned undefined
	//   for require.cache; reverted in v4.20.3 without a paired test.
	test('CJS-classified .ts entrypoint exposes __dirname, __filename, and require.cache', async () => {
		for (const { label, packageJson } of commonJsModes) {
			await using fixture = await createFixture({
				'package.json': createPackageJson(packageJson),
				'index.ts': outdent`
					require('./dep.cjs');
					console.log(JSON.stringify({
						dirname: __dirname,
						filename: __filename,
						requireCacheType: typeof require.cache,
						requireCacheHasKeys: Object.keys(require.cache).length > 0,
					}));
				`,
				'dep.cjs': 'module.exports = { loaded: true };',
			});

			const result = await node.tsx(['index.ts'], fixture.path);
			onTestFail(() => {
				console.log(label, result);
			});

			expect({
				failed: result.failed,
				exitCode: result.exitCode,
				stderr: result.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stderr: '',
			});
			expect(JSON.parse(result.stdout)).toEqual({
				dirname: fixture.path,
				filename: fixture.getPath('index.ts'),
				requireCacheType: 'object',
				requireCacheHasKeys: true,
			});
		}
	});

	// tsx is intentionally more lenient than Node for ambiguous-`type` and
	// explicit `"commonjs"` packages: a `.js`/`.ts` file that mixes ESM
	// `import`/`export` syntax with explicit `require()` calls still runs,
	// because tsx classifies the file as CJS and esbuild rewrites the ESM
	// imports while leaving `require` intact. Plain Node would refuse the
	// same file with `ReferenceError: require is not defined in ES module
	// scope`. Any "match Node's syntax detection" refactor of the classifier
	// must keep these passing or be split behind a feature flag.
	describe('lenient ESM in CommonJS-classified files', () => {
		// Hybrid `import` + bare `require()` in a TypeScript file. The naive
		// failure mode is detection promoting the file to "module", which
		// drops `require` from scope.
		test('hybrid import and require() in .ts runs', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'entry.ts': `
						import { posix } from 'node:path';

						const config = require('./config.json');

						console.log(JSON.stringify({
							joined: posix.join('/', 'foo'),
							config,
						}));
						`,
					'config.json': JSON.stringify({ loaded: true }),
				});

				const result = await node.tsx(['entry.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: '{"joined":"/foo","config":{"loaded":true}}',
					stderr: '',
				});
			}
		});

		// TypeScript `import x = require()` interop combined with additional
		// bare `require()` calls. Detection promotion would break the bare
		// `require()` even when the `import =` form is preserved.
		test('TypeScript import = require() interop with bare require() runs', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'entry.ts': `
						import path = require('node:path');

						const config = require('./config.json');

						console.log(JSON.stringify({
							joined: path.posix.join('/', 'foo'),
							config,
						}));
						`,
					'config.json': JSON.stringify({ loaded: true }),
				});

				const result = await node.tsx(['entry.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: '{"joined":"/foo","config":{"loaded":true}}',
					stderr: '',
				});
			}
		});

		// Same hybrid shape, but in a `.js` file with no TypeScript syntax.
		// Detection refactors that key off ESM tokens in plain JS regress
		// here too -- the `.js` extension is not a hint either way without
		// a `"type"` field.
		test('hybrid import and require() in .js runs', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'entry.js': `
						import { posix } from 'node:path';

						const config = require('./config.json');

						console.log(JSON.stringify({
							joined: posix.join('/', 'foo'),
							config,
						}));
						`,
					'config.json': JSON.stringify({ loaded: true }),
				});

				const result = await node.tsx(['entry.js'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: '{"joined":"/foo","config":{"loaded":true}}',
					stderr: '',
				});
			}
		});

		// `export` paired with bare `require()` against a sibling `.cjs`
		// module. Symmetric coverage with the `import` cases above and
		// pins the export-side of the lenient contract.
		test('export with bare require() of a .cjs sibling runs', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'entry.ts': `
						const local = require('./util.cjs');

						export const result = local.value;

						console.log('result:', result);
						`,
					'util.cjs': 'module.exports.value = "from-cjs";',
				});

				const result = await node.tsx(['entry.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: 'result: from-cjs',
					stderr: '',
				});
			}
		});

		test('imports ESM package whose exports only define the import condition', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'index.ts': `
						import { value } from 'import-only';
						import { sub } from 'import-only/subpath';
						import { wild } from 'import-only/wild/card';

						console.log(JSON.stringify({ value, sub, wild }));
						`,
					'main.cjs': `
						console.log(require('./esm.mjs').value);
						`,
					'esm.mjs': `
						export { value } from 'import-only';
						`,
					node_modules: {
						'import-only': {
							'package.json': createPackageJson({
								name: 'import-only',
								type: 'module',
								exports: {
									'.': {
										types: './index.d.ts',
										import: './index.js',
									},
									'./subpath': {
										node: {
											import: './subpath.mjs',
										},
									},
									'./wild/*': {
										import: './wild/*.mjs',
									},
								},
							}),
							'index.js': 'export const value = "ok";',
							'subpath.mjs': 'export const sub = "sub-ok";',
							'wild/card.mjs': 'export const wild = "wild-ok";',
						},
					},
				});

				const tsResult = await node.tsx(['index.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, tsResult);
				});
				expect({
					failed: tsResult.failed,
					exitCode: tsResult.exitCode,
					stdout: tsResult.stdout,
					stderr: tsResult.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: '{"value":"ok","sub":"sub-ok","wild":"wild-ok"}',
					stderr: '',
				});

				const cjsResult = await node.tsx(['main.cjs'], fixture.path);
				onTestFail(() => {
					console.log(label, cjsResult);
				});
				expect({
					failed: cjsResult.failed,
					exitCode: cjsResult.exitCode,
					stdout: cjsResult.stdout,
					stderr: cjsResult.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: 'ok',
					stderr: '',
				});
			}
		});

		test('resolves self-referencing import-only exports and array fallbacks', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': JSON.stringify({
						...packageJson,
						name: 'self-import-only',
						exports: {
							'.': {
								import: './src/index.mjs',
							},
							'./fallback': [
								{ browser: './src/unused.mjs' },
								null,
								{ import: './src/fallback.mjs' },
							],
							'./wild/*': [
								{ browser: './src/browser/*.mjs' },
								{ import: './src/wild/*.mjs' },
							],
						},
					}),
					'src/index.mjs': 'export const root = "self-root";',
					'src/fallback.mjs': 'export const fallback = "array-fallback";',
					'src/wild/entry.mjs': 'export const wild = "self-wild";',
					'consumer.ts': `
						import { root } from 'self-import-only';
						import { fallback } from 'self-import-only/fallback';
						import { wild } from 'self-import-only/wild/entry';

						console.log(JSON.stringify({ root, fallback, wild }));
						`,
				});

				const result = await node.tsx(['consumer.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: '{"root":"self-root","fallback":"array-fallback","wild":"self-wild"}',
					stderr: '',
				});
			}
		});

		test('preserves ERR_PACKAGE_PATH_NOT_EXPORTED for unexported and null-excluded subpaths', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'index.ts': `
						const getErrorCode = (specifier: string) => {
							try {
								require(specifier);
								return 'unexpected-success';
							} catch (error) {
								return (error as NodeJS.ErrnoException).code;
							}
						};

						console.log(JSON.stringify({
							allowed: require('restricted-pkg/allowed/ok').ok,
							unexported: getErrorCode('restricted-pkg/unexported'),
							nullPattern: getErrorCode('restricted-pkg/allowed/internal/secret'),
							nullCondition: getErrorCode('restricted-pkg/blocked'),
							wildcardAllowed: require('wildcard-pkg/public').ok,
							wildcardNull: getErrorCode('wildcard-pkg/internal/secret'),
							wildcardImportAllowed: require('wildcard-import-pkg/public').ok,
							wildcardImportNull: getErrorCode('wildcard-import-pkg/internal/secret'),
						}));
						`,
					node_modules: {
						'restricted-pkg': {
							'package.json': createPackageJson({
								name: 'restricted-pkg',
								type: 'module',
								exports: {
									'./allowed/*': {
										import: './allowed/*.mjs',
									},
									'./allowed/internal/*': null,
									'./blocked': {
										require: null,
										import: null,
										default: './blocked.mjs',
									},
								},
							}),
							'allowed/ok.mjs': 'export const ok = true;',
							'allowed/internal/secret.mjs': 'export const secret = true;',
							'unexported.mjs': 'export const unexported = true;',
							'blocked.mjs': 'export const blocked = true;',
						},
						'wildcard-pkg': {
							'package.json': createPackageJson({
								name: 'wildcard-pkg',
								type: 'module',
								exports: {
									'./*': './src/*.js',
									'./internal/*': null,
								},
							}),
							'src/public.js': 'export const ok = true;',
							'src/internal/secret.js': 'export const secret = true;',
						},
						'wildcard-import-pkg': {
							'package.json': createPackageJson({
								name: 'wildcard-import-pkg',
								type: 'module',
								exports: {
									'./*': {
										import: './src/*.js',
									},
									'./internal/*': null,
								},
							}),
							'src/public.js': 'export const ok = true;',
							'src/internal/secret.js': 'export const secret = true;',
						},
					},
				});

				const result = await node.tsx(['index.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, result);
				});

				expect({
					failed: result.failed,
					exitCode: result.exitCode,
					stdout: result.stdout,
					stderr: result.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: JSON.stringify({
						allowed: true,
						unexported: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
						nullPattern: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
						nullCondition: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
						wildcardAllowed: true,
						wildcardNull: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
						wildcardImportAllowed: true,
						wildcardImportNull: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
					}),
					stderr: '',
				});
			}
		});

		test('resolves import and module-sync fallbacks alongside custom conditions', async () => {
			for (const { label, packageJson } of commonJsModes) {
				await using fixture = await createFixture({
					'package.json': createPackageJson(packageJson),
					'index.ts': `
						const getErrorCode = (specifier: string) => {
							try {
								require(specifier);
								return 'unexpected-success';
							} catch (error) {
								return (error as NodeJS.ErrnoException).code;
							}
						};

						console.log(JSON.stringify({
							root: require('custom-cond-pkg').source,
							sync: require('custom-cond-pkg/sync').source,
							nested: require('custom-cond-pkg/nested').source,
							customOnly: getErrorCode('custom-cond-pkg/custom-only'),
						}));
						`,
					node_modules: {
						'custom-cond-pkg': {
							'package.json': createPackageJson({
								name: 'custom-cond-pkg',
								type: 'module',
								exports: {
									'.': {
										custom: './custom.mjs',
										import: './import.mjs',
									},
									'./sync': {
										custom: {
											import: './custom-sync.mjs',
										},
										'module-sync': './module-sync.mjs',
										import: './import-sync.mjs',
									},
									'./nested': {
										import: {
											custom: './custom-nested.mjs',
											default: './import-default.mjs',
										},
									},
									'./custom-only': {
										custom: './custom-only.mjs',
									},
								},
							}),
							'custom.mjs': 'export const source = "custom";',
							'import.mjs': 'export const source = "import";',
							'custom-sync.mjs': 'export const source = "custom-sync";',
							'module-sync.mjs': 'export const source = "module-sync";',
							'import-sync.mjs': 'export const source = "import-sync";',
							'custom-nested.mjs': 'export const source = "custom-nested";',
							'import-default.mjs': 'export const source = "import-default";',
							'custom-only.mjs': 'export const source = "custom-only";',
						},
					},
				});

				const defaultResult = await node.tsx(['index.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, 'default', defaultResult);
				});

				expect({
					failed: defaultResult.failed,
					exitCode: defaultResult.exitCode,
					stdout: defaultResult.stdout,
					stderr: defaultResult.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: JSON.stringify({
						root: 'import',
						sync: 'module-sync',
						nested: 'import-default',
						customOnly: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
					}),
					stderr: '',
				});

				const customResult = await node.tsx(['--conditions=custom', 'index.ts'], fixture.path);
				onTestFail(() => {
					console.log(label, 'custom', customResult);
				});

				expect({
					failed: customResult.failed,
					exitCode: customResult.exitCode,
					stdout: customResult.stdout,
					stderr: customResult.stderr,
				}).toEqual({
					failed: false,
					exitCode: 0,
					stdout: JSON.stringify({
						root: 'custom',
						sync: 'module-sync',
						nested: 'custom-nested',
						customOnly: 'unexpected-success',
					}),
					stderr: '',
				});
			}
		});

		test('preserves options.paths, custom null conditions, exact export targets, and non-empty wildcards', async () => {
			await using fixture = await createFixture({
				'app/probe.cjs': `
					const { resolve, relative } = require('node:path');

					const results = {};
					for (const id of [
						'p',
						'p/blocked',
						'p/root',
						'p/folder',
						'p/feature',
						'p/features/.js',
						'p/features/x.js',
					]) {
						const options = id === 'p'
							? { paths: [resolve('plugin')] }
							: undefined;

						try {
							results[id] = relative('.', require.resolve(id, options)).replaceAll('\\\\', '/');
						} catch (error) {
							results[id] = error.code;
						}
					}

					console.log(JSON.stringify(results));
				`,
				'app/node_modules/p': {
					'package.json': createPackageJson({
						exports: {
							'.': { import: './app.cjs' },
							'./blocked': {
								import: {
									custom: null,
									default: './app.cjs',
								},
							},
							'./root': { import: './' },
							'./folder': { import: './folder' },
							'./feature': { import: './feature' },
							'./features/*.js': './app.cjs',
						},
					}),
					'app.cjs': 'module.exports = "app";',
					'feature.js': 'module.exports = "feature";',
					'folder/index.js': 'module.exports = "folder";',
				},
				'plugin/node_modules/p': {
					'package.json': createPackageJson({
						exports: { import: './plugin.cjs' },
					}),
					'plugin.cjs': 'module.exports = "plugin";',
				},
			});

			const [nativeCustom, customResult] = await Promise.all([
				execaNode(fixture.getPath('app/probe.cjs'), [], {
					cwd: fixture.path,
					nodePath: node.path,
					nodeOptions: ['--conditions=import', '--conditions=custom'],
					reject: false,
				}),
				node.tsx(['--conditions=custom', 'app/probe.cjs'], fixture.path),
			]);
			onTestFail(() => {
				console.log('custom', {
					nativeCustom,
					customResult,
				});
			});
			expect({
				failed: customResult.failed,
				exitCode: customResult.exitCode,
				stdout: customResult.stdout,
				stderr: customResult.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: JSON.stringify({
					p: 'plugin/node_modules/p/plugin.cjs',
					'p/blocked': 'ERR_PACKAGE_PATH_NOT_EXPORTED',
					'p/root': 'MODULE_NOT_FOUND',
					'p/folder': 'MODULE_NOT_FOUND',
					'p/feature': 'MODULE_NOT_FOUND',
					'p/features/.js': 'ERR_PACKAGE_PATH_NOT_EXPORTED',
					'p/features/x.js': 'app/node_modules/p/app.cjs',
				}),
				stderr: '',
			});
			expect(customResult.stdout).toBe(nativeCustom.stdout);

			const [nativeDefault, defaultResult] = await Promise.all([
				execaNode(fixture.getPath('app/probe.cjs'), [], {
					cwd: fixture.path,
					nodePath: node.path,
					nodeOptions: ['--conditions=import'],
					reject: false,
				}),
				node.tsx(['app/probe.cjs'], fixture.path),
			]);
			onTestFail(() => {
				console.log('default', {
					nativeDefault,
					defaultResult,
				});
			});
			expect({
				failed: defaultResult.failed,
				exitCode: defaultResult.exitCode,
				stdout: defaultResult.stdout,
				stderr: defaultResult.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: JSON.stringify({
					p: 'plugin/node_modules/p/plugin.cjs',
					'p/blocked': 'app/node_modules/p/app.cjs',
					'p/root': 'MODULE_NOT_FOUND',
					'p/folder': 'MODULE_NOT_FOUND',
					'p/feature': 'MODULE_NOT_FOUND',
					'p/features/.js': 'ERR_PACKAGE_PATH_NOT_EXPORTED',
					'p/features/x.js': 'app/node_modules/p/app.cjs',
				}),
				stderr: '',
			});
			expect(defaultResult.stdout).toBe(nativeDefault.stdout);
		});

		test('preserves self-reference scope, node_modules boundary, and exact export misses', async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({
					name: 'p',
					exports: {
						'.': { import: './self.cjs' },
						'./exact': { import: './exact.js' },
						'./missing': { import: './missing.cjs' },
						'./missing/index': './other.cjs',
						'./missing.ts': './other-ts.cjs',
					},
				}),
				'self.cjs': 'module.exports = "self";',
				'exact.js': 'module.exports = "exact-js";',
				'exact.ts': 'module.exports = "exact-ts";',
				'other.cjs': 'module.exports = "other";',
				'other-ts.cjs': 'module.exports = "other-ts";',
				'node_modules/p': {
					'package.json': createPackageJson({
						exports: { import: './installed.cjs' },
					}),
					'installed.cjs': 'module.exports = "installed";',
				},
				'node_modules/dep/caller.cjs': 'module.exports = require.resolve("p");',
				'probe.cjs': `
					const { basename } = require('node:path');
					const results = {
						selfWithDirname: basename(require.resolve('p', { paths: [__dirname] })),
						depCaller: basename(require('./node_modules/dep/caller.cjs')),
					};
					try {
						results.missing = basename(require.resolve('p/missing'));
					} catch (error) {
						results.missing = error.code;
					}
					console.log(JSON.stringify(results));
				`,
				'probe.ts': `
					const { basename } = require('node:path');
					let missing;
					try {
						missing = basename(require.resolve('p/missing'));
					} catch (error: any) {
						missing = error.code;
					}
					console.log(JSON.stringify({
						exact: basename(require.resolve('p/exact')),
						relativeExact: basename(require.resolve('./exact.js')),
						missing,
					}));
				`,
			});

			const [nativeCjs, cjsResult] = await Promise.all([
				execaNode(fixture.getPath('probe.cjs'), [], {
					cwd: fixture.path,
					nodePath: node.path,
					nodeOptions: ['--conditions=import'],
					reject: false,
				}),
				node.tsx(['probe.cjs'], fixture.path),
			]);
			onTestFail(() => {
				console.log('cjs', {
					nativeCjs,
					cjsResult,
				});
			});
			expect({
				failed: cjsResult.failed,
				exitCode: cjsResult.exitCode,
				stdout: cjsResult.stdout,
				stderr: cjsResult.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: JSON.stringify({
					selfWithDirname: 'self.cjs',
					depCaller: 'installed.cjs',
					missing: 'MODULE_NOT_FOUND',
				}),
				stderr: '',
			});
			expect(cjsResult.stdout).toBe(nativeCjs.stdout);

			const tsResult = await node.tsx(['probe.ts'], fixture.path);
			onTestFail(() => {
				console.log('ts', tsResult);
			});
			expect({
				failed: tsResult.failed,
				exitCode: tsResult.exitCode,
				stdout: tsResult.stdout,
				stderr: tsResult.stderr,
			}).toEqual({
				failed: false,
				exitCode: 0,
				stdout: JSON.stringify({
					exact: 'exact.js',
					relativeExact: 'exact.ts',
					missing: 'MODULE_NOT_FOUND',
				}),
				stderr: '',
			});
		});
	});
});
