import repl, {
	REPL_MODE_STRICT,
	type REPLServer,
	type REPLEval,
} from 'node:repl';
import { transform } from 'esbuild';

// Same rule Node's REPL uses to detect `--use_strict`
const useStrictFlag = process.execArgv.some(
	argument => argument.toLowerCase().replaceAll('_', '-') === '--use-strict',
);

const patchEval = (nodeRepl: REPLServer) => {
	const { eval: defaultEval } = nodeRepl;
	const isStrict = useStrictFlag || nodeRepl.replMode === REPL_MODE_STRICT;

	const preEval: REPLEval = async function (code, context, filename, callback) {
		try {
			const transformed = await transform(
				code,
				{
					sourcefile: filename,
					loader: 'ts',
					tsconfigRaw: {
						compilerOptions: {
							preserveValueImports: true,
							alwaysStrict: isStrict,
						},
					},
					define: {
						require: 'global.require',
					},
				},
			);

			// The directive only exists to make esbuild parse in strict mode; Node's
			// REPL adds its own for strict `replMode`, and keeping it here would make
			// value-less declarations evaluate to "use strict".
			code = isStrict
				? transformed.code.replace(/^"use strict";\n/, '')
				: transformed.code;
		} catch {}

		return defaultEval.call(this, code, context, filename, callback);
	};

	// @ts-expect-error overwriting read-only property
	nodeRepl.eval = preEval;
};

const { start } = repl;
repl.start = function () {
	const nodeRepl = Reflect.apply(start, this, arguments);
	patchEval(nodeRepl);
	return nodeRepl;
};
