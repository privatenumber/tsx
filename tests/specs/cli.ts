import { setTimeout } from 'node:timers/promises';
import { on, once } from 'node:events';
import { pathToFileURL } from 'node:url';
import {
	describe, test, onFinish, onTestFail, expect,
} from 'manten';
import { createFixture } from 'fs-fixture';
import packageJson from '../../package.json';
import { ptyShell, isWindows } from '../utils/pty-shell/index.js';
import { tsxPath, type NodeApis } from '../utils/tsx.js';

type Searchable = string | RegExp;

const expectMatchInOrder = (
	subject: string,
	expectedOrder: Searchable[],
) => {
	let remaining = subject;
	for (let i = 0; i < expectedOrder.length; i += 1) {
		const previousElement = i > 0 ? expectedOrder[i - 1] : undefined;
		const currentElement = expectedOrder[i];

		if (typeof currentElement === 'string') {
			const index = remaining.indexOf(currentElement);
			if (index === -1) {
				throw new Error(`Expected ${JSON.stringify(currentElement)} ${previousElement ? `to be after ${JSON.stringify(String(previousElement))}` : ''}`);
			}
			remaining = remaining.slice(index + currentElement.length);
		} else {
			const match = remaining.match(currentElement);
			if (!match) {
				throw new Error(`Expected ${JSON.stringify(currentElement.toString())} ${previousElement ? `to be after ${JSON.stringify(String(previousElement))}` : ''}`);
			}
			remaining = remaining.slice(match.index! + match[0].length);
		}
	}
};

const isProcessAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {}
	return false;
};

const isAbortError = (
	error: unknown,
) => error instanceof Error && error.name === 'AbortError';

const readStdoutNumber = async (
	stdoutStream: NodeJS.ReadableStream,
) => {
	stdoutStream.setEncoding('utf8');
	const [data] = await once(stdoutStream, 'data');
	return Number(data);
};

const waitForSignalRelay = async (
	stdoutStream: NodeJS.ReadableStream,
	signalName: string,
	sendSignal: () => void,
) => {
	stdoutStream.setEncoding('utf8');
	const stdoutChunks: string[] = [];
	const readyMarker = 'READY';
	const relayMarker = `${signalName} PRESS AGAIN`;
	const maxMarkerLength = Math.max(readyMarker.length, relayMarker.length);
	let markerBuffer = '';
	let sentFirstSignal = false;
	let sentSecondSignal = isWindows;
	const getStdout = () => stdoutChunks.join('');
	const appendStdout = (chunk: string) => {
		stdoutChunks.push(chunk);
		const markerSearchBuffer = `${markerBuffer}${chunk}`;
		markerBuffer = markerSearchBuffer.slice(-maxMarkerLength);
		return markerSearchBuffer;
	};

	try {
		for await (const [data] of on(stdoutStream, 'data', {
			close: ['end', 'close'],
			signal: AbortSignal.timeout(10_000),
		})) {
			const markerSearchBuffer = appendStdout(data);

			if (!sentFirstSignal && markerSearchBuffer.includes(readyMarker)) {
				sentFirstSignal = true;
				sendSignal();

				if (sentSecondSignal) {
					return getStdout();
				}
			}

			if (!sentSecondSignal && markerSearchBuffer.includes(relayMarker)) {
				sentSecondSignal = true;
				sendSignal();
				return getStdout();
			}
		}
	} catch (error) {
		if (isAbortError(error)) {
			throw Object.assign(
				new Error(`Timed out waiting for ${signalName} relay`),
				{ stdout: getStdout() },
			);
		}

		throw error;
	}

	throw Object.assign(
		new Error(`Process exited before ${signalName} relay completed`),
		{ stdout: getStdout() },
	);
};

export const cli = (node: NodeApis) => describe('CLI', () => {
	const { tsx } = node;
	test('runs a TypeScript-named symlink to a JavaScript entry with an unknown extension', async () => {
		await using fixture = await createFixture({
			'package.json': '{}',
			'index.txt': 'console.log("706-ok")',
			'index.ts': ({ symlink }) => symlink('./index.txt'),
		});
		const result = await tsx(['index.ts'], fixture.path);
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('706-ok');
		expect(result.stderr).toBe('');
	});

	for (const type of [undefined, 'commonjs', 'module']) {
		test(`runs a TypeScript symlink entry in a ${type ?? 'typeless'} package`, async () => {
			await using fixture = await createFixture({
				'package.json': JSON.stringify({ type }),
				'index.txt': 'const message: string = "706-ts"; console.log(message)',
				'index.ts': ({ symlink }) => symlink('./index.txt'),
			});
			const result = await tsx(['index.ts'], fixture.path);
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toBe('706-ts');
			expect(result.stderr).toBe('');
		});
	}

	test('keeps the realpath package, relative imports and CommonJS identity of a symlink entry', async () => {
		await using fixture = await createFixture({
			'package.json': '{ "type": "module" }',
			'index.ts': ({ symlink }) => symlink('./real/index.txt'),
			'real/package.json': '{ "type": "commonjs" }',
			'real/child.js': 'module.exports = "real-child"',
			'real/index.txt': `
				const child: string = require('./child.js');
				console.log(JSON.stringify({
					filename: __filename,
					child,
					main: require.main === module,
					cached: require.cache[__filename] === module,
					self: require('./index.txt') === module.exports,
				}));
			`,
		});
		const result = await tsx(['index.ts'], fixture.path);
		expect(result.exitCode).toBe(0);
		expect(JSON.parse(result.stdout)).toStrictEqual({
			filename: fixture.getPath('real/index.txt'),
			child: 'real-child',
			main: true,
			cached: true,
			self: true,
		});
		expect(result.stderr).toBe('');
	});

	test('keeps the realpath package and relative imports of an ESM symlink entry', async () => {
		await using fixture = await createFixture({
			'package.json': '{ "type": "commonjs" }',
			'index.ts': ({ symlink }) => symlink('./real/index.txt'),
			'real/package.json': '{ "type": "module" }',
			'real/child.ts': 'export const child = "real-child"',
			'real/index.txt': `
				import { child } from './child.ts';
				const message: string = child;
				console.log(JSON.stringify([import.meta.url, message, typeof require]));
			`,
		});
		const result = await tsx(['index.ts'], fixture.path);
		expect(result.exitCode).toBe(0);
		expect(JSON.parse(result.stdout)).toStrictEqual([
			pathToFileURL(fixture.getPath('real/index.txt')).toString(),
			'real-child',
			'undefined',
		]);
		expect(result.stderr).toBe('');
	});

	for (const flag of ['--preserve-symlinks', '--preserve-symlinks-main']) {
		test(`honors ${flag} for a symlink entry`, async () => {
			await using fixture = await createFixture({
				'package.json': '{ "type": "commonjs" }',
				'index.ts': ({ symlink }) => symlink('./real/index.txt'),
				'child.js': 'module.exports = "link-child"',
				'real/child.js': 'module.exports = "real-child"',
				'real/index.txt': 'console.log(JSON.stringify([__filename, require("./child.js")]))',
			});
			const result = await tsx([flag, 'index.ts'], fixture.path);
			const preserveMain = flag === '--preserve-symlinks-main';
			expect(result.exitCode).toBe(0);
			expect(JSON.parse(result.stdout)).toStrictEqual([
				fixture.getPath(preserveMain ? 'index.ts' : 'real/index.txt'),
				preserveMain ? 'link-child' : 'real-child',
			]);
			expect(result.stderr).toBe('');
		});
	}

	test('does not treat ordinary unknown-extension imports as TypeScript', async () => {
		await using fixture = await createFixture({
			'package.json': '{ "type": "module" }',
			'index.ts': 'import "./dependency.txt"',
			'dependency.txt': 'console.log("must-not-load")',
		});
		const result = await tsx(['index.ts'], fixture.path);
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toBe('');
		expect(result.stderr).toMatch('ERR_UNKNOWN_FILE_EXTENSION');
	});

	describe('argv', async () => {
		const fixture = await createFixture({
			// Unnecessary TS to test syntax
			'log-argv.ts': 'console.log(JSON.stringify(process.argv) as string)',
		});
		onFinish(async () => await fixture.rm());

		describe('version', () => {
			test('shows version', async () => {
				const tsxProcess = await tsx(['--version']);

				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stdout).toBe(`tsx v${packageJson.version}\nnode v${node.version}`);
				expect(tsxProcess.stderr).toBe('');
			});

			test('doesn\'t show version with file', async () => {
				const tsxProcess = await tsx([
					fixture.getPath('log-argv.ts'),
					'--version',
				]);

				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stdout).toMatch('"--version"');
				expect(tsxProcess.stdout).not.toMatch(packageJson.version);
				expect(tsxProcess.stderr).toBe('');
			});
		});

		describe('help', () => {
			test('shows help', async () => {
				const tsxProcess = await tsx(['--help']);

				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stdout).toMatch('Node.js runtime enhanced with esbuild for loading TypeScript & ESM');
				expect(tsxProcess.stdout).toMatch('Usage: node [options] [ script.js ] [arguments]');
				expect(tsxProcess.stderr).toBe('');
			});

			test('doesn\'t show help with file', async () => {
				const tsxProcess = await tsx([
					fixture.getPath('log-argv.ts'),
					'--help',
				]);

				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stdout).toMatch('"--help"');
				expect(tsxProcess.stdout).not.toMatch('tsx');
				expect(tsxProcess.stderr).toBe('');
			});
		});
	});

	describe('eval & print', () => {
		test('TypeScript', async () => {
			const tsxProcess = await tsx([
				'--eval',
				'console.log(require("fs") && module as string)',
			]);

			expect(tsxProcess.exitCode).toBe(0);
			expect(tsxProcess.stdout).toMatch("id: '[eval]'");
			expect(tsxProcess.stderr).toBe('');
		});

		test('--input-type=module is respected', async () => {
			const tsxProcess = await tsx([
				'--input-type=module',
				'--eval',
				'console.log(typeof require)',
			]);

			expect(tsxProcess.exitCode).toBe(0);
			expect(tsxProcess.stdout).toBe('undefined');
			expect(tsxProcess.stderr).toBe('');
		});

		test('--print', async () => {
			const tsxProcess = await tsx([
				'--print',
				'require("fs") && module as string',
			]);

			expect(tsxProcess.exitCode).toBe(0);
			expect(tsxProcess.stdout).toMatch("id: '[eval]'");
			expect(tsxProcess.stderr).toBe('');
		});
	});

	test('doesn\'t load esbuild without --eval or --print', async () => {
		await using fixture = await createFixture({
			'block-esbuild.mjs': `
				export const resolve = (specifier, context, nextResolve) => {
					if (specifier === 'esbuild') {
						throw new Error('Unexpected esbuild load');
					}

					return nextResolve(specifier, context);
				};
				`,
			'index.js': 'console.log("loaded")',
		});

		const tsxProcess = await tsx(['index.js'], {
			cwd: fixture.path,
			nodeOptions: [
				'--no-warnings',
				'--experimental-loader',
				pathToFileURL(fixture.getPath('block-esbuild.mjs')).toString(),
			],
		});

		expect(tsxProcess.exitCode).toBe(0);
		expect(tsxProcess.stdout).toBe('loaded');
		expect(tsxProcess.stderr).toBe('');
	});

	if (
		node.supports.cliTestFlag

		// node --test is broken in v20.0.0
		// https://github.com/nodejs/node/issues/48467
		&& node.version !== '20.0.0'
	) {
		test('Node.js test runner', async () => {
			await using fixture = await createFixture({
				'test.ts': `
				import { test } from 'node:test';
				import assert from 'assert';

				test('some passing test', () => {
					assert.strictEqual(1, 1 as number);
				});
				`,
			});

			const tsxProcess = await tsx(
				[
					'--test',
					...(
						node.supports.testRunnerGlob
							? []
							: ['test.ts']
					),
				],
				fixture.path,
			);

			if (node.supports.testRunnerGlob) {
				expect(tsxProcess.stdout).toMatch(/some passing test( \(.+ms\))?\n/);
			} else {
				expect(tsxProcess.stdout).toMatch('# pass 1\n');
			}
			expect(tsxProcess.exitCode).toBe(0);
		}, 10_000);

		if (node.supports.testRunnerGlob) {
			test('default glob matches separator-prefixed test files only', async () => {
				const testFile = (name: string) => `
				import { test } from 'node:test';
				test('${name}', () => {});
				`;
				await using fixture = await createFixture({
					'foo-test.ts': testFile('dash separated'),
					'foo.test.ts': testFile('dot separated'),
					'foo_test.ts': testFile('underscore separated'),
					'v2test.ts': testFile('no separator'),
				});

				const tsxProcess = await tsx(['--test'], fixture.path);

				expect(tsxProcess.exitCode).toBe(0);
				expect(tsxProcess.stdout).toContain('dash separated');
				expect(tsxProcess.stdout).toContain('dot separated');
				expect(tsxProcess.stdout).toContain('underscore separated');
				expect(tsxProcess.stdout).not.toContain('no separator');
			}, 10_000);
		}

		test('maps test locations', async () => {
			await using fixture = await createFixture({
				'test.ts': `import assert from 'node:assert/strict'
import { test } from 'node:test'

test('source-mapped location', () => {
    assert.ok(false)
})
`,
			});

			const tsxProcess = await tsx([
				'--test',
				'test.ts',
			], fixture.path);

			expect(tsxProcess.exitCode).toBe(1);
			expect(tsxProcess.all!).toContain('test at test.ts:4:1');
			expect(tsxProcess.all!).toContain('assert.ok(false)');
		}, 10_000);

		test('respects disabled test source maps', async () => {
			await using fixture = await createFixture({
				'test.ts': `import assert from 'node:assert/strict'
import { test } from 'node:test'

test('source-mapped location', () => {
    assert.ok(false)
})
`,
			});

			const tsxProcess = await tsx([
				'--test',
				'--no-enable-source-maps',
				'test.ts',
			], fixture.path);

			expect(tsxProcess.exitCode).toBe(1);
			expect(tsxProcess.all!).not.toContain('test at test.ts:4:1');
		}, 10_000);
	}

	describe('Signals', async () => {
		const signals = ['SIGINT', 'SIGTERM'];
		const fixture = await createFixture({
			'propagates-signal.js': 'process.exit(process.argv[2])',

			'catch-signals.js': `
			const signals = ${JSON.stringify(signals)};
			
			for (const name of signals) {
				process.once(name, () => {
					process.once(name, () => {
						process.exit(200);
					});
					console.log(name, 'PRESS AGAIN');
				});
			}
			
			setTimeout(() => {}, 1e5);
			console.log('READY');				
			`,
			'keep-alive.js': `
			setTimeout(() => {}, 1e5);
			console.log('READY');
			`,
			'infinite-loop.js': `
			console.log(process.pid);
			while (true) {}
			`,
			'ignores-signals.js': `
			console.log(process.pid);
			process.on('SIGINT', () => {
				console.log('Refusing SIGINT');
			});
			process.on('SIGTERM', () => {
				console.log('Refusing SIGTERM');
			});
			setTimeout(() => {}, 1e5);
			`,
			'hidden-signals-handler.js': `
			console.log('process.listeners().length = ' + process.listeners('SIGINT').length);
			console.log('process.listenerCount() = ' + process.listenerCount('SIGINT'));
			`,
			'graceful-shutdown-once.js': `
			process.once('SIGINT', async () => {
				console.log('cleanup: started');
				await new Promise(resolve => setTimeout(resolve, 100));
				console.log('cleanup: finished');
				process.exit(42);
			});
			setTimeout(() => {}, 1e5);
			console.log('READY');
			`,
			'hidden-signals-listener-count.js': `
			const { EventEmitter } = require('node:events');
			const handler = () => {};
			const referenceEmitter = new EventEmitter();
			referenceEmitter.on('SIGINT', handler);
			process.on('SIGINT', handler);
			const assertListenerCounts = () => {
				if (process.rawListeners('SIGINT').length < 2) {
					setImmediate(assertListenerCounts);
					return;
				}
				console.log('aggregate = ' + process.listenerCount('SIGINT'));
				console.log('specific = ' + process.listenerCount('SIGINT', handler));
				console.log(
					'invalid matches = '
					+ (process.listenerCount('SIGINT', 'invalid') === referenceEmitter.listenerCount('SIGINT', 'invalid')),
				);
				process.removeAllListeners('SIGINT');
				console.log('after removal = ' + process.listenerCount('SIGINT'));
			};
			assertListenerCounts();
			`,
		});
		onFinish(async () => await fixture.rm());

		await test('Propagates signal', async () => {
			const exitCode = Math.floor(Math.random() * 100);
			const tsxProcess = await tsx([
				fixture.getPath('propagates-signal.js'),
				exitCode.toString(),
			]);
			expect(tsxProcess.exitCode).toBe(exitCode);
		}, 10_000);

		await describe('Relays kill signal', async () => {
			for (const signal of signals) {
				await test(signal, async () => {
					const tsxProcess = tsx([
						fixture.getPath('catch-signals.js'),
					]);

					let stdout = '';
					let tsxProcessResolved: Awaited<typeof tsxProcess> | undefined;

					onTestFail(() => {
						console.log({
							tsxProcessResolved,
							stdout,
						});
					});

					stdout = await waitForSignalRelay(
						tsxProcess.stdout!,
						signal,
						() => tsxProcess.kill(signal, {
							forceKillAfterTimeout: false,
						}),
					);

					tsxProcessResolved = await tsxProcess;

					if (isWindows) {
						/**
						 * Windows doesn't support sending signals to processes.
						 * https://nodejs.org/api/process.html#signal-events
						 *
						 * Sending SIGINT, SIGTERM, and SIGKILL will cause the unconditional termination
						 * of the target process, and afterwards, subprocess will report that the process
						 * was terminated by signal.
						 */
						expect(stdout.trim()).toBe('READY');
					} else {
						expect(tsxProcessResolved.exitCode).toBe(200);
						expectMatchInOrder(stdout, [
							'READY\n',
							`${signal} PRESS AGAIN`,
						]);
					}
				}, {
					timeout: 10_000,
					retry: 3,
				});
			}
		});

		await test('Kills child when unresponsive (infinite loop)', async () => {
			const tsxProcess = tsx([
				fixture.getPath('infinite-loop.js'),
			]);

			const childPid = await readStdoutNumber(tsxProcess.stdout!);

			tsxProcess.kill('SIGINT', {
				forceKillAfterTimeout: false,
			});

			const result = await tsxProcess;

			/**
			 * https://nodejs.org/api/process.html#signal-events
			 * Sending SIGINT, SIGTERM, and SIGKILL will cause the unconditional termination of
			 * the target process, and afterwards, subprocess will report that the process was
			 * terminated by signal.
			 */
			if (process.platform !== 'win32') {
				// This is the exit code I get from testing manually with Node
				expect(result.exitCode).toBe(130);
			}

			// Enforce that child process is killed
			expect(isProcessAlive(childPid!)).toBe(false);
		}, 10_000);

		await test('Doesn\'t kill child when responsive (ignores signal)', async () => {
			const tsxProcess = tsx([
				fixture.getPath('ignores-signals.js'),
			]);

			const childPid = await readStdoutNumber(tsxProcess.stdout!);

			// Send SIGINT to child
			tsxProcess.kill('SIGINT', {
				forceKillAfterTimeout: false,
			});

			await setTimeout(500);

			if (process.platform === 'win32') {
				expect(isProcessAlive(childPid!)).toBe(false);
			} else {
				expect(isProcessAlive(childPid!)).toBe(true);
				process.kill(childPid!, 'SIGKILL');
				// Note: SIGKILLing tsx process will leave the child hanging

				const result = await tsxProcess;

				// This is the exit code I get from testing manually with Node
				expect(result.exitCode).toBe(137);
			}
		}, {
			timeout: 10_000,
			retry: 3,
		});

		await test('Async process.once handler completes graceful shutdown', async () => {
			const tsxProcess = tsx([
				fixture.getPath('graceful-shutdown-once.js'),
			]);

			let stdout = '';
			let tsxProcessResolved: Awaited<typeof tsxProcess> | undefined;

			onTestFail(() => {
				console.log({
					tsxProcessResolved,
					stdout,
				});
			});

			// Accumulate stdout; send a single SIGINT once READY is seen.
			// On Windows this terminates the process unconditionally (no POSIX
			// signal), so cleanup doesn't run there.
			tsxProcess.stdout!.setEncoding('utf8');
			let sentSignal = false;
			try {
				for await (const [chunk] of on(tsxProcess.stdout!, 'data', {
					close: ['end', 'close'],
					signal: AbortSignal.timeout(10_000),
				})) {
					stdout += chunk;
					if (!sentSignal && stdout.includes('READY')) {
						sentSignal = true;
						tsxProcess.kill('SIGINT', {
							forceKillAfterTimeout: false,
						});
					}
				}
			} catch (error) {
				if (!isAbortError(error)) {
					throw error;
				}
			}

			tsxProcessResolved = await tsxProcess;

			if (isWindows) {
				expect(stdout.trim()).toBe('READY');
			} else {
				expect(tsxProcessResolved.exitCode).toBe(42);
				expectMatchInOrder(stdout, [
					'cleanup: started',
					'cleanup: finished',
				]);
			}
		}, {
			timeout: 10_000,
			retry: 3,
		});

		await test('Relay signal handlers are properly hidden', async () => {
			const tsxProcess = tsx([
				fixture.getPath('hidden-signals-handler.js'),
			]);

			const result = await tsxProcess;

			expect(result.stdout).toBe('process.listeners().length = 0\nprocess.listenerCount() = 0');
			expect(result.exitCode).toBe(0);
		});

		await test('Relay signal handler does not affect listenerCount overload', async () => {
			const tsxProcess = tsx([
				fixture.getPath('hidden-signals-listener-count.js'),
			]);

			const result = await tsxProcess;

			expect(result.stdout).toBe('aggregate = 1\nspecific = 1\ninvalid matches = true\nafter removal = 0');
			expect(result.exitCode).toBe(0);
		});

		await describe('Ctrl + C', async () => {
			const CtrlC = '\u0003';
			const ctrlCExitCodePattern = isWindows
				? /EXIT_CODE:\s+(?:130|-1073741510)/
				: /EXIT_CODE:\s+130/;

			await test('Exit code', async () => {
				await using shell = ptyShell();

				onTestFail(() => {
					console.log({ stdout: shell.getOutput() });
				});

				await shell.waitForPrompt();
				// Windows doesn't support shebangs
				shell.type(`${node.path} ${tsxPath} ${fixture.getPath('keep-alive.js')}`);

				await shell.waitForLine(/READY/);
				shell.press(CtrlC);

				await shell.waitForPrompt();
				shell.type(`echo EXIT_CODE: ${isWindows ? '$LastExitCode' : '$?'}`);

				await shell.waitForPrompt();

				expect(await shell.close()).toMatch(ctrlCExitCodePattern);
			}, 10_000);

			await test('Catchable', async () => {
				await using shell = ptyShell();

				onTestFail(() => {
					console.log({ stdout: shell.getOutput() });
				});

				await shell.waitForPrompt();
				shell.type(`${node.path} ${tsxPath} ${fixture.getPath('catch-signals.js')}`);

				await shell.waitForLine(/READY/);
				shell.press(CtrlC);

				await shell.waitForLine(/PRESS AGAIN/);
				shell.press(CtrlC);

				await shell.waitForPrompt();
				shell.type(`echo EXIT_CODE: ${isWindows ? '$LastExitCode' : '$?'}`);

				await shell.waitForPrompt();

				expectMatchInOrder(await shell.close(), [
					'READY\r\n',
					process.platform === 'win32' ? '' : '^C',
					'SIGINT PRESS AGAIN\r\n',
					/EXIT_CODE:\s+200/,
				]);
			}, 10_000);

			await test('Infinite loop', async () => {
				await using shell = ptyShell();

				onTestFail(() => {
					console.log({ stdout: shell.getOutput() });
				});

				await shell.waitForPrompt();
				// Windows doesn't support shebangs
				shell.type(`${node.path} ${tsxPath} ${fixture.getPath('infinite-loop.js')}`);

				await shell.waitForLine(/^\r?\d+$/);
				shell.press(CtrlC);

				await shell.waitForPrompt();
				shell.type(`echo EXIT_CODE: ${isWindows ? '$LastExitCode' : '$?'}`);

				await shell.waitForPrompt();

				expect(await shell.close()).toMatch(ctrlCExitCodePattern);
			}, 10_000);
		});
	});

	test('relays ipc message to child and back', async () => {
		await using fixture = await createFixture({
			'file.js': `
			process.on('message', (received) => {
				process.send('goodbye');
				process.exit();
			});
			`,
		});

		const tsxProcess = tsx(['file.js'], {
			cwd: fixture.path,
			stdio: ['ipc'],
			reject: false,
		});

		tsxProcess.send('hello');
		const received = await new Promise((resolve) => {
			tsxProcess.once('message', resolve);
		});
		expect(received).toBe('goodbye');

		await tsxProcess;
	});
});
