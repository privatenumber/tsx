import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import module from 'node:module';
import path from 'node:path';

const [dependencyDirectory, outputFile] = process.argv.slice(2);
if (!dependencyDirectory || !outputFile) { throw new Error('Usage: node checker.mjs DEPENDENCY_DIRECTORY OUTPUT_JSON'); }
const directory = path.resolve(dependencyDirectory);
const requireDependency = module.createRequire(path.join(directory, 'package.json'));
const root = await fs.mkdtemp(path.join(directory, 'checker-'));
const cases = [
	{
		name: 'strict-null-off',
		source: 'const value: string = null; export { value };',
		options: { strictNullChecks: false },
	},
	{
		name: 'strict-null-on',
		source: 'const value: string = null; export { value };',
		options: { strictNullChecks: true },
	},
	{
		name: 'index-off',
		source: 'const values: string[] = []; const value: string = values[0]; export { value };',
		options: {
			strict: true,
			noUncheckedIndexedAccess: false,
		},
	},
	{
		name: 'index-on',
		source: 'const values: string[] = []; const value: string = values[0]; export { value };',
		options: {
			strict: true,
			noUncheckedIndexedAccess: true,
		},
	},
	{
		name: 'optional-off',
		source: 'const value: { x?: number } = { x: undefined }; export { value };',
		options: {
			strict: true,
			exactOptionalPropertyTypes: false,
		},
	},
	{
		name: 'optional-on',
		source: 'const value: { x?: number } = { x: undefined }; export { value };',
		options: {
			strict: true,
			exactOptionalPropertyTypes: true,
		},
	},
	{
		name: 'skip-lib-off',
		source: 'export {};',
		files: { 'extra.d.ts': 'interface A { x: string } interface A { x: number }' },
		options: { skipLibCheck: false },
	},
	{
		name: 'skip-lib-on',
		source: 'export {};',
		files: { 'extra.d.ts': 'interface A { x: string } interface A { x: number }' },
		options: { skipLibCheck: true },
	},
	{
		name: 'check-js-off',
		source: '/** @type {number} */ const value = "wrong"; export { value };',
		extension: 'js',
		options: {
			allowJs: true,
			checkJs: false,
		},
	},
	{
		name: 'check-js-on',
		source: '/** @type {number} */ const value = "wrong"; export { value };',
		extension: 'js',
		options: {
			allowJs: true,
			checkJs: true,
		},
	},
	{
		name: 'paths',
		source: 'import { value } from "alias/value"; const result: number = value; export { result };',
		files: { 'src/value.ts': 'export const value = 1;' },
		options: { paths: { 'alias/*': ['./src/*'] } },
	},
	{
		name: 'nodenext-extension',
		source: 'import { value } from "./dep"; export { value };',
		extension: 'mts',
		files: { 'dep.ts': 'export const value = 1;' },
		options: {
			module: 'nodenext',
			moduleResolution: 'nodenext',
		},
	},
	{
		name: 'json',
		source: 'import value from "./data.json"; const result: number = value.x; export { result };',
		files: { 'data.json': '{"x":1}' },
		options: { resolveJsonModule: true },
	},
	{
		name: 'declarations',
		source: 'export const value: number = 1;',
		options: {
			noEmit: false,
			declaration: true,
			emitDeclarationOnly: true,
			isolatedDeclarations: true,
		},
	},
	{
		name: 'declaration-error',
		source: 'export function value() { return Math.random(); }',
		options: {
			noEmit: false,
			declaration: true,
			emitDeclarationOnly: true,
			isolatedDeclarations: true,
		},
	},
	{
		name: 'no-emit-error',
		source: 'export const value: number = "wrong";',
		options: {
			noEmit: false,
			noEmitOnError: true,
		},
	},
	{
		name: 'removed-es5',
		source: 'export const value = 1;',
		options: { target: 'es5' },
	},
	{
		name: 'removed-amd',
		source: 'export const value = 1;',
		options: { module: 'amd' },
	},
];
const compilers = ['typescript', 'tsrs', 'tsc-rs', 'tsc-ts', 'ts70'];
const results = [];
for (const fixture of cases) {
	for (const name of compilers) {
		const fixtureDirectory = path.join(root, fixture.name, name);
		await fs.mkdir(fixtureDirectory, { recursive: true });
		const inputName = `input.${fixture.extension ?? 'ts'}`;
		for (const [file, content] of Object.entries({
			[inputName]: fixture.source,
			...fixture.files,
		})) {
			await fs.mkdir(path.dirname(path.join(fixtureDirectory, file)), { recursive: true });
			await fs.writeFile(path.join(fixtureDirectory, file), content);
		}
		await fs.writeFile(path.join(fixtureDirectory, 'tsconfig.json'), JSON.stringify({
			files: [inputName, ...Object.keys(fixture.files ?? {}).filter(file => file.endsWith('.d.ts'))],
			compilerOptions: {
				target: 'es2022',
				module: 'esnext',
				moduleResolution: 'bundler',
				types: [],
				strict: false,
				noEmit: true,
				outDir: './output',
				...fixture.options,
			},
		}));
		const manifestPath = requireDependency.resolve(`${name}/package.json`);
		const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
		const binaryName = name === 'typescript' || name === 'ts70' ? 'tsc' : name;
		const executable = path.resolve(path.dirname(manifestPath), manifest.bin[binaryName]);
		const result = childProcess.spawnSync(process.execPath, [executable, '-p', fixtureDirectory, '--pretty', 'false', '--singleThreaded'], {
			cwd: fixtureDirectory,
			encoding: 'utf8',
			timeout: 30_000,
		});
		if (result.error || result.signal) { throw new Error(`${name}/${fixture.name}: ${result.error?.message ?? result.signal}`); }
		const output = `${result.stdout}${result.stderr}`.replaceAll(fixtureDirectory, '<project>').trim();
		const emitted = {};
		try {
			for (const file of await fs.readdir(path.join(fixtureDirectory, 'output'))) {
				emitted[file] = await fs.readFile(path.join(fixtureDirectory, 'output', file), 'utf8');
			}
		} catch (error) {
			if (error.code !== 'ENOENT') { throw error; }
		}
		results.push({
			fixture: fixture.name,
			name,
			status: result.status,
			output,
			codes: [...output.matchAll(/error TS(\d+)/g)].map(match => Number(match[1])),
			emitted,
		});
	}
}
await fs.writeFile(outputFile, `${JSON.stringify({
	cases,
	results,
}, null, 2)}\n`);
console.log(`Wrote ${results.length} compiler/configuration observations to ${outputFile}`);
