import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createFixtures } from './fixtures.mjs';

const { values } = parseArgs({
	options: {
		'dependency-directory': { type: 'string' },
		'tsx-root': { type: 'string' },
		output: { type: 'string' },
		samples: {
			type: 'string',
			default: '10',
		},
		smoke: {
			type: 'boolean',
			default: false,
		},
	},
});
if (!values['dependency-directory'] || !values.output) {
	throw new Error('Required: --dependency-directory DIRECTORY --output FILE [--tsx-root PACKAGE_ROOT] [--samples 10] [--smoke]');
}
const samples = values.smoke ? 1 : Number(values.samples);
if (!Number.isSafeInteger(samples) || samples < 1 || samples > 1000) { throw new Error('samples must be an integer from 1 to 1000'); }
const dependencyDirectory = path.resolve(values['dependency-directory']);
const requireDependency = createRequire(path.join(dependencyDirectory, 'package.json'));
const tsxRoot = values['tsx-root'] ? path.resolve(values['tsx-root']) : path.dirname(requireDependency.resolve('tsx/package.json'));
const requireTsx = createRequire(path.join(tsxRoot, 'package.json'));
const loader = requireTsx.resolve('tsx');
const cli = requireTsx.resolve('tsx/cli');
const packageJson = JSON.parse(await fs.readFile(path.join(tsxRoot, 'package.json'), 'utf8'));
const esbuildPackage = JSON.parse(await fs.readFile(requireTsx.resolve('esbuild/package.json'), 'utf8'));
const artifactHashes = Object.fromEntries(await Promise.all([loader, cli].map(async file => [
	path.relative(tsxRoot, file),
	crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex'),
])));
const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'strip-startup-'));
const states = ['disabled', 'empty', 'populated'];
const results = [];
const sanitize = text => text.replaceAll(temporaryRoot, '<temporary>').replaceAll(tsxRoot, '<tsx>').replaceAll(dependencyDirectory, '<dependencies>').replaceAll(os.homedir(), '<home>');

const countFiles = async (directory) => {
	const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
		if (error.code === 'ENOENT') { return []; }
		throw error;
	});
	const counts = await Promise.all(entries.map(entry => (entry.isDirectory()
		? countFiles(path.join(directory, entry.name))
		: Number(entry.isFile()))));
	return counts.reduce((total, count) => total + count, 0);
};

const inspectCaches = async (cache, state, benchmark) => {
	const tsxCounts = await Promise.all(['tsx-', 'tsx-cache-'].map(prefix => countFiles(path.join(cache, `${prefix}${process.geteuid ? process.geteuid() : os.userInfo().username}`))));
	const counts = {
		node: await countFiles(path.join(cache, 'node')),
		tsx: tsxCounts.reduce((total, count) => total + count, 0),
	};
	if (state !== 'disabled') {
		assert.ok(counts.node > 0, 'Enabled Node compile cache must contain files');
		if (benchmark.name.startsWith('tsx-')) {
			assert.ok(counts.tsx > 0, 'Enabled tsx transform cache must contain files');
		}
	}
	return counts;
};

const invoke = (args, environment, fixture) => {
	const start = performance.now();
	const child = childProcess.spawnSync(process.execPath, args, {
		cwd: fixture.directory,
		env: environment,
		encoding: 'utf8',
		timeout: 30_000,
		killSignal: 'SIGKILL',
		maxBuffer: 1024 * 1024,
	});
	const milliseconds = performance.now() - start;
	if (child.error || child.signal || child.status !== 0) {
		throw new Error(sanitize(`Child failed: ${child.error?.message ?? child.signal ?? child.status}\n${child.stderr}`));
	}
	assert.equal(child.stdout, fixture.stdout);
	return {
		milliseconds,
		stdout: child.stdout,
		stderr: sanitize(child.stderr),
	};
};

try {
	const fixtures = await createFixtures(temporaryRoot, values.smoke);
	for (const fixture of fixtures) {
		const cases = [
			{
				name: 'node-js',
				args: [path.join(fixture.directory, 'app.mjs')],
			},
			{
				name: 'node-native',
				args: [path.join(fixture.directory, 'app.mts')],
			},
			{
				name: 'tsx-import',
				args: ['--import', pathToFileURL(loader).href, path.join(fixture.directory, 'app.mts')],
			},
			{
				name: 'tsx-cli',
				args: [cli, path.join(fixture.directory, 'app.mts')],
			},
		];
		const combinations = states.flatMap(state => cases.map(benchmark => ({
			state,
			benchmark,
		})));
		for (let sample = 0; sample < samples; sample += 1) {
			for (let position = 0; position < combinations.length; position += 1) {
				const { state, benchmark } = combinations[(position + sample) % combinations.length];
				const cache = await fs.mkdtemp(path.join(temporaryRoot, 'cache-'));
				const environment = { ...process.env };
				// Avoid ambient loaders, flags, and cache controls changing the comparison.
				for (const key of ['NODE_OPTIONS', 'NODE_COMPILE_CACHE', 'NODE_COMPILE_CACHE_PORTABLE', 'NODE_V8_COVERAGE', 'NODE_DISABLE_COMPILE_CACHE', 'TSX_DISABLE_CACHE', 'TSX_TSCONFIG_PATH']) { delete environment[key]; }
				Object.assign(environment, {
					TMPDIR: cache,
					TMP: cache,
					TEMP: cache,
					NODE_COMPILE_CACHE: path.join(cache, 'node'),
				});
				if (state === 'disabled') {
					Object.assign(environment, {
						NODE_DISABLE_COMPILE_CACHE: '1',
						TSX_DISABLE_CACHE: '1',
					});
				}
				let afterSeed;
				if (state === 'populated') {
					invoke(benchmark.args, environment, fixture);
					afterSeed = await inspectCaches(cache, state, benchmark);
				}
				const observation = invoke(benchmark.args, environment, fixture);
				const afterMeasured = await inspectCaches(cache, state, benchmark);
				results.push({
					fixture: fixture.name,
					state,
					case: benchmark.name,
					sample,
					position,
					cacheFiles: {
						afterSeed,
						afterMeasured,
					},
					...observation,
				});
				await fs.rm(cache, {
					recursive: true,
					force: true,
				});
			}
		}
	}
	const report = {
		metadata: {
			node: process.version,
			versions: process.versions,
			platform: process.platform,
			architecture: process.arch,
			cpu: os.cpus()[0]?.model,
			logicalCpus: os.cpus().length,
			tsx: packageJson.version,
			esbuild: esbuildPackage.version,
			artifactHashes,
			loader: path.relative(tsxRoot, loader),
			cli: path.relative(tsxRoot, cli),
			timestamp: new Date().toISOString(),
			samples,
			smoke: values.smoke,
			timeoutMilliseconds: 30_000,
			runner: 'sequential spawnSync wall-clock through process exit',
		},
		fixtures: fixtures.map(({ directory, ...fixture }) => fixture),
		results,
	};
	await fs.writeFile(values.output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
	console.log(`Wrote ${results.length} checked startup samples`);
} finally {
	await fs.rm(temporaryRoot, {
		recursive: true,
		force: true,
	});
}
