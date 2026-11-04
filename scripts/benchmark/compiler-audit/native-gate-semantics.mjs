import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import module from 'node:module';
import path from 'node:path';

const [directory, output, ...extra] = process.argv.slice(2);
assert(directory && output && extra.length === 0, 'Usage: node native-gate-semantics.mjs DEPENDENCIES NEW_OUTPUT_JSON');
const requireDependency = module.createRequire(path.resolve(directory, 'package.json'));
const esbuild = requireDependency('esbuild');
const fixtures = [
	{
		name: 'inherited-setter',
		source: `let calls = 0;
class Base { set value(value: number) { calls += 1; } }
class Child extends Base { value = 2; }
const instance = new Child();
export const result = [calls, Object.hasOwn(instance, 'value')];`,
	},
	{
		name: 'uninitialized-field',
		source: `class Item { value: number; }
export const result = Object.hasOwn(new Item(), 'value');`,
	},
];
const results = [];
try {
	for (const fixture of fixtures) {
		const sourceUrl = `file:///benchmark/${fixture.name}.ts`;
		const stripped = module.stripTypeScriptTypes(fixture.source, {
			mode: 'strip',
			sourceUrl,
		});
		const native = await import(`data:text/javascript;base64,${Buffer.from(stripped).toString('base64')}`);
		for (const useDefineForClassFields of [false, true, undefined]) {
			const transformed = esbuild.transformSync(fixture.source, {
				loader: 'ts',
				format: 'esm',
				target: `node${process.versions.node}`,
				keepNames: true,
				tsconfigRaw: {
					compilerOptions: {
						verbatimModuleSyntax: true,
						useDefineForClassFields,
					},
				},
			});
			const compiled = await import(`data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`);
			results.push({
				fixture: fixture.name,
				source: fixture.source,
				useDefineForClassFields: useDefineForClassFields ?? 'unset',
				native: native.result,
				esbuild: compiled.result,
				equivalent: JSON.stringify(native.result) === JSON.stringify(compiled.result),
			});
		}
	}
	await fs.writeFile(output, `${JSON.stringify({
		node: process.version,
		amaro: process.versions.amaro,
		esbuild: esbuild.version,
		results,
	}, null, 2)}\n`, { flag: 'wx' });
} finally {
	esbuild.stop();
}
