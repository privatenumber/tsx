import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execaNode } from 'execa';
import { createFixture } from 'fs-fixture';

/**
 * Steady-state cost of tsx.require() / .resolve() and a namespaced register()
 * per call, after warmup. Pass tsx checkouts (each with a built dist) to compare
 * against this one; the dist must stay inside its checkout to find dependencies.
 */
const thisCheckout = fileURLToPath(new URL('../..', import.meta.url));
const checkouts = [thisCheckout, ...process.argv.slice(2).map(checkout => path.resolve(checkout))];

const workload = (apiPath: string) => `
	const assert = require('node:assert/strict');
	const tsx = require(${JSON.stringify(apiPath)});
	const api = tsx.register({ namespace: 'bench' });

	const cases = {
		'tsx.require.resolve(builtin)': () => tsx.require.resolve('node:fs', __filename),
		'tsx.require.resolve(relative .ts)': () => tsx.require.resolve('./file', __filename),
		'tsx.require(cached relative .ts)': () => tsx.require('./file', __filename),
		'tsx.require(builtin)': () => tsx.require('node:path', __filename),
		'namespaced resolve(bare)': () => api.resolve('dep', __filename),
		'namespaced require(cached bare)': () => api.require('dep', __filename),
	};

	const iterations = 20_000;
	const samples = 5;
	for (const [name, run] of Object.entries(cases)) {
		let expected;
		try {
			expected = run();
		} catch (error) {
			// Older builds may not support a case (e.g. bare specifiers from the caller)
			console.log(JSON.stringify({ tsx: process.env.TSX_CHECKOUT, case: name, error: error.code ?? error.message }));
			continue;
		}
		for (let index = 0; index < iterations; index += 1) {
			run();
		}
		const microseconds = [];
		for (let sample = 0; sample < samples; sample += 1) {
			let result;
			const start = process.hrtime.bigint();
			for (let index = 0; index < iterations; index += 1) {
				result = run();
			}
			const elapsed = process.hrtime.bigint() - start;
			assert.equal(result, expected);
			microseconds.push(Number(elapsed) / iterations / 1000);
		}
		const median = microseconds.slice().sort((a, b) => a - b)[Math.floor(samples / 2)];
		console.log(JSON.stringify({ tsx: process.env.TSX_CHECKOUT, case: name, median, microseconds }));
	}
`;

await using fixture = await createFixture({
	'file.ts': 'export const value: number = 1;',
	'node_modules/dep/index.js': 'module.exports = {};',
});

console.log(JSON.stringify({ node: process.version }));
for (const checkout of checkouts) {
	const benchPath = fixture.getPath(`bench-${checkouts.indexOf(checkout)}.cjs`);
	await fixture.writeFile(
		path.basename(benchPath),
		workload(path.join(checkout, 'dist/cjs/api/index.cjs')),
	);
	await execaNode(benchPath, {
		nodeOptions: [],
		env: { TSX_CHECKOUT: checkout },
		stdout: 'inherit',
		stderr: 'inherit',
	});
}
