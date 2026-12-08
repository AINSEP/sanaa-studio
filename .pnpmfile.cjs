// The published UI packages require their own Zod 3, independent of app contracts.
const zod3 = new Set(['@jini-ai/ui', '@jini-ai/agentic', '@jini-ai/chat']);
module.exports = { hooks: { readPackage(pkg) {
  if (!zod3.has(pkg.name)) return pkg;
  delete pkg.peerDependencies?.zod;
  delete pkg.peerDependenciesMeta?.zod;
  pkg.dependencies = { ...pkg.dependencies, zod: '3.25.76' };
  return pkg;
} } };
