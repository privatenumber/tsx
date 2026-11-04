import module from 'node:module';
import path from 'node:path';
import url from 'node:url';

export const esbuildOptions = (name, policy, fileName) => ({
	loader: policy.extension === 'tsx' ? 'tsx' : 'ts',
	sourcefile: fileName,
	format: policy.format,
	target: `node${process.versions.node}`,
	sourcemap: ['esbuild-full', 'esbuild-map-only', 'gate'].includes(name) ? 'external' : false,
	keepNames: ['esbuild-full', 'esbuild-names-only', 'gate'].includes(name),
	minifyWhitespace: true,
	sourcesContent: false,
	tsconfigRaw: {
		compilerOptions: {
			verbatimModuleSyntax: policy.verbatimModuleSyntax,
			useDefineForClassFields: policy.useDefineForClassFields,
		},
	},
});

export const createBackend = (name, directory, policy) => {
	const requireDependency = module.createRequire(path.join(directory, 'package.json'));
	let esbuild;
	const counters = {
		parserAttempts: 0,
		nativeSuccesses: 0,
		fallbacks: 0,
		bypasses: 0,
		esbuildLoads: 0,
		esbuildTransforms: 0,
	};
	const compile = (source, fileName) => {
		if (!esbuild) {
			esbuild = requireDependency('esbuild');
			counters.esbuildLoads += 1;
		}
		counters.esbuildTransforms += 1;
		const result = esbuild.transformSync(source, esbuildOptions(name, policy, fileName));
		return {
			code: result.code,
			map: result.map,
			warnings: result.warnings,
			branch: name === 'gate' ? 'fallback' : 'esbuild',
		};
	};
	const strip = (source, fileName) => {
		counters.parserAttempts += 1;
		const code = module.stripTypeScriptTypes(source, name === 'node-bare'
			? { mode: 'strip' }
			: {
				mode: 'strip',
				sourceUrl: url.pathToFileURL(fileName).href,
			});
		counters.nativeSuccesses += 1;
		return {
			code,
			map: '',
			warnings: [],
			branch: 'native',
		};
	};
	return {
		counters,
		transform: (source, fileName) => {
			if (name.startsWith('esbuild-')) { return compile(source, fileName); }
			if (name !== 'gate') { return strip(source, fileName); }
			if (policy.esmUnchanged && policy.format === 'esm'
				&& policy.verbatimModuleSyntax && policy.extension !== 'tsx'
				&& policy.useDefineForClassFields !== false) {
				// Catch all stripping failures, not a selected error-code allowlist.
				try {
					return strip(source, fileName);
				} catch {
					counters.fallbacks += 1;
				}
			} else {
				counters.bypasses += 1;
				return {
					...compile(source, fileName),
					branch: 'bypass',
				};
			}
			return compile(source, fileName);
		},
		close: () => esbuild?.stop(),
	};
};
