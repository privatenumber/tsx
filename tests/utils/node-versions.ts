/**
 * The specific version is used in CI because of caching
 * Only pull the latest major version in development
 * and upgrade manually for CI when needed
 */
const latestMajor = (version: string) => (process.env.CI ? version : version.split('.')[0]);

export const nodeVersions = [
	process.version,
	...(
		(
			process.env.CI
			&& process.platform !== 'win32'
		)
			? [
				latestMajor('26.2.0'),
				latestMajor('26.1.0'),
				latestMajor('25.9.0'),
				latestMajor('24.18.0'),
				latestMajor('24.15.0'),
				latestMajor('22.22.3'),
				latestMajor('21.7.3'),
				latestMajor('20.20.2'),
				latestMajor('18.20.8'),
			] as const
			: [] as const
	),
] as const;
