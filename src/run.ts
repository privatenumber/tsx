import type { StdioOptions } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import spawn from 'cross-spawn';
import { isFeatureSupported, moduleRegister } from './utils/node-features.js';

export const run = (
	argv: string[],
	options?: {
		noCache?: boolean;
		tsconfigPath?: string;
		isolateStdin?: boolean;
	},
) => {
	const environment = { ...process.env };
	const stdio: StdioOptions = [
		options?.isolateStdin ? 'pipe' : 'inherit',
		'inherit', // stdout
		'inherit', // stderr
	];

	// If parent process spawns tsx with ipc, spawn child with ipc
	if (process.send) {
		stdio.push('ipc');
	}

	if (options) {
		if (options.noCache) {
			environment.TSX_DISABLE_CACHE = '1';
		}

		if (options.tsconfigPath) {
			environment.TSX_TSCONFIG_PATH = options.tsconfigPath;
		}
	}

	const shouldPatchRepl = argv.filter(flag => (flag !== '-i' && flag !== '--interactive')).length === 0;

	const child = spawn(
		process.execPath,
		[
			'--require',
			require.resolve('./preflight.cjs'),

			...(
				shouldPatchRepl
					? [
						'--require',
						require.resolve('./patch-repl.cjs'),
					]
					: []
			),

			isFeatureSupported(moduleRegister) ? '--import' : '--loader',
			pathToFileURL(require.resolve('./loader.mjs')).toString(),

			...argv,
		],
		{
			stdio,
			env: environment,
		},
	);

	// Watch consumes the input for restarts. Only EOF goes to the child,
	// including children started after the original pipe has closed.
	const input = child.stdin;
	if (input) {
		if (process.stdin.readableEnded) {
			input.end();
		} else {
			const endInput = () => input.end();
			process.stdin.once('end', endInput);
			input.once('close', () => process.stdin.off('end', endInput));
		}
	}

	return child;
};
