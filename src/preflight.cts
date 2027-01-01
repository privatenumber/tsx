import { constants as osConstants } from 'node:os';
import { isMainThread } from 'node:worker_threads';
import { connectingToServer } from './utils/ipc/client.js';
import './suppress-warnings.cjs';

type BaseEventListener = () => void;

const bindHiddenSignalsHandler = (
	signals: NodeJS.Signals[],
	handler: NodeJS.SignalsListener,
) => {
	type RelaySignals = typeof signals[number];

	const hiddenHandlers = new Map<RelaySignals, NodeJS.SignalsListener>();
	for (const signal of signals) {
		const hiddenHandler = (receivedSignal: NodeJS.Signals) => {
			handler(receivedSignal);

			/**
			 * Since we're setting a custom signal handler, we need to emulate the
			 * default behavior when there are no other handlers set
			 */
			if (process.listenerCount(signal) === 0) {
				// eslint-disable-next-line n/no-process-exit
				process.exit(128 + osConstants.signals[signal]);
			}
		};

		// Prepend so this runs before user handlers.
		process.prependListener(signal, hiddenHandler);
		hiddenHandlers.set(signal, hiddenHandler);
	}

	/**
	 * Hide relaySignal from process.listeners() and process.listenerCount()
	 */
	const { listenerCount, listeners } = process;

	process.listenerCount = function (eventName) {
		let count = Reflect.apply(listenerCount, this, arguments);
		const hiddenHandler = hiddenHandlers.get(eventName as RelaySignals);
		const listener = arguments[1] as unknown;
		const isAggregateCount = (
			listenerCount.length === 1
			|| arguments.length < 2
			|| listener === undefined
			|| listener === null
		);
		if (
			hiddenHandler
			&& (
				isAggregateCount
				|| listener === hiddenHandler
			)
		) {
			const currentListeners: BaseEventListener[] = Reflect.apply(
				listeners,
				this,
				[eventName],
			);
			const hiddenHandlerCount = currentListeners
				.filter(currentListener => currentListener === hiddenHandler)
				.length;
			count -= hiddenHandlerCount;
		}
		return count;
	};

	process.listeners = function (eventName) {
		const result: BaseEventListener[] = Reflect.apply(listeners, this, arguments);
		if (signals.includes(eventName as RelaySignals)) {
			return result.filter(
				listener => listener !== hiddenHandlers.get(eventName as RelaySignals),
			);
		}
		return result;
	};
};

const nonReplFlags = new Set([
	'-e',
	'--eval',
	'-p',
	'--print',
	'-c',
	'--check',
	'-v',
	'--version',
	'-h',
	'--help',
	'--run',
	'--v8-options',
]);

/**
 * Whether Node is about to start its own REPL.
 *
 * `--require patch-repl.cjs` must not be loaded for script runs because
 * requiring `node:repl` loads `domain`, which breaks
 * `process.setUncaughtExceptionCaptureCallback`.
 */
const shouldPatchRepl = () => {
	const execArgv = process.execArgv.map(
		argument => argument.toLowerCase().replaceAll('_', '-'),
	);

	if (execArgv.includes('-i') || execArgv.includes('--interactive')) {
		return true;
	}

	// A script (main module) was given
	if (process.argv.length > 1) {
		return false;
	}

	if (execArgv.some(
		argument => nonReplFlags.has(argument)
			|| argument.startsWith('--test')
			|| argument.startsWith('--eval=')
			|| argument.startsWith('--print='),
	)) {
		return false;
	}

	// Without a script, Node only starts the REPL when stdin is a TTY
	return Boolean(process.stdin.isTTY);
};

/**
 * Seems module.register() calls the loader with the same Node arguments
 * which causes this preflight to be loaded in the loader thread
 */
if (isMainThread) {
	/**
	 * Hook require() to transform to CJS
	 *
	 * This needs to be loaded via --require flag so subsequent --require
	 * flags can support TypeScript.
	 *
	 * This is also added in loader.ts for the loader API.
	 * Although it is required twice, it's not executed twice because
	 * it's cached.
	 */
	// eslint-disable-next-line import-x/no-unresolved, @typescript-eslint/no-require-imports
	require('./cjs/index.cjs');

	if (shouldPatchRepl()) {
		// eslint-disable-next-line import-x/no-unresolved, @typescript-eslint/no-require-imports
		require('./patch-repl.cjs');
	}

	(async () => {
		const sendToParent = await connectingToServer;

		if (sendToParent) {
			bindHiddenSignalsHandler(['SIGINT', 'SIGTERM'], (signal: NodeJS.Signals) => {
				sendToParent({
					type: 'signal',
					signal,
				});
			});
		}
	})();
}
