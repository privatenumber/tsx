import { setTimeout } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
	describe, test, onFinish, onTestFinish, onTestFail, expect, skip,
} from 'manten';
import { createFixture } from 'fs-fixture';
import { tsxPath, type NodeApis } from '../utils/tsx.js';
import { ptyShell, isWindows } from '../utils/pty-shell/index.js';
import { processInteract } from '../utils/process-interact.js';
import { createPackageJson } from '../fixtures.js';
import { startChild } from '../../src/watch/child-process.js';

const clearScreenSequence = '\u001Bc';
const quoteShellArgument = (
	argument: string,
) => `'${argument.replaceAll("'", String.raw`'"'"'`)}'`;

export const watch = ({ tsx, path: nodePath }: NodeApis) => describe('watch', async () => {
	await describe('child lifecycle', async () => {
		await test('retains the spawn error instead of inventing an exit code', async () => {
			const runner = startChild(() => spawn(`${nodePath}-missing-watch-test-executable`));
			const result = await runner.exited;
			expect(result.code).toBe(null);
			expect(result.signal).toBe(null);
			expect(result.error).toBeInstanceOf(Error);
			expect((result.error as NodeJS.ErrnoException).code).toBe('ENOENT');
			expect(await runner.stop()).toBe(result);
		});

		await test('keeps waiting after a running child reports a kill error', async () => {
			const child = spawn(nodePath, ['-e', `process.send('READY'); setInterval(() => {}, 1000);`], {
				stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
			});
			const kill = child.kill.bind(child);
			onTestFinish(() => { kill('SIGKILL'); });
			const errors: Error[] = [];
			const runner = startChild(() => child, { onError: error => errors.push(error) });
			await once(child, 'message');
			const error = Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
			child.kill = () => {
				child.emit('error', error);
				return false;
			};
			const firstStop = runner.stop();
			await setTimeout(0);
			expect(errors).toStrictEqual([error]);
			expect(runner.state).toBe('stopping');
			child.kill = kill;
			const secondStop = runner.stop('SIGKILL');
			expect(secondStop).toBe(firstStop);
			const result = await secondStop;
			expect(result.error).toBeUndefined();
			expect(runner.state).toBe('exited');
		}, 10_000);

		await test('retains the exit result for repeated late stops', async () => {
			const child = spawn(nodePath, ['-e', 'process.exit(42)']);
			onTestFinish(() => { child.kill('SIGKILL'); });
			const runner = startChild(() => child);
			expect(await runner.exited).toStrictEqual({
				code: 42,
				signal: null,
			});
			expect(await runner.stop()).toStrictEqual({
				code: 42,
				signal: null,
			});
			expect(await runner.stop()).toStrictEqual({
				code: 42,
				signal: null,
			});
		});

		await test('escalates concurrent stops of a child ignoring SIGTERM', async () => {
			if (isWindows) {
				return skip('Windows terminates children directly instead of delivering SIGTERM handlers');
			}
			const child = spawn(nodePath, ['-e', `
				process.on('SIGTERM', () => process.send('STOPPING'));
				process.send('READY');
				setInterval(() => {}, 1000);
			`], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
			onTestFinish(() => { child.kill('SIGKILL'); });
			const runner = startChild(() => child);
			await once(child, 'message');
			const stopping = once(child, 'message');
			const firstStop = runner.stop();
			await stopping;
			const secondStop = runner.stop('SIGKILL');
			expect(await firstStop).toStrictEqual({
				code: null,
				signal: 'SIGKILL',
			});
			expect(await secondStop).toStrictEqual({
				code: null,
				signal: 'SIGKILL',
			});
		}, 10_000);

		await test('force kills a child that ignores the stop deadline', async () => {
			if (isWindows) {
				return skip('Windows terminates children directly instead of delivering SIGTERM handlers');
			}
			const child = spawn(nodePath, ['-e', `
				process.on('SIGTERM', () => {});
				process.send('READY');
				setInterval(() => {}, 1000);
			`], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
			onTestFinish(() => { child.kill('SIGKILL'); });
			const runner = startChild(() => child);
			await once(child, 'message');
			expect(await runner.stop('SIGTERM', 100)).toStrictEqual({
				code: null,
				signal: 'SIGKILL',
			});
		}, 10_000);
	});

	await test('reports a spawn error and retries on the next edit', async () => {
		await using fixtureSpawn = await createFixture({
			'index.ts': 'console.log("RECOVERED")',
			'fail-first-spawn.cjs': `
				if (!process.argv.includes('watch')) return;
				const childProcess = require('node:child_process');
				const originalSpawn = childProcess.spawn;
				childProcess.spawn = (...args) => {
					childProcess.spawn = originalSpawn;
					args[0] += '-missing-watch-test-executable';
					return originalSpawn(...args);
				};
			`,
		});
		const tsxProcess = tsx(['watch', '--clear-screen=false', 'index.ts'], {
			cwd: fixtureSpawn.path,
			env: { NODE_OPTIONS: `--require=${JSON.stringify(fixtureSpawn.getPath('fail-first-spawn.cjs'))}` },
		});
		await processInteract(tsxProcess.stdout!, [
			async ({ output }) => {
				if (output.includes('ENOENT')) {
					await fixtureSpawn.writeFile('index.ts', 'console.log("RECOVERED AFTER SPAWN ERROR")');
					return true;
				}
			},
			({ output }) => output.includes('RECOVERED AFTER SPAWN ERROR'),
		], 5000);
		tsxProcess.kill();
		await tsxProcess;
	}, 10_000);

	const fixture = await createFixture({
		// Unnecessary TS to test syntax
		'log-argv.ts': 'console.log(JSON.stringify(process.argv) as string)',
	});
	onFinish(async () => await fixture.rm());

	await test('require file path', async () => {
		const tsxProcess = await tsx(['watch']);
		expect(tsxProcess.exitCode).toBe(1);
		expect(tsxProcess.stderr).toMatch('Error: Missing required parameter "script path"');
	});

	// Watch mode's file-change detection is module-system-agnostic.
	await test('watch files for changes', async () => {
		const fixtureWatch = await createFixture({
			'package.json': createPackageJson({
				type: 'module',
			}),
			'index.js': `
				import { value } from './value.js';
				console.log(value);
				`,
			'value.js': 'export const value = \'hello world\';',
		});
		onTestFinish(async () => fixtureWatch.rm());

		const tsxProcess = tsx(
			[
				'watch',
				'index.js',
			],
			fixtureWatch.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				async ({ output }) => {
					if (output.includes('hello world\n')) {
						await setTimeout(1000);
						await fixtureWatch.writeFile('value.js', 'export const value = \'goodbye world\';');
						return true;
					}
				},
				({ output }) => output.includes('[tsx] change in ./value.js Rerunning...\n'),
				({ output }) => output.includes('goodbye world\n'),
			],
			9000,
		);

		tsxProcess.kill();

		const { all } = await tsxProcess;
		expect(all!.startsWith('hello world\n')).toBe(true);
	}, 10_000);

	await test('reruns after the child exits from a signal', async () => {
		await using fixtureKilled = await createFixture({
			'index.ts': `
				console.log('FIRST RUN');
				process.kill(process.pid, 'SIGKILL');
			`,
		});
		const tsxProcess = tsx(['watch', '--clear-screen=false', 'index.ts'], fixtureKilled.path);
		await processInteract(tsxProcess.stdout!, [
			async ({ output }) => {
				if (output.includes('FIRST RUN\n')) {
					// Let watch observe the child's exit before requesting another run.
					await setTimeout(1000);
					await fixtureKilled.writeFile('index.ts', 'console.log("SECOND RUN");');
					return true;
				}
			},
			({ output }) => output.includes('SECOND RUN\n'),
		], 5000);
		tsxProcess.kill();
		await tsxProcess;
	}, 10_000);

	await test('watches literal paths containing glob characters', async () => {
		await using fixtureLiteral = await createFixture({
			'{env}/index.ts': `
				import value from './[dependency].ts';
				console.log(value);
			`,
			'{env}/[dependency].ts': 'export default "original"',
		});
		const tsxProcess = tsx(
			['watch', '--clear-screen=false', './{env}/index.ts'],
			fixtureLiteral.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				async ({ output }) => {
					if (output.includes('original')) {
						await setTimeout(1000);
						await fixtureLiteral.writeFile(
							'{env}/[dependency].ts',
							'export default "updated"',
						);
						return true;
					}
				},
				({ output }) => output.includes('updated'),
			],
			9000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.stderr).toBe('');
	}, 10_000);

	await test('starts with a bang-prefixed literal entry', async () => {
		await using fixtureBang = await createFixture({
			'!entry.ts': 'console.log("bang entry")',
		});
		const tsxProcess = tsx(
			['watch', '--clear-screen=false', './!entry.ts'],
			fixtureBang.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[({ output }) => output.includes('bang entry')],
			5000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.stderr).toBe('');
	}, 10_000);

	await test('starts with only negated include patterns', async () => {
		await using fixtureNegated = await createFixture({
			'index.ts': 'console.log("negated include")',
		});
		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'--include=!ignored/**',
				'index.ts',
			],
			fixtureNegated.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[({ output }) => output.includes('negated include')],
			5000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.stderr).toBe('');
	}, 10_000);

	await test('runtime dependencies override exact include negations', async () => {
		await using fixtureDependency = await createFixture({
			'index.ts': `
				import value from './dependency.ts';
				console.log(value);
			`,
			'dependency.ts': 'export default "original"',
		});
		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'--include=!dependency.ts',
				'index.ts',
			],
			fixtureDependency.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				async ({ output }) => {
					if (output.includes('original')) {
						await setTimeout(1000);
						await fixtureDependency.writeFile(
							'dependency.ts',
							'export default "updated"',
						);
						return true;
					}
				},
				({ output }) => output.includes('updated'),
			],
			9000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.stderr).toBe('');
	}, 10_000);

	await test('deduplicates overlapping literal and include events', async () => {
		await using fixtureOverlap = await createFixture({
			'source/index.ts': 'console.log("RUN: original")',
		});
		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'--include=source/**/*.ts',
				'source/index.ts',
			],
			fixtureOverlap.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				async ({ output }) => {
					if (output.includes('RUN: original')) {
						await setTimeout(1000);
						await fixtureOverlap.writeFile(
							'source/index.ts',
							'console.log("RUN: updated")',
						);
						return true;
					}
				},
				async ({ output }) => {
					if (output.includes('RUN: updated')) {
						await setTimeout(300);
						return true;
					}
				},
			],
			9000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.all!.match(/RUN:/g)?.length).toBe(2);
		expect(result.all!.match(/Rerunning|Restarting/g)?.length).toBe(1);
	}, 10_000);

	await test('observes include changes made during the initial run', async () => {
		await using fixtureStartup = await createFixture({
			'index.js': `
				const fs = require('node:fs');
				const state = fs.readFileSync('state.txt', 'utf8');
				console.log(state);
				if (state === 'initial') {
					fs.writeFileSync('state.txt', 'updated');
				}
			`,
			'state.txt': 'initial',
		});
		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'--include=!state.txt',
				`--include=${fixtureStartup.getPath('state.txt')}`,
				'index.js',
			],
			fixtureStartup.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				({ output }) => output.includes('initial'),
				({ output }) => output.includes('updated'),
			],
			9000,
		);

		tsxProcess.kill();
		const result = await tsxProcess;
		expect(result.stderr).toBe('');
	}, 10_000);

	await test('suppresses warnings & skips clear screen when stdout is piped', async () => {
		const tsxProcess = tsx(
			[
				'watch',
				'log-argv.ts',
			],
			fixture.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[
				({ chunk }) => {
					if (chunk.includes('log-argv.ts')) {
						tsxProcess.stdin?.write('enter');
						return true;
					}
				},
				({ chunk }) => chunk.includes('log-argv.ts'),
			],
			5000,
		);

		tsxProcess.kill();

		const { all } = await tsxProcess;
		expect(all).not.toMatch('Warning');
		expect(all).not.toMatch(clearScreenSequence);
		expect(all!.startsWith('["')).toBeTruthy();
	}, 10_000);

	await test('clears screen on rerun when stdout is a TTY', async () => {
		if (isWindows) {
			// ConPTY re-renders terminal output, so the raw clear sequence
			// cannot be asserted reliably on Windows
			skip('ConPTY transforms escape sequences');
		}

		await using shell = ptyShell();
		await shell.waitForPrompt();
		shell.type([
			nodePath,
			tsxPath,
			'watch',
			fixture.getPath('log-argv.ts'),
		].map(quoteShellArgument).join(' '));
		await shell.waitForLine(/\["/);
		shell.press('\r');

		// Raw output is needed because waitForLine strips ANSI sequences
		const pollTimeout = Date.now() + 5000;
		while (!shell.getOutput().includes(clearScreenSequence)) {
			if (Date.now() > pollTimeout) {
				break;
			}
			await setTimeout(50);
		}

		onTestFail(() => {
			console.log({ output: shell.getOutput() });
		});
		expect(shell.getOutput()).toMatch(clearScreenSequence);
	}, 15_000);

	await test('passes flags', async () => {
		const tsxProcess = tsx(
			[
				'watch',
				'log-argv.ts',
				'--some-flag',
			],
			fixture.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[({ output }) => output.startsWith('["')],
			5000,
		);

		tsxProcess.kill();

		const { all } = await tsxProcess;
		expect(all).toMatch('"--some-flag"');
	}, 10_000);

	await test('preserves the running child exit code on shutdown', async () => {
		if (isWindows) {
			return skip('Windows terminates children directly instead of delivering SIGTERM handlers');
		}
		await using fixtureShutdown = await createFixture({
			'index.ts': `
				process.on('SIGTERM', () => process.exit(42));
				setInterval(() => {}, 1000);
				console.log('READY');
			`,
		});
		const tsxProcess = tsx(['watch', 'index.ts'], fixtureShutdown.path);
		await processInteract(tsxProcess.stdout!, [({ output }) => output.includes('READY')], 5000);
		tsxProcess.kill('SIGTERM');
		const { exitCode } = await tsxProcess;
		expect(exitCode).toBe(42);
	}, 10_000);

	await describe('repeated signals', async () => {
		if (isWindows) {
			return skip('Windows terminates processes directly instead of delivering signals');
		}

		// Signals the watcher twice while the script is still cleaning up
		const interruptTwice = async (
			secondSignal: NodeJS.Signals,
			delay: number,
		) => {
			await using fixtureCleanup = await createFixture({
				'index.js': `
					process.on('SIGINT', () => {
						setTimeout(() => {
							console.log('CLEANED UP');
							process.exit(42);
						}, 1500);
					});
					setInterval(() => {}, 1000);
					console.log('READY');
				`,
			});
			const tsxProcess = tsx(['watch', 'index.js'], fixtureCleanup.path);
			await processInteract(tsxProcess.stdout!, [({ output }) => output.includes('READY')], 5000);
			tsxProcess.kill('SIGINT');
			await setTimeout(delay);
			tsxProcess.kill(secondSignal);
			return await tsxProcess;
		};

		// https://github.com/privatenumber/tsx/issues/586
		// npm forwards SIGINT, and pnpm 10 sends SIGTERM
		for (const signal of ['SIGINT', 'SIGTERM'] as const) {
			await test(`lets the child exit when a package manager adds ${signal} to Ctrl + C`, async () => {
				const { all, exitCode } = await interruptTwice(signal, 10);
				expect(all).toMatch('CLEANED UP');
				expect(all).not.toMatch('Force killing');
				expect(exitCode).toBe(42);
			}, 10_000);

			await test(`force kills on a later ${signal}`, async () => {
				const { all } = await interruptTwice(signal, 300);
				expect(all).toMatch('Force killing');
				expect(all).not.toMatch('CLEANED UP');
			}, 10_000);
		}
	});

	await test('wait for exit', async () => {
		if (process.platform === 'win32') {
			// Windows child kills are abrupt, so SIGTERM cannot exercise exit handlers.
			// https://github.com/nodejs/node/blob/v24.15.0/doc/api/child_process.md#L1720-L1722
			skip('Windows kills child processes abruptly');
		}

		const fixtureExit = await createFixture({
			'index.js': `
			console.log('start');
			const sleepSync = (delay) => {
				const waitTill = Date.now() + delay;
				while (Date.now() < waitTill) {}
			};
			process.on('exit', () => {
				sleepSync(300);
				console.log('end');
			});
			`,
		});

		const tsxProcess = tsx(
			[
				'watch',
				'index.js',
			],
			fixtureExit.path,
		);
		onTestFinish(async () => {
			await fixtureExit.rm();
		});

		await processInteract(
			tsxProcess.stdout!,
			[
				({ output }) => {
					if (output.includes('start\n')) {
						tsxProcess.stdin?.write('enter');
						return true;
					}
				},
				({ output }) => output.includes('end\n'),
			],
			5000,
		);

		tsxProcess.kill();

		const { all } = await tsxProcess;
		expect(all).toMatch(/start[\s\S]+end/);
	}, 10_000);

	await describe('Ctrl + C', async () => {
		const CtrlC = '\u0003';

		await test('exits with 130 after the child exits from a signal', async () => {
			await using fixtureKilled = await createFixture({
				'index.ts': `
					console.log('READY');
					process.kill(process.pid, 'SIGKILL');
				`,
			});
			await using shell = ptyShell();
			onTestFail(() => {
				console.log({ stdout: shell.getOutput() });
			});

			await shell.waitForPrompt();
			shell.type(`${isWindows ? '& ' : ''}"${nodePath}" "${tsxPath}" watch --clear-screen=false "${fixtureKilled.getPath('index.ts')}"`);
			await shell.waitForLine(/READY/);
			// Match the already-exited case below, including Windows signal emulation.
			await setTimeout(1000);
			shell.press(CtrlC);
			await shell.waitForPrompt();
			shell.type(`echo EXIT_CODE: ${isWindows ? '$LastExitCode' : '$?'}`);
			await shell.waitForPrompt();
			expect(await shell.close()).toMatch(/EXIT_CODE:\s+130/);
		}, {
			timeout: 15_000,
			retry: 3,
		});

		await test('exits with 130 when script already exited (issue #734)', async () => {
			await using fixtureExited = await createFixture({
				'index.js': 'console.log("READY")',
			});

			await using shell = ptyShell();

			onTestFail(() => {
				console.log({ stdout: shell.getOutput() });
			});

			await shell.waitForPrompt();
			// PowerShell needs the call operator to run a quoted command
			shell.type(`${isWindows ? '& ' : ''}"${nodePath}" "${tsxPath}" watch "${fixtureExited.getPath('index.js')}"`);

			await shell.waitForLine(/READY/);

			// Wait for the child process to exit so the watcher is idle
			await setTimeout(1000);
			shell.press(CtrlC);

			await shell.waitForPrompt();
			shell.type(`echo EXIT_CODE: ${isWindows ? '$LastExitCode' : '$?'}`);

			await shell.waitForPrompt();

			expect(await shell.close()).toMatch(/EXIT_CODE:\s+130/);
		}, {
			timeout: 15_000,
			retry: 3,
		});
	});

	await describe('help', () => {
		test('shows help', async () => {
			const tsxProcess = await tsx(['watch', '--help']);

			expect(tsxProcess.exitCode).toBe(0);
			expect(tsxProcess.stdout).toMatch('Run the script and watch for changes');
			expect(tsxProcess.stderr).toBe('');
		});

		test('passes down --help to file', async () => {
			const tsxProcess = tsx(
				[
					'watch',
					'log-argv.ts',
					'--help',
				],
				fixture.path,
			);
			await processInteract(
				tsxProcess.stdout!,
				[({ output }) => output.startsWith('["')],
				5000,
			);

			tsxProcess.kill();

			const { all } = await tsxProcess;
			onTestFail(() => {
				console.log(all);
			});

			expect(all).toMatch('"--help"');
		}, 10_000);
	});

	await describe('include', () => {
		test('file path & glob', async () => {
			const entryFile = 'index.js';
			const fileA = 'file-a';
			const fileB = 'directory/file-b';
			await using fixture = await createFixture({
				[entryFile]: `
					import fs from 'fs/promises';
					Promise.all([
						fs.readFile('./${fileA}', 'utf8'),
						fs.readFile('./${fileB}', 'utf8')
					]).then(console.log, console.error);
				`.trim(),
				[fileA]: 'content-a',
				[fileB]: 'content-b',
			});

			const tsxProcess = tsx(
				[
					'watch',
					'--clear-screen=false',
					`--include=${fileA}`,
					'--include=directory/*',
					entryFile,
				],
				fixture.path,
			);
			await processInteract(
				tsxProcess.stdout!,
				[
					async ({ output }) => {
						if (output.includes("'content-a', 'content-b'")) {
							await fixture.writeFile(fileA, 'update-a');
							return true;
						}
					},
					async ({ output }) => {
						if (output.includes("'update-a', 'content-b'")) {
							await fixture.writeFile(fileB, 'update-b');
							return true;
						}
					},
					({ output }) => {
						if (output.includes("'update-a', 'update-b'")) {
							return true;
						}
					},
				],
				9000,
			);

			tsxProcess.kill();

			const tsxProcessResolved = await tsxProcess;
			expect(tsxProcessResolved.stderr).toBe('');
		}, 10_000);
	});

	await describe('exclude (ignore)', () => {
		test('file path & glob', async () => {
			const entryFile = 'index.js';
			const fileA = 'file-a.js';
			const fileB = 'directory/file-b.js';
			const depA = 'node_modules/a/index.js';

			await using fixtureGlob = await createFixture({
				[fileA]: 'export default "logA"',
				[fileB]: 'export default "logB"',
				[depA]: 'export default "logC"',
				[entryFile]: `
					import valueA from './${fileA}'
					import valueB from './${fileB}'
					import valueC from './${depA}'
					console.log(valueA, valueB, valueC)
				`.trim(),
			});

			const tsxProcess = tsx(
				[
					'watch',
					'--clear-screen=false',
					`--ignore=${fileA}`,
					'--exclude=directory/*',
					entryFile,
				],
				fixtureGlob.path,
			);
			const negativeSignal = 'fail';

			await expect(
				processInteract(
					tsxProcess.stdout!,
					[
						async ({ output }) => {
							if (!output.includes('logA logB logC\n')) {
								return;
							}

							// These changes should not trigger a re-run
							await Promise.all([
								fixtureGlob.writeFile(fileA, `export default "${negativeSignal}"`),
								fixtureGlob.writeFile(fileB, `export default "${negativeSignal}"`),
								fixtureGlob.writeFile(depA, `export default "${negativeSignal}"`),
							]);
							return true;
						},
						({ output }) => {
							if (output.includes(negativeSignal)) {
								throw new Error('Unexpected re-run');
							}
						},
					],
					2000,
				),
			).rejects.toThrow('Timeout'); // Watch should not trigger

			tsxProcess.kill();

			await tsxProcess;
		}, 10_000);
	});

	await test('strips internal watch flags from child argv', async () => {
		await using fixtureArgv = await createFixture({
			'log-argv.ts': 'console.log(JSON.stringify(process.argv) as string)',
			'include.ts': '',
			'ignored.ts': '',
		});

		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'--include=include.ts',
				'--exclude=ignored.ts',
				'log-argv.ts',
				'--user-flag',
			],
			fixtureArgv.path,
		);
		await processInteract(
			tsxProcess.stdout!,
			[({ output }) => output.startsWith('["')],
			5000,
		);

		tsxProcess.kill();

		const { all } = await tsxProcess;
		onTestFail(() => {
			console.log(all);
		});

		const [argvLog] = all!.split('\n');
		const argv = JSON.parse(argvLog) as string[];

		expect(argv).toContain('--user-flag');
		expect(argv).not.toContain('--clear-screen=false');
		expect(argv).not.toContain('--include=include.ts');
		expect(argv).not.toContain('--exclude=ignored.ts');
	}, 10_000);

	await test('recovers after initial runtime failure', async () => {
		await using fixtureRecovery = await createFixture({
			'index.ts': 'throw new Error("fails")',
		});

		const tsxProcess = tsx(
			[
				'watch',
				'--clear-screen=false',
				'index.ts',
			],
			fixtureRecovery.path,
		);
		let output = '';
		await processInteract(
			tsxProcess.all!,
			[
				async ({ output: stdout }) => {
					output = stdout;
					if (stdout.includes('Error: fails')) {
						await setTimeout(100);
						await fixtureRecovery.writeFile('index.ts', 'console.log("recovered")');
						return true;
					}
				},
				({ output: stdout }) => {
					output = stdout;
					return stdout.includes('[tsx] change in ./index.ts Rerunning...\n');
				},
				({ output: stdout }) => {
					output = stdout;
					return stdout.includes('recovered\n');
				},
			],
			10_000,
		);

		tsxProcess.kill();
		await tsxProcess;
		onTestFail(() => {
			console.log(output);
		});

		expect(output).toMatch('Error: fails');
		expect(output).toMatch('recovered');
	}, 15_000);
});
