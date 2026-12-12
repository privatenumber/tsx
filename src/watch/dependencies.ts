export const createDependencyAdder = (
	watcher: {
		options: { useFsEvents?: boolean };
		add: (filePath: string) => void;
	},
	initialPaths: string[] = [],
) => {
	// Chokidar 3 retains FSEvents listeners across unlink, but closes
	// fallback watches and needs another add when the file returns.
	const registered = watcher.options.useFsEvents ? new Set(initialPaths) : undefined;
	return (filePath: string) => {
		if (!registered?.has(filePath)) {
			watcher.add(filePath);
			registered?.add(filePath);
		}
	};
};
