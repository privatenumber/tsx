import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { loadBackend } from './transform.mjs';

const [directory, outputFile] = process.argv.slice(2);
assert(directory && outputFile, 'Usage: node swc-banner.mjs DEPENDENCIES OUTPUT');
const binding = 'define_import_meta_default';
const meta = { url: 'file:///audit/entry.ts?audit=1' };
const probes = [
	{
		name: 'identity',
		source: 'globalThis.audit = import.meta === import.meta;',
		expected: true,
	},
	{
		name: 'mutation',
		source: 'const meta = import.meta; meta.audit = 3; globalThis.audit = import.meta.audit;',
		expected: 3,
	},
	{
		name: 'existing-shadowing-test',
		source: `const ${binding} = { url: 'shadowed' }; export const url = import.meta.url; export const local = ${binding}.url;`,
		expected: {
			url: meta.url,
			local: 'shadowed',
		},
	},
	{
		name: 'nested-parameter',
		source: `globalThis.audit = ((${binding}) => [${binding}.url, import.meta.url])({ url: 'shadowed' });`,
		expected: ['shadowed', meta.url],
	},
	{
		name: 'existing-free-reference',
		source: `globalThis.audit = [${binding}.url, import.meta.url];`,
		expected: ['external', meta.url],
	},
];
const results = [];
for (const name of ['esbuild', '@swc/core']) {
	const backend = await loadBackend(name, path.resolve(directory));
	try {
		for (const probe of probes) {
			const row = {
				backend: name,
				...probe,
			};
			try {
				const result = backend.transform(probe.source, '/audit/entry.ts', {
					module: 'commonjs',
					target: 'es2022',
					importMeta: meta,
					importMetaBinding: binding,
				});
				row.code = result.code;
				row.map = result.map;
				const declaration = name === '@swc/core' ? `const ${binding}=${JSON.stringify(meta)};` : '';
				row.wrapped = `__filename='/audit/entry.ts';(()=>{${declaration}\n${result.code}\n})()`;
				const context = vm.createContext({
					exports: {},
					[binding]: { url: 'external' },
				});
				context.module = { exports: context.exports };
				vm.runInContext(row.wrapped, context, { timeout: 1000 });
				row.value = structuredClone(probe.name === 'existing-shadowing-test'
					? {
						url: context.module.exports.url,
						local: context.module.exports.local,
					}
					: context.audit);
				assert.deepEqual(row.value, probe.expected);
				row.pass = true;
			} catch (error) {
				row.pass = false;
				row.error = error.message;
			}
			results.push(row);
		}
	} finally {
		backend.close();
	}
}
await fs.writeFile(outputFile, `${JSON.stringify({
	node: process.version,
	results,
}, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(results.map(({
	backend, name, pass, value, error,
}) => ({
	backend,
	name,
	pass,
	value,
	error,
})), null, 2)}\n`);
