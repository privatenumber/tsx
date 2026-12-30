import Module from 'node:module';
import { register, type NamespacedUnregister } from './register.js';

/**
 * Explicit require so the ESM build doesn't depend on a free `require`
 * binding being injected by the bundler
 */
const nodeRequire = Module.createRequire(import.meta.url);

let api: NamespacedUnregister | undefined;
const tsxRequire = (
	id: string,
	fromFile: string | URL,
) => {
	if (!api) {
		api = register({
			namespace: Date.now().toString(),
		});
	}
	return api.require(id, fromFile);
};

const resolve = (
	id: string,
	fromFile: string | URL,
	options?: { paths?: string[] | undefined },
) => {
	if (!api) {
		api = register({
			namespace: Date.now().toString(),
		});
	}
	return api.resolve(id, fromFile, options);
};
resolve.paths = nodeRequire.resolve.paths;

tsxRequire.resolve = resolve;
tsxRequire.main = nodeRequire.main;
tsxRequire.extensions = nodeRequire.extensions;
tsxRequire.cache = nodeRequire.cache;

export { tsxRequire as require };
