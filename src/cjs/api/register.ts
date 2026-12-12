import Module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTsconfigLookup } from '../../utils/tsconfig.js';
import { urlSearchParamsStringify } from '../../utils/url-search-params-stringify.js';
import { fileUrlPrefix } from '../../utils/path-utils.js';
import { activateGlobalCjsLoader } from '../../utils/cjs-loader-state.js';
import type { LoaderState } from './types.js';
import { createExtensions } from './module-extensions.js';
import { createResolveFilename } from './module-resolve-filename/index.js';

const toFilePath = (
	fromFile: string | URL,
) => {
	if (!fromFile) {
		throw new Error('The current file path (__filename or import.meta.url) must be provided in the second argument of tsx.require()');
	}

	if (
		(typeof fromFile === 'string' && fromFile.startsWith(fileUrlPrefix))
		|| fromFile instanceof URL
	) {
		return fileURLToPath(fromFile);
	}

	return fromFile;
};

const resolveContext = (
	id: string,
	fromFile: string | URL,
) => {
	const filePath = toFilePath(fromFile);

	// If id is not a relative path, it doesn't need to be resolved
	if (!id.startsWith('.')) {
		return id;
	}

	return path.resolve(path.dirname(filePath), id);
};

/**
 * Resolution needs a parent module. The ESM build has no CommonJS `module`
 * binding, so build one for the caller's file instead. This also makes bare
 * specifiers and tsconfig paths resolve from the caller rather than from tsx.
 *
 * Cached per caller file: constructing a Module and its lookup paths on every
 * tsx.require() call is measurably slower, and callers pass the same file
 * (__filename / import.meta.url) repeatedly.
 */
const parentModules = new Map<string, Module>();
const getParentModule = (
	fromFile: string | URL,
) => {
	const filePath = toFilePath(fromFile);
	let parent = parentModules.get(filePath);
	if (!parent) {
		parent = new Module(filePath);
		parent.filename = filePath;
		parent.paths = Module._nodeModulePaths(path.dirname(filePath));
		parentModules.set(filePath, parent);
	}
	return parent;
};

type RegisterOptions = {
	namespace?: string;
};

export type Unregister = () => void;

type ScopedRequire = (
	id: string,
	fromFile: string | URL,
) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

type ScopedResolve = (
	id: string,
	fromFile: string | URL,
	resolveOptions?: { paths?: string[] | undefined },
) => string;

export type NamespacedUnregister = Unregister & {
	require: ScopedRequire;
	resolve: ScopedResolve;
	unregister: Unregister;
};

export type Register = {
	(options: RegisterOptions & { namespace: string }): NamespacedUnregister;
	(options?: RegisterOptions): Unregister;
};

export const register: Register = (
	options,
) => {
	const { sourceMapsEnabled } = process;
	const state: LoaderState = {
		enabled: true,
	};

	const tsconfigLookup = createTsconfigLookup(process.env.TSX_TSCONFIG_PATH);

	// register
	process.setSourceMapsEnabled(true);

	const originalResolveFilename = Module._resolveFilename;
	const resolveFilename = createResolveFilename(
		state,
		originalResolveFilename,
		tsconfigLookup,
		options?.namespace,
	);
	Module._resolveFilename = resolveFilename;

	const unregisterExtensions = createExtensions(
		state,
		Module._extensions,
		tsconfigLookup,
		options?.namespace,
	);
	const unregisterGlobalCjsLoader = (
		options?.namespace
			? undefined
			: activateGlobalCjsLoader()
	);

	const unregister = () => {
		if (!state.enabled) {
			return;
		}
		if (sourceMapsEnabled === false) {
			process.setSourceMapsEnabled(false);
		}
		state.enabled = false;

		/**
		 * Only revert the loader hooks if they're unwrapped
		 * by another loader extension
		 */
		if (Module._resolveFilename === resolveFilename) {
			Module._resolveFilename = originalResolveFilename;
		}
		unregisterExtensions();
		unregisterGlobalCjsLoader?.();
	};

	if (options?.namespace) {
		const scopedRequire: ScopedRequire = (id, fromFile) => {
			const resolvedId = resolveContext(id, fromFile);
			const [request, query] = resolvedId.split('?');

			const parameters = new URLSearchParams(query);
			if (options.namespace && !request.startsWith('node:')) {
				parameters.set('namespace', options.namespace);
			}

			return getParentModule(fromFile).require(
				request + urlSearchParamsStringify(parameters),
			);
		};
		unregister.require = scopedRequire;

		const scopedResolve: ScopedResolve = (id, fromFile, resolveOptions) => {
			const resolvedId = resolveContext(id, fromFile);
			const [request, query] = resolvedId.split('?');

			const parameters = new URLSearchParams(query);
			if (options.namespace && !request.startsWith('node:')) {
				parameters.set('namespace', options.namespace);
			}

			return resolveFilename(
				request + urlSearchParamsStringify(parameters),
				getParentModule(fromFile),
				false,
				resolveOptions,
			);
		};
		unregister.resolve = scopedResolve;
		unregister.unregister = unregister;
	}

	return unregister;
};
