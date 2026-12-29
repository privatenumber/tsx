const cjsPreparseFunctionName = 'cjsPreparseModuleExports';
const nodeInternalPrefix = 'node:internal';

const isCjsPreparseCallSite = (
	callSite: NodeJS.CallSite | undefined,
) => (
	callSite?.getFunctionName() === cjsPreparseFunctionName
	&& callSite.getFileName()?.startsWith(nodeInternalPrefix) === true
);

const getCallSites = (_error: Error, callSites: NodeJS.CallSite[]) => callSites;

export const isFromCjsLexer = () => {
	const originalPrepareStackTrace = Error.prepareStackTrace;
	const originalStackTraceLimit = Error.stackTraceLimit;
	const stackTarget: { stack?: NodeJS.CallSite[] } = {};

	try {
		// Read structured CallSites directly so Node's source-map formatter never runs
		Error.prepareStackTrace = getCallSites;
		Error.stackTraceLimit = 3;
		Error.captureStackTrace(stackTarget, isFromCjsLexer);
		const { stack } = stackTarget;
		if (!stack) {
			return false;
		}
		return (
			isCjsPreparseCallSite(stack[1])
			|| isCjsPreparseCallSite(stack[2])
		);
	} finally {
		Error.prepareStackTrace = originalPrepareStackTrace;
		Error.stackTraceLimit = originalStackTraceLimit;
	}
};
