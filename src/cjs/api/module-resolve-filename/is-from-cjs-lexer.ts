const cjsPreparseCall = 'at cjsPreparseModuleExports (node:internal';

/**
 * Only the two frames above the caller are inspected, so only those are captured.
 *
 * Reading a full stack makes Node format every frame. With source maps enabled,
 * that decodes the source map of each file in the stack and retains it
 */
export const isFromCjsLexer = () => {
	const trace: { stack?: string } = {};
	const { stackTraceLimit } = Error;
	Error.stackTraceLimit = 3;
	Error.captureStackTrace(trace, isFromCjsLexer);
	Error.stackTraceLimit = stackTraceLimit;

	const stack = trace.stack!.split('\n').slice(1);
	return Boolean(
		stack[1]?.includes(cjsPreparseCall)
		|| stack[2]?.includes(cjsPreparseCall),
	);
};
