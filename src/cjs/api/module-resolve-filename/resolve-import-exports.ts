import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { getOptionValue } from 'get-option-value';
import { addonsFlag, conditionsFlag } from 'get-option-value/flags';
import type { PackageJson } from 'type-fest';
import type { NodeError } from '../../../types.js';
import { isFilePath } from '../../../utils/path-utils.js';
import { isFeatureSupported, requireEsm } from '../../../utils/node-features.js';
import type { SimpleResolve } from '../types.js';

type ExportsValue = PackageJson.Exports;

type PackageManifest = {
	packageDirectory: string;
	exports: ExportsValue;
};

const getImportConditions = () => {
	const conditions = new Set<string>([
		'node',
		'import',
		'default',
		...getOptionValue(conditionsFlag),
	]);
	if (getOptionValue(addonsFlag)) {
		conditions.add('node-addons');
	}
	if (process.features.require_module ?? isFeatureSupported(requireEsm)) {
		conditions.add('module-sync');
	}
	return conditions;
};

const importConditions = getImportConditions();

const exactExportTargetNotFoundErrors = new WeakSet<Error>();

export const isExactExportTargetNotFound = (
	error: unknown,
) => error instanceof Error && exactExportTargetNotFoundErrors.has(error);

const parsePackageSpecifier = (request: string) => {
	if (isFilePath(request) || request.startsWith('#')) {
		return;
	}

	const parts = request.split('/');
	const isScoped = request.startsWith('@');
	if (isScoped && parts.length < 2) {
		return;
	}

	const nameLength = isScoped ? 2 : 1;
	const packageName = parts.slice(0, nameLength).join('/');
	const subpath = parts.length > nameLength
		? `./${parts.slice(nameLength).join('/')}`
		: '.';

	return {
		packageName,
		subpath,
	};
};

const readPackageJson = (packageJsonPath: string): PackageJson | undefined => {
	if (!fs.existsSync(packageJsonPath)) {
		return;
	}

	try {
		return JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as PackageJson;
	} catch {
		return undefined;
	}
};

const findSelfReferenceManifest = (
	packageName: string,
	startDirectory: string,
): PackageManifest | undefined => {
	let currentDirectory = startDirectory;
	while (currentDirectory) {
		if (path.basename(currentDirectory) === 'node_modules') {
			return;
		}

		const packageJson = readPackageJson(path.join(currentDirectory, 'package.json'));
		if (packageJson) {
			if (
				packageJson.name === packageName
				&& packageJson.exports !== undefined
				&& packageJson.exports !== null
			) {
				return {
					packageDirectory: currentDirectory,
					exports: packageJson.exports,
				};
			}
			return;
		}

		const parentDirectory = path.dirname(currentDirectory);
		if (parentDirectory === currentDirectory) {
			return;
		}
		currentDirectory = parentDirectory;
	}
};

const getNodeModulePaths = (
	parent: Module.Parent | undefined,
	parentDirectory: string | undefined,
	optionPaths: string[] | undefined,
) => {
	const moduleInternal = Module as unknown as {
		_nodeModulePaths: (from: string) => string[];
	};

	if (Array.isArray(optionPaths)) {
		const searchPaths: string[] = [];
		for (const optionPath of optionPaths) {
			searchPaths.push(...moduleInternal._nodeModulePaths(path.resolve(optionPath)));
		}
		return searchPaths;
	}

	if (parent?.paths?.length) {
		return parent.paths;
	}

	return parentDirectory ? moduleInternal._nodeModulePaths(parentDirectory) : [];
};

const findPackageManifest = (
	packageName: string,
	parent: Module.Parent | undefined,
	optionPaths: string[] | undefined,
): PackageManifest | undefined => {
	const parentDirectory = parent?.filename
		? path.dirname(parent.filename.split('?')[0])
		: parent?.path;

	if (parentDirectory) {
		const selfReference = findSelfReferenceManifest(packageName, parentDirectory);
		if (selfReference) {
			return selfReference;
		}
	}

	for (const nodeModulesDirectory of getNodeModulePaths(parent, parentDirectory, optionPaths)) {
		const packageDirectory = path.join(nodeModulesDirectory, packageName);
		const packageJson = readPackageJson(path.join(packageDirectory, 'package.json'));
		if (
			packageJson?.exports !== undefined
			&& packageJson.exports !== null
		) {
			return {
				packageDirectory,
				exports: packageJson.exports,
			};
		}
	}
};

const resolveObjectTarget = (
	target: Record<string, ExportsValue>,
	patternMatch?: string,
): string | null | undefined => {
	for (const [condition, nestedTarget] of Object.entries(target)) {
		if (!importConditions.has(condition)) {
			continue;
		}
		const resolved = resolveExportTarget(nestedTarget, patternMatch);
		if (resolved !== undefined) {
			return resolved;
		}
	}
};

const resolveArrayTarget = (
	target: ExportsValue[],
	patternMatch?: string,
): string | null | undefined => {
	if (target.length === 0) {
		return null;
	}

	let hasNull = false;
	for (const item of target) {
		const resolved = resolveExportTarget(item, patternMatch);
		if (resolved === null) {
			hasNull = true;
			continue;
		}
		if (resolved !== undefined) {
			return resolved;
		}
	}
	return hasNull ? null : undefined;
};

const resolveExportTarget = (
	target: ExportsValue,
	patternMatch?: string,
): string | null | undefined => {
	if (target === undefined) {
		return;
	}

	if (target === null) {
		return null;
	}

	if (typeof target === 'string') {
		const expanded = patternMatch === undefined
			? target
			: target.replaceAll('*', patternMatch);
		return expanded.startsWith('./') ? expanded : undefined;
	}

	if (Array.isArray(target)) {
		return resolveArrayTarget(target, patternMatch);
	}

	if (typeof target === 'object') {
		return resolveObjectTarget(target as Record<string, ExportsValue>, patternMatch);
	}
};

const patternKeyCompare = (keyA: string, keyB: string) => {
	const baseLengthA = keyA.indexOf('*');
	const baseLengthB = keyB.indexOf('*');
	if (baseLengthA !== baseLengthB) {
		return baseLengthB - baseLengthA;
	}
	return keyB.length - keyA.length;
};

const matchPatternExport = (
	exportsMap: Record<string, ExportsValue>,
	subpath: string,
): string | null | undefined => {
	const patternKeys = Object.keys(exportsMap)
		.filter((key) => {
			const starIndex = key.indexOf('*');
			return starIndex !== -1 && starIndex === key.lastIndexOf('*');
		})
		.sort(patternKeyCompare);

	for (const patternKey of patternKeys) {
		const starIndex = patternKey.indexOf('*');
		const prefix = patternKey.slice(0, starIndex);
		const suffix = patternKey.slice(starIndex + 1);
		if (
			!subpath.startsWith(prefix)
			|| !subpath.endsWith(suffix)
			// Node requires the wildcard '*' to match at least one character.
			|| subpath.length < patternKey.length
		) {
			continue;
		}

		const match = subpath.slice(prefix.length, subpath.length - suffix.length);
		return resolveExportTarget(exportsMap[patternKey], match);
	}
};

const resolveImportConditionTarget = (
	exportsField: ExportsValue,
	subpath: string,
): string | null | undefined => {
	const isSubpathMap = (
		typeof exportsField === 'object'
		&& exportsField !== null
		&& !Array.isArray(exportsField)
		&& Object.keys(exportsField).some(key => key.startsWith('.'))
	);

	const exportsMap = isSubpathMap
		? (exportsField as Record<string, ExportsValue>)
		: { '.': exportsField };

	if (Object.hasOwn(exportsMap, subpath)) {
		return resolveExportTarget(exportsMap[subpath]);
	}

	return matchPatternExport(exportsMap, subpath);
};

export const createImportExportsResolver = (
	nextResolve: SimpleResolve,
	parent: Module.Parent | undefined,
	optionPaths?: string[],
): SimpleResolve => (request) => {
	try {
		return nextResolve(request);
	} catch (error) {
		const nodeError = error as NodeError;
		if (nodeError.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
			throw error;
		}

		const parsed = parsePackageSpecifier(request);
		if (!parsed) {
			throw error;
		}

		const manifest = findPackageManifest(parsed.packageName, parent, optionPaths);
		if (!manifest) {
			throw error;
		}

		const target = resolveImportConditionTarget(manifest.exports, parsed.subpath);
		if (!target) {
			throw error;
		}

		const resolvedTarget = path.resolve(manifest.packageDirectory, target);
		if (
			resolvedTarget !== manifest.packageDirectory
			&& !resolvedTarget.startsWith(`${manifest.packageDirectory}${path.sep}`)
		) {
			throw error;
		}

		// Package exports targets must point to an exact file, never implicit index or extension.
		const targetStats = fs.statSync(resolvedTarget, { throwIfNoEntry: false });
		if (!targetStats?.isFile()) {
			const notFoundError = new Error(`Cannot find module '${resolvedTarget}'`) as NodeError;
			notFoundError.code = 'MODULE_NOT_FOUND';
			exactExportTargetNotFoundErrors.add(notFoundError);
			throw notFoundError;
		}

		return nextResolve(resolvedTarget);
	}
};
