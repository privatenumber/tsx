import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getNamespacedPath } from '../../utils/cjs-namespace-path.js';

// Node's CJS-from-load-hook bridge supplies a reduced require without
// cache/extensions. Rebuild the normal require surface when Node evaluates the
// transformed source itself instead of re-entering Module._load.
// https://github.com/nodejs/node/blob/v26.1.0/lib/internal/modules/esm/translators.js#L110-L186
export const getCjsRequireBanner = (
	filePath: string,
	namespace?: string,
	options?: {
		conditional?: boolean;
		restoreDirectory?: boolean;
	},
) => {
	if (namespace) {
		const query = `?namespace=${encodeURIComponent(namespace)}`;
		const directory = path.dirname(filePath);
		// Use the real parent for cache identity and module.parent/children.
		// Keep Node's require helpers: direct _resolveFilename calls bypass native hooks.
		// Move a plain cache alias just as the CJS extension handler does, so another
		// namespace cannot reuse this evaluated entry on a later tsImport().
		return [
			// The legacy data-URL bridge supplies a URL-derived __dirname.
			`__dirname = ${JSON.stringify(directory)};`,
			'require = (() => {',
			'const M = require("node:module");',
			`const r = M.createRequire(${JSON.stringify(filePath + query)});`,
			`module.filename = ${JSON.stringify(filePath + query)};`,
			`module.path = ${JSON.stringify(getNamespacedPath(directory, namespace))};`,
			`module.paths = M._nodeModulePaths(${JSON.stringify(directory)});`,
			`if (M._cache[${JSON.stringify(filePath)}] === module) {`,
			'M._cache[module.filename] = module;',
			`delete M._cache[${JSON.stringify(filePath)}];`,
			'}',
			'return Object.assign(id => module.require(id), r);',
			'})();',
		].join('');
	}

	const directoryPrefix = options?.restoreDirectory
		? `__dirname = ${JSON.stringify(path.dirname(filePath))};`
		: '';
	const requireSetup = `require = Object.assign(id => module.require(id), require("node:module").createRequire(${JSON.stringify(pathToFileURL(filePath).toString())}));`;
	if (options?.conditional) {
		return `${directoryPrefix}if (globalThis[Symbol.for("tsx:global-cjs-loader-count")] > 0) ${requireSetup}`;
	}
	return `${directoryPrefix}${requireSetup}`;
};
