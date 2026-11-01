import type { ChildProcess } from 'node:child_process';

export type ChildExit = {
	code: number | null;
	signal: NodeJS.Signals | null;
	error?: Error;
};

export const startChild = (
	spawnChild: () => ChildProcess,
	{ onForceKill, onError }: {
		onForceKill?: (forceKillAfter: number) => void;
		onError?: (error: Error) => void;
	} = {},
) => {
	const child = spawnChild();
	let state: 'running' | 'stopping' | 'exited' = 'running';
	let forceKillTimer: NodeJS.Timeout | undefined;
	// A running child's error must not discard the wait for its actual exit.
	const exited = new Promise<ChildExit>((resolve) => {
		child.once('exit', (code, signal) => {
			state = 'exited';
			clearTimeout(forceKillTimer);
			resolve({
				code,
				signal,
			});
		});
		child.on('error', (error) => {
			if (child.pid === undefined) {
				state = 'exited';
				clearTimeout(forceKillTimer);
				resolve({
					code: null,
					signal: null,
					error,
				});
			}
			onError?.(error);
		});
	});

	return {
		get state() { return state; },
		exited,
		stop: (signal: NodeJS.Signals = 'SIGTERM', forceKillAfter = 5000) => {
			if (state === 'exited') {
				return exited;
			}
			state = 'stopping';
			// Repeated requests can escalate the signal while sharing one deadline.
			child.kill(signal);
			forceKillTimer ??= setTimeout(() => {
				onForceKill?.(forceKillAfter);
				child.kill('SIGKILL');
			}, forceKillAfter);
			return exited;
		},
	};
};
