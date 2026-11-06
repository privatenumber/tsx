import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import module from 'node:module';
import path from 'node:path';
import vm from 'node:vm';

const [directory, outputFile] = process.argv.slice(2);
assert(directory && outputFile, 'Usage: node oxc-namespace.mjs DEPENDENCIES OUTPUT');
const requireDependency = module.createRequire(path.resolve(directory, 'package.json'));
const { transformSync } = requireDependency('oxc-transform');
const source = 'namespace N { export let x = 1; export function inc() { x += 1; } } N.inc(); globalThis.result = N.x;';
const options = { target: 'es2022' };
const transformed = transformSync('entry.ts', source, options);
const context = vm.createContext({});
vm.runInContext(transformed.code, context, { timeout: 1000 });
const result = {
	version: requireDependency('oxc-transform/package.json').version,
	node: process.version,
	platform: process.platform,
	architecture: process.arch,
	source,
	options,
	code: transformed.code,
	errors: transformed.errors,
	expected: 2,
	actual: context.result,
};
await fs.writeFile(outputFile, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
