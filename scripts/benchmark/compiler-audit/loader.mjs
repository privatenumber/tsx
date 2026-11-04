import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { loadBackend } from './transform.mjs';

const [dependencyDirectory, outputFile] = process.argv.slice(2);
if (!dependencyDirectory || !outputFile) { throw new Error('Usage: node --experimental-vm-modules loader.mjs DEPENDENCY_DIRECTORY OUTPUT_JSON'); }
const directory = path.resolve(dependencyDirectory);
const root = await fs.mkdtemp(path.join(directory, 'loader-'));
const results = [];
for (const name of ['typescript', 'tsrs', 'tsc-rs', 'esbuild', 'oxc-transform']) {
	const backend = await loadBackend(name, directory);
	try {
		for (const format of ['esm', 'cjs']) {
			const options = {
				module: format === 'cjs' ? 'commonjs' : 'esnext',
				target: 'es2022',
				useDefineForClassFields: true,
			};
			for (const extension of ['ts', 'mts', 'cts']) {
				const result = backend.transform('export const value: number = 1;', `entry.${extension}`, options);
				let parses = true;
				let exportsValue = false;
				let runtimeError;
				try {
					const syntax = format === 'cjs'
						? new vm.Script(result.code)
						// The documented invocation requires --experimental-vm-modules.
						// eslint-disable-next-line n/no-unsupported-features/node-builtins
						: new vm.SourceTextModule(result.code);
					parses = Boolean(syntax);
				} catch {
					parses = false;
				}
				try {
					if (format === 'cjs') {
						const context = { exports: {} };
						context.module = { exports: context.exports };
						vm.runInNewContext(result.code, context, { timeout: 1000 });
						exportsValue = context.module.exports.value === 1;
					} else {
						// The documented invocation requires --experimental-vm-modules.
						// eslint-disable-next-line n/no-unsupported-features/node-builtins
						const entry = new vm.SourceTextModule(result.code);
						await entry.link(() => { throw new Error('Unexpected import'); });
						await entry.evaluate({ timeout: 1000 });
						exportsValue = entry.namespace.value === 1;
					}
				} catch (error) {
					runtimeError = error.message;
				}
				results.push({
					name,
					format,
					probe: `extension-${extension}`,
					parses,
					exportsValue,
					runtimeError,
					code: result.code,
				});
			}
			for (const [probe, source] of [
				['dynamic-import', 'export const load = () => import("dep");'],
				['import-meta', 'export const value = import.meta.url;'],
			]) {
				const result = backend.transform(source, 'entry.ts', options);
				results.push({
					name,
					format,
					probe,
					code: result.code,
					diagnostics: result.diagnostics,
				});
			}
			const result = backend.transform('const value: number = 1;\n\nthrow new Error("audit-map");\nexport {};', 'original.ts', options);
			const map = typeof result.map === 'string' ? JSON.parse(result.map) : result.map;
			const fileName = path.join(root, `${name}-${format}.${format === 'cjs' ? 'cjs' : 'mjs'}`);
			await fs.writeFile(fileName, `${result.code}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}\n`);
			const child = childProcess.spawnSync(process.execPath, ['--enable-source-maps', fileName], {
				encoding: 'utf8',
				timeout: 10_000,
			});
			if (child.error || child.signal) { throw new Error(child.error?.message ?? child.signal); }
			results.push({
				name,
				format,
				probe: 'source-map',
				mapsThrowLine: /original\.ts:3:\d+/.test(child.stderr),
				status: child.status,
				stderr: child.stderr.replaceAll(root, '<fixture>'),
			});
		}
	} finally {
		backend.close();
	}
}
await fs.writeFile(outputFile, `${JSON.stringify({ results }, null, 2)}\n`);
console.log(`Wrote ${results.length} loader-boundary observations to ${outputFile}`);
