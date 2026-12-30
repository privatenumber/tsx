// Node's pre-resolution CommonJS cache uses parent.path and the request.
// All loading paths must use the same directory/namespace cache identity.
export const getNamespacedPath = (
	directory: string,
	namespace: string,
) => `${directory}?namespace=${encodeURIComponent(namespace)}`;
