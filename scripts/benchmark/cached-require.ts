import { execaNode } from 'execa';
import { createFixture } from 'fs-fixture';

// Run the workload in a fresh process with no global tsx loader.
await using fixture = await createFixture({
	'parent.cjs': 'exports.load = () => require("dep");',
	'parent.cts': 'exports.load = () => require("dep");',
	'empty.cts': 'module.exports = {};',
	'node_modules/dep/index.js': 'module.exports = {};',
	'index.mjs': `
		import assert from 'node:assert/strict';
		import { createRequire } from 'node:module';
		import { tsImport } from ${JSON.stringify(new URL('../../dist/esm/api/index.mjs', import.meta.url).href)};

		const require = createRequire(import.meta.url);
		const plain = require('./parent.cjs');
		const iterations = 20_000;
		const samples = 5;
		let registrations = 0;
		let namespaced;
		console.log(JSON.stringify({ node: process.version, iterations, samples }));
		for (const count of [0, 1, 10, 50, 200]) {
			while (registrations < count) {
				const imported = await tsImport(registrations === 0 ? './parent.cts' : './empty.cts', import.meta.url);
				namespaced ??= imported.default ?? imported;
				registrations += 1;
			}
			if (namespaced) {
				assert.notEqual(plain.load(), namespaced.load());
			}
			for (const [kind, parent] of [['plain', plain], ['namespaced', namespaced]]) {
				if (!parent) {
					continue;
				}
				const expected = parent.load();
				for (let index = 0; index < iterations; index += 1) {
					parent.load();
				}
				const microseconds = [];
				for (let sample = 0; sample < samples; sample += 1) {
					let result;
					const start = process.hrtime.bigint();
					for (let index = 0; index < iterations; index += 1) {
						result = parent.load();
					}
					const elapsed = process.hrtime.bigint() - start;
					assert.equal(result, expected);
					microseconds.push(Number(elapsed) / iterations / 1000);
				}
				const median = microseconds.slice().sort((a, b) => a - b)[Math.floor(samples / 2)];
				console.log(JSON.stringify({ registrations, kind, median, microseconds }));
			}
		}
	`,
});

await execaNode(fixture.getPath('index.mjs'), {
	nodePath: process.argv[2] ?? process.execPath,
	nodeOptions: [],
	stdout: 'inherit',
	stderr: 'inherit',
});
