import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
import { loadBackend } from './transform.mjs';

const [directory, outputFile] = process.argv.slice(2);
assert(directory && outputFile, 'Usage: node --experimental-vm-modules swc-loader.mjs DEPENDENCIES OUTPUT');
const results = [];
for (const name of ['esbuild', '@swc/core']) {
	const backend = await loadBackend(name, path.resolve(directory));
	try {
		for (const format of ['esm', 'cjs']) {
			for (const extension of ['ts', 'mts', 'cts']) {
				const fileName = `/audit/entry.${extension}`;
				const meta = {
					dirname: '/audit',
					filename: fileName,
					url: `${url.pathToFileURL(fileName).href}?audit=1`,
				};
				const commonJsMeta = extension === 'cts' ? {} : meta;
				const expectedMeta = format === 'esm' ? meta : commonJsMeta;
				const cases = [
					{
						name: 'format',
						source: 'export const value: number = 1; globalThis.audit = value;',
						expected: 1,
					},
					{
						name: 'dynamic-import',
						source: 'globalThis.done = import("data:text/javascript,export default 7").then(m => { globalThis.audit = m.default; });',
						expected: 7,
					},
					{
						name: 'meta-object',
						source: 'globalThis.audit = import.meta;',
						expected: expectedMeta,
					},
					{
						name: 'meta-properties',
						source: 'const key = "url"; globalThis.audit = [import.meta.url, import.meta[key], import.meta.filename, import.meta.dirname];',
						expected: [
							expectedMeta.url, expectedMeta.url, expectedMeta.filename, expectedMeta.dirname,
						],
					},
					{
						name: 'meta-identity',
						source: 'globalThis.audit = import.meta === import.meta;',
						expected: true,
					},
					{
						name: 'meta-mutation',
						source: 'const meta = import.meta; meta.audit = 3; globalThis.audit = import.meta.audit;',
						expected: 3,
					},
				];
				for (const probe of cases) {
					const row = {
						backend: name,
						format,
						extension,
						probe: probe.name,
						expected: probe.expected,
					};
					try {
						const transformed = backend.transform(probe.source, fileName, {
							module: format === 'cjs' ? 'commonjs' : 'esnext',
							target: 'es2022',
							importMeta: format === 'cjs' && extension !== 'cts' ? commonJsMeta : undefined,
						});
						row.code = transformed.code;
						row.map = transformed.map;
						row.diagnostics = transformed.diagnostics;
						const context = vm.createContext({ exports: {} });
						context.module = { exports: context.exports };
						const importModuleDynamically = specifier => import(specifier);
						if (format === 'cjs') {
							vm.runInContext(transformed.code, context, {
								timeout: 1000,
								importModuleDynamically,
							});
							if (probe.name === 'format') {
								assert.equal(context.module.exports.value, 1);
							}
						} else {
							// The command requires --experimental-vm-modules.
							// eslint-disable-next-line n/no-unsupported-features/node-builtins
							const entry = new vm.SourceTextModule(transformed.code, {
								context,
								importModuleDynamically,
								initializeImportMeta: object => Object.assign(object, meta),
							});
							await entry.link(() => {
								throw new Error('Unexpected static import');
							});
							await entry.evaluate({ timeout: 1000 });
							if (probe.name === 'format') {
								assert.equal(entry.namespace.value, 1);
							}
						}
						await context.done;
						row.value = structuredClone(context.audit);
						assert.deepEqual(row.value, probe.expected);
						row.pass = true;
					} catch (error) {
						row.pass = false;
						row.error = error.message;
					}
					results.push(row);
				}
			}
		}
	} finally {
		backend.close();
	}
}
await fs.writeFile(outputFile, `${JSON.stringify({
	node: process.version,
	platform: process.platform,
	architecture: process.arch,
	results,
}, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(results.filter(row => !row.pass).map(({
	backend, format, extension, probe, error,
}) => ({
	backend,
	format,
	extension,
	probe,
	error,
})), null, 2)}\n`);
