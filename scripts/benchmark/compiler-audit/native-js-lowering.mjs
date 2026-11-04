import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import module from 'node:module';
import path from 'node:path';

const [directory, output] = process.argv.slice(2);
assert(directory && output, 'Usage: node native-js-lowering.mjs DEPENDENCIES NEW_OUTPUT_JSON');
const require = module.createRequire(path.resolve(directory, 'package.json'));
const esbuild = require('esbuild');

const results = [];
try {
	for (const [name, source] of [
		['decorator', 'function d(value) { return value; } @d class A { x: number = 1 }; export const result = new A().x;'],
		['accessor', 'class A { accessor y: number = 1 }; export const result = new A().y;'],
	]) {
		const stripped = module.stripTypeScriptTypes(source, { mode: 'strip' });
		let nativeError;
		try {
			await import(`data:text/javascript;base64,${Buffer.from(stripped).toString('base64')}`);
		} catch (error) {
			nativeError = {
				name: error.name,
				message: error.message,
			};
		}
		assert.equal(nativeError?.name, 'SyntaxError');
		const transformed = esbuild.transformSync(source, {
			loader: 'ts',
			format: 'esm',
			target: `node${process.versions.node}`,
			tsconfigRaw: {
				compilerOptions: {
					verbatimModuleSyntax: true,
					useDefineForClassFields: true,
				},
			},
		});
		const compiled = await import(`data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`);
		assert.equal(compiled.result, 1);
		results.push({
			name,
			source,
			stripSucceeded: true,
			nativeError,
			esbuildResult: compiled.result,
		});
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
