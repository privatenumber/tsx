import module from 'node:module';
import path from 'node:path';
import url from 'node:url';

export const loadBackend = async (name, directory) => {
	const requireDependency = module.createRequire(path.join(directory, 'package.json'));
	const load = specifier => import(url.pathToFileURL(requireDependency.resolve(specifier)).href);
	if (name === 'esbuild') {
		const backend = await load(name);
		return {
			close: () => backend.stop(),
			transform: (source, fileName, options) => {
				const result = backend.transformSync(source, {
					loader: fileName.endsWith('.tsx') ? 'tsx' : 'ts',
					sourcefile: fileName,
					format: options.module === 'commonjs' ? 'cjs' : 'esm',
					target: options.target,
					sourcemap: 'external',
					keepNames: true,
					tsconfigRaw: { compilerOptions: options },
				});
				return {
					code: result.code,
					map: result.map,
					diagnostics: result.warnings.map(warning => warning.text),
				};
			},
		};
	}
	if (name === 'oxc-transform') {
		const backend = await load(name);
		return {
			close: () => {},
			transform: (source, fileName, options) => {
				const result = backend.transformSync(fileName, source, {
					target: options.target,
					sourcemap: true,
					assumptions: { setPublicClassFields: options.useDefineForClassFields === false },
					typescript: {
						onlyRemoveTypeImports: options.verbatimModuleSyntax ?? false,
						removeClassFieldsWithoutInitializer: options.useDefineForClassFields === false,
					},
					decorator: {
						legacy: options.experimentalDecorators ?? false,
						emitDecoratorMetadata: options.emitDecoratorMetadata ?? false,
					},
					jsx: {
						runtime: 'classic',
						pragma: options.jsxFactory ?? 'React.createElement',
					},
				});
				return {
					code: result.code,
					map: result.map,
					diagnostics: result.errors.map(error => `${error.severity}: ${error.message}`),
				};
			},
		};
	}
	const subpath = name === 'tsc-rs' ? 'unstable/sync' : 'sync';
	const { API } = await load(`${name}/${subpath}`);
	const api = new API({ cwd: directory });
	return {
		close: () => api.close(),
		transform: (source, fileName, options) => {
			// API enums are numeric; passing tsconfig strings directly can panic the server.
			const compilerOptions = {
				...options,
				module: options.module === 'commonjs' ? 1 : 99,
				target: {
					es2015: 2,
					es2022: 9,
					esnext: 99,
				}[options.target],
				jsx: options.jsx ? 2 : undefined,
				sourceMap: true,
				inlineSources: true,
			};
			const result = api.transpileModule(source, {
				fileName,
				compilerOptions,
				reportDiagnostics: true,
			});
			return {
				code: result.outputText,
				map: result.sourceMapText,
				diagnostics: (result.diagnostics ?? []).map(diagnostic => diagnostic.code),
			};
		},
	};
};
