import assert from 'node:assert/strict'

// DSH validates each inserted row against its own package, including nested dependencies.
// Scope this metadata change to the verified copy inside the complete distribution. Keep
// the standalone package, implementation, sources, notices and non-DSH peers untouched.
export function setBundledHostRange(manifest, lock, companion) {
  const root = lock.packages['']
  assert.equal(manifest.name, companion.name)
  assert.equal(manifest.version, companion.version)
  assert.equal(manifest.license, companion.license)
  assert.equal(root.name, manifest.name)
  assert.equal(root.version, manifest.version)
  assert.deepEqual(root.engines, manifest.engines)
  assert.deepEqual(root.peerDependencies, manifest.peerDependencies)
  const peers = Object.keys(manifest.peerDependencies).filter((name) => name.startsWith('@deepseek-ai/dsh-'))
  assert.ok(peers.includes('@deepseek-ai/dsh-agent'))
  for (const name of peers) assert.equal(manifest.peerDependencies[name], manifest.engines.dsh, name)
  for (const pkg of [manifest, root]) {
    pkg.engines.dsh = companion.bundleDsh
    for (const name of peers) pkg.peerDependencies[name] = companion.bundleDsh
  }
}
