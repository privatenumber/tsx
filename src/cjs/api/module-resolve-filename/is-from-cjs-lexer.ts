const cjsPreparseCall = 'at cjsPreparseModuleExports (node:internal';

export const isFromCjsLexer = () => {
	const trace: { stack?: string } = {};
	const { stackTraceLimit } = Error;

	// Formatting more frames would decode their source maps
	Error.stackTraceLimit = 3;
	try {
		Error.captureStackTrace(trace, isFromCjsLexer);
	} finally {
		Error.stackTraceLimit = stackTraceLimit;
	}

	const callerFrames = trace.stack!.split('\n').slice(2);
	return callerFrames.some(frame => frame.includes(cjsPreparseCall));
};
