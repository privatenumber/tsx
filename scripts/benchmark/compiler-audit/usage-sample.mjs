/**
 * Bounded public-source pilot of projects that depend on tsx.
 * Never executes sampled project code.
 *
 * Usage:
 *   node usage-sample.mjs collect OUTPUT_DIRECTORY
 *   node usage-sample.mjs hydrate RETAINED_PROJECTS_JSON OUTPUT_JSON
 *   node usage-sample.mjs classify HYDRATED_PROJECTS_JSON OUTPUT_JSON
 *
 * Retained files record blob identities, not third-party file contents.
 * `hydrate` refetches the selected sources by blob SHA for local classification.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import ts from 'typescript';

const query = '"tsx" filename:package.json extension:json';
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const sampleLimit = 20;
const sourcesPerProject = 3;
const maxSourceBytes = 50_000;
const concurrency = 4;

const execFileAsync = promisify(execFile);

const api = async (endpoint, ...options) => {
	const { stdout } = await execFileAsync('gh', ['api', endpoint, ...options], {
		maxBuffer: 256 * 1024 * 1024,
	});
	return JSON.parse(stdout);
};

const gitBlobSha = content => crypto.createHash('sha1')
	.update(`blob ${content.length}\0`)
	.update(content)
	.digest('hex');

const blob = async (repository, sha) => {
	const data = await api(`repos/${repository}/git/blobs/${sha}`);
	const content = Buffer.from(data.content, 'base64');
	assert.equal(gitBlobSha(content), sha, `Blob SHA mismatch in ${repository}`);
	return content.toString('utf8');
};

// Preserves input order while limiting concurrent GitHub requests
const mapLimit = async (items, limit, mapper) => {
	const results = Array.from({ length: items.length });
	let next = 0;
	const run = async () => {
		while (next < items.length) {
			const index = next;
			next += 1;
			results[index] = await mapper(items[index]);
		}
	};
	await Promise.all(Array.from({ length: limit }, run));
	return results;
};

// Network and parse failures are recorded per row; SHA mismatches stay fatal
const recordFailure = (error) => {
	if (error instanceof assert.AssertionError) {
		throw error;
	}
	return error.name;
};

const without = (row, key) => {
	const { [key]: _omitted, ...rest } = row;
	return rest;
};

const writeJson = (file, value) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

const compare = (a, b) => (a < b ? -1 : (a > b ? 1 : 0));

const toCandidate = async (item) => {
	if (path.posix.basename(item.path) !== 'package.json') {
		return {
			...item,
			excluded: 'not an exact package.json',
		};
	}
	try {
		const manifestText = await blob(item.repository, item.sha);
		const manifest = JSON.parse(manifestText);
		const fields = dependencyFields.filter(key => Object.hasOwn(manifest[key] ?? {}, 'tsx'));
		return {
			...item,
			manifestText,
			dependencyFields: fields,
			...(fields.length === 0 && { excluded: 'no tsx dependency key' }),
		};
	} catch (error) {
		return {
			...item,
			excluded: `manifest unavailable: ${recordFailure(error)}`,
		};
	}
};

const findScope = (entries, sourcePath) => {
	const { dirname } = path.posix;
	for (let directory = dirname(sourcePath); ; directory = dirname(directory)) {
		const scopePath = path.posix.join(directory, 'package.json');
		if (entries.has(scopePath)) {
			return scopePath;
		}
		if (directory === '.') {
			return null;
		}
	}
};

const selectSources = (row, entries, scripts) => {
	const parent = path.posix.dirname(row.path);
	const root = parent === '.' ? '' : `${parent}/`;
	const references = new Set(
		Object.values(scripts).flatMap(command => (command.match(/[\w./-]+\.ts\b/g) ?? [])
			.map(name => path.posix.join(parent, name))),
	);
	const paths = [...entries.values()]
		.filter(entry => entry.path.startsWith(root)
			&& entry.path.endsWith('.ts')
			&& !entry.path.endsWith('.d.ts')
			&& (entry.size ?? 0) <= maxSourceBytes)
		.map(entry => entry.path)
		.sort((a, b) => (Number(references.has(b)) - Number(references.has(a))) || compare(a, b));
	return {
		paths: paths.slice(0, sourcesPerProject),
		references,
	};
};

const inspect = async (row) => {
	const { repository } = row;
	const commit = row.url.split('/blob/')[1].split('/')[0];
	const result = {
		...row,
		commit,
	};
	try {
		const manifest = JSON.parse(row.manifestText);
		result.packageType = manifest.type ?? 'absent';
		const scripts = Object.fromEntries(Object.entries(manifest.scripts ?? {})
			.filter(([, command]) => /(?:^|[\s;&|])tsx(?:\s|$)/.test(command)));
		result.tsxScripts = scripts;

		const tree = await api(`repos/${repository}/git/trees/${commit}?recursive=1`);
		result.treeTruncated = tree.truncated;
		const entries = new Map(tree.tree
			.filter(entry => entry.type === 'blob')
			.map(entry => [entry.path, entry]));
		const { paths, references } = selectSources(row, entries, scripts);

		const manifestTypes = new Map([[row.path, result.packageType]]);
		const scopeManifests = { [row.path]: row.sha };
		result.sources = [];
		for (const sourcePath of paths) {
			const scope = findScope(entries, sourcePath);
			if (scope && !manifestTypes.has(scope)) {
				const { sha } = entries.get(scope);
				manifestTypes.set(scope, JSON.parse(await blob(repository, sha)).type ?? 'absent');
				scopeManifests[scope] = sha;
			}
			result.sources.push({
				path: sourcePath,
				sha: entries.get(sourcePath).sha,
				scriptReferenced: references.has(sourcePath),
				scope,
				scopeType: scope ? manifestTypes.get(scope) : 'absent',
			});
		}
		result.scopeManifests = scopeManifests;
	} catch (error) {
		result.inspectionError = recordFailure(error);
	}
	return result;
};

const collect = async (output) => {
	await fs.mkdir(output, { recursive: false });
	const search = await api('search/code', '-X', 'GET', '-f', `q=${query}`, '-f', 'per_page=100');
	const items = search.items
		.filter(row => !row.repository.private)
		.map(row => ({
			repository: row.repository.full_name,
			path: row.path,
			sha: row.sha,
			url: row.html_url,
		}));
	await writeJson(path.join(output, 'search.json'), {
		query,
		total_count: search.total_count,
		incomplete_results: search.incomplete_results,
		items,
	});

	const candidates = await mapLimit(items, concurrency, toCandidate);
	const seen = new Set();
	const selected = [];
	for (const row of candidates) {
		if (row.excluded) {
			continue;
		}
		if (seen.has(row.repository)) {
			row.excluded = 'duplicate repository';
		} else if (selected.length === sampleLimit) {
			row.excluded = 'pilot limit';
		} else {
			seen.add(row.repository);
			selected.push(row);
		}
	}
	await writeJson(path.join(output, 'candidates.json'), candidates.map(row => without(row, 'manifestText')));

	const projects = await mapLimit(selected, concurrency, inspect);
	await writeJson(path.join(output, 'projects.json'), projects.map(row => without(row, 'manifestText')));
	process.stdout.write(`${JSON.stringify({
		searchHits: items.length,
		selected: selected.length,
		inspectionErrors: projects.filter(row => row.inspectionError).length,
	})}\n`);
};

const hydrate = async (inputFile, outputFile) => {
	const projects = JSON.parse(await fs.readFile(inputFile, 'utf8'));
	const sources = projects.flatMap(project => (project.sources ?? []).map(source => ({
		project,
		source,
	})));
	await mapLimit(sources, concurrency, async ({ project, source }) => {
		source.text = await blob(project.repository, source.sha);
	});
	await writeJson(outputFile, projects);
};

const hasImportValue = (clause) => {
	if (!clause) {
		return true;
	}
	if (clause.isTypeOnly) {
		return false;
	}
	return Boolean(clause.name || (clause.namedBindings && (
		ts.isNamespaceImport(clause.namedBindings)
		// `import {} from 'x'` is not type-only and can still load `x`
		|| clause.namedBindings.elements.length === 0
		|| clause.namedBindings.elements.some(element => !element.isTypeOnly)
	)));
};

const hasValueSyntax = (statement) => {
	if (ts.isImportDeclaration(statement)) {
		return hasImportValue(statement.importClause);
	}
	if (ts.isExportDeclaration(statement)) {
		if (statement.isTypeOnly) {
			return false;
		}
		return !statement.exportClause || ts.isNamespaceExport(statement.exportClause)
			// `export {} from 'x'` can still load `x`; a bare `export {}` loads nothing
			|| (statement.moduleSpecifier !== undefined && statement.exportClause.elements.length === 0)
			|| statement.exportClause.elements.some(element => !element.isTypeOnly);
	}
	return !ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)
		&& !statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword);
};

const isEsmStatement = (statement) => {
	if (ts.isImportEqualsDeclaration(statement)) {
		return false;
	}
	return ts.isImportDeclaration(statement)
		|| ts.isExportDeclaration(statement)
		|| (ts.isExportAssignment(statement) && !statement.isExportEquals)
		|| statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
};

const classifySource = (source) => {
	const parsed = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true);
	const statements = parsed.statements.filter(statement => isEsmStatement(statement));
	return {
		path: source.path,
		sha: source.sha,
		scope: source.scope,
		scopeType: source.scopeType,
		scriptReferenced: source.scriptReferenced,
		parseDiagnostics: parsed.parseDiagnostics.map(diagnostic => diagnostic.code),
		esmSyntax: statements.length > 0,
		valueEsmSyntax: statements.some(statement => hasValueSyntax(statement)),
		statements: statements.map(statement => ({
			kind: ts.SyntaxKind[statement.kind],
			line: parsed.getLineAndCharacterOfPosition(statement.getStart(parsed)).line + 1,
		})),
	};
};

const classify = async (inputFile, outputFile) => {
	const projects = JSON.parse(await fs.readFile(inputFile, 'utf8'));
	const results = projects.map(project => ({
		repository: project.repository,
		commit: project.commit,
		packagePath: project.path,
		packageType: project.packageType,
		tsxScripts: project.tsxScripts,
		inspectionError: project.inspectionError,
		treeTruncated: project.treeTruncated,
		sources: (project.sources ?? []).map(source => classifySource(source)),
	}));
	await writeJson(outputFile, {
		parser: ts.version,
		results,
	});
};

const commands = {
	collect,
	hydrate,
	classify,
};
const [command, ...parameters] = process.argv.slice(2);
assert(Object.hasOwn(commands, command), 'Usage: node usage-sample.mjs collect|hydrate|classify ...');
await commands[command](...parameters);
