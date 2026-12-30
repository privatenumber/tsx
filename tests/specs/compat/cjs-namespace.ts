import { pathToFileURL } from 'node:url';
import { execaNode } from 'execa';
import { describe, test, skip } from 'manten';
import { createFixture } from 'fs-fixture';
import { tsxCjsApiPath, tsxEsmApiPath, type NodeApis } from '../../utils/tsx.js';

export const cjsNamespace = (node: NodeApis) => describe('CommonJS namespace compatibility', () => {
	for (const api of ['scoped', 'tsImport']) {
		if (api === 'tsImport' && !node.supports.moduleRegister) {
			continue;
		}

		const run = async (source: string) => {
			await using fixture = await createFixture({
				'config.cts': `
					exports.module = module;
					exports.filename = __filename;
					exports.dirname = __dirname;
					exports.load = () => require('dep');
					exports.child = () => require('./child.cjs');
					exports.alias = () => require('virtual-alias');
					exports.resolve = id => require.resolve(id);
					exports.paths = id => require.resolve.paths(id);
					exports.cache = require.cache;
					exports.extensions = require.extensions;
					exports.main = require.main;
				`,
				'plain.cjs': 'exports.load = () => require("dep");',
				'child.cjs': 'module.exports = { parent: module.parent, module };',
				'node_modules/dep/index.js': 'module.exports = {};',
				'index.mjs': `
					import assert from 'node:assert/strict';
					import Module from 'node:module';
					import path from 'node:path';
					import { fileURLToPath } from 'node:url';
					import { register } from ${JSON.stringify(pathToFileURL(tsxCjsApiPath).href)};
					import { tsImport } from ${JSON.stringify(tsxEsmApiPath)};
					const require = Module.createRequire(import.meta.url);
					let namespace = 0;
					const load = async () => {
						if (${JSON.stringify(api)} === 'scoped') {
							return register({ namespace: 'audit-' + namespace++, tsconfig: false }).require('./config.cts', import.meta.url);
						}
						const imported = await tsImport('./config.cts', { parentURL: import.meta.url, tsconfig: false });
						return imported.default ?? imported;
					};
					${source}
				`,
			});
			const { stdout } = await execaNode(fixture.getPath('index.mjs'), {
				nodePath: node.path,
				nodeOptions: [],
			});
			if (stdout === 'unsupported') {
				skip('module.registerHooks is unavailable');
			}
		};

		for (const before of [true, false]) {
			test(`${api}: exact-match mocks (installed before: ${before})`, () => run(`
				const originalLoad = Module._load;
				const mocked = {};
				// Match Mockery's raw-request lookup before delegating to its saved loader.
				const install = () => {
					const nextLoad = Module._load;
					Module._load = (request, ...args) => request === 'dep' ? mocked : nextLoad(request, ...args);
				};
				if (${before}) install();
				const config = await load();
				if (!${before}) install();
				assert.equal(config.load(), mocked);
				Module._load = originalLoad;
			`));

			test(`${api}: native aliases and require helpers (installed before: ${before})`, () => run(`
				if (!Module.registerHooks) {
					console.log('unsupported');
					process.exit(0);
				}
				const install = () => Module.registerHooks({
					resolve(specifier, context, nextResolve) {
						if (specifier === 'virtual-alias') return { url: 'node:fs', shortCircuit: true };
						return nextResolve(specifier, context);
					},
				});
				if (${before}) install();
				const config = await load();
				if (!${before}) install();
				assert.equal(config.alias(), require('node:fs'));
				// Older Node releases do not run native hooks for require.resolve().
				let resolved;
				try { resolved = require.resolve('virtual-alias'); }
				catch (error) { assert.equal(error.code, 'MODULE_NOT_FOUND'); }
				if (resolved) assert.equal(config.resolve('virtual-alias'), resolved);
				else assert.throws(() => config.resolve('virtual-alias'), { code: 'MODULE_NOT_FOUND' });
				assert.deepEqual(config.paths('dep'), require.resolve.paths('dep'));
				assert.equal(config.paths('node:fs'), null);
				assert.equal(config.cache, require.cache);
				assert.equal(config.extensions, require.extensions);
				assert.equal(config.main, require.main);
			`));
		}

		test(`${api}: isolation survives another tool restoring its loader`, () => run(`
			const plain = require('./plain.cjs').load();
			const originalLoad = Module._load;
			Module._load = (...args) => originalLoad(...args);
			const first = await load();
			const firstChild = first.load();
			assert.notEqual(firstChild, plain, 'first namespace must differ from plain');
			// Match Mockery.disable(): restore the loader captured before tsx registered.
			Module._load = originalLoad;
			const second = await load();
			assert.notEqual(second, first, 'config evaluations must differ');
			assert.notEqual(second.module, first.module, 'config module objects must differ');
			assert.notEqual(second.load(), plain, 'second namespace must differ from plain');
			assert.notEqual(second.load(), firstChild, 'namespaces must differ');
			assert.equal(first.load(), firstChild);
		`));

		test(`${api}: parent identity and filesystem paths`, () => run(`
			const config = await load();
			const child = config.child();
			assert.equal(child.parent, config.module);
			assert.ok(config.module.children.includes(child.module));
			assert.equal(config.filename, fileURLToPath(new URL('./config.cts', import.meta.url)));
			assert.equal(config.dirname, path.dirname(config.filename));
			assert.deepEqual(config.module.paths, Module._nodeModulePaths(config.dirname));
			assert.equal(config.module.path.split('?')[0], config.dirname);
		`));
	}
});
