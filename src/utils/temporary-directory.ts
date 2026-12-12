import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/**
 * Temporary directories are based on the user's identifier
 * to avoid permission issues when accessed by a different user.
 */
const { geteuid } = process;
const userId = (
	geteuid
		// For Linux users with virtual users on CI (e.g. Docker)
		? geteuid()

		// Use username on Windows because it doesn't have id
		: os.userInfo().username
);

export const tmpdir = path.join(os.tmpdir(), `tsx-${userId}`);
export const cacheDirectory = path.join(os.tmpdir(), `tsx-cache-${userId}`);

export const isSafeCacheParent = (parent: Pick<fs.Stats, 'mode' | 'uid'>, uid: number) => (
	(parent.uid === 0 || parent.uid === uid)
	&& (
	// eslint-disable-next-line no-bitwise
		!(parent.mode & 0o022)
		// eslint-disable-next-line no-bitwise
		|| Boolean(parent.mode & 0o1000)
	)
);

export const isPrivateCacheDirectory = (stats: fs.Stats) => (
	// eslint-disable-next-line no-bitwise
	stats.isDirectory() && stats.uid === process.geteuid?.() && !(stats.mode & 0o077)
);

export const prepareCacheDirectory = (directory: string) => {
	try {
		if (process.platform !== 'win32') {
			const parent = fs.statSync(path.dirname(directory));
			if (!isSafeCacheParent(parent, process.geteuid!())) {
				return false;
			}
		}
		let stats: fs.Stats;
		try {
			stats = fs.lstatSync(directory);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				throw error;
			}
			fs.mkdirSync(directory, {
				recursive: true,
				mode: 0o700,
			});
			stats = fs.lstatSync(directory);
		}
		if (process.platform === 'win32') {
			return true;
		}

		if (!isPrivateCacheDirectory(stats)) {
			return false;
		}
		return stats;
	} catch {
		return false;
	}
};
