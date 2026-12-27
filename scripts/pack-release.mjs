import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setBundledHostRange } from './bundled-companion.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const saveJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
const host = readJson(join(root, 'packages/host/package.json'))
const core = readJson(join(root, 'packages/core/package.json'))
const companion = readJson(join(root, 'market/companion.json'))
const { values } = parseArgs({
  options: { 'stage-only': { type: 'boolean' }, 'local-companion': { type: 'string' } },
})
const stageOnly = values['stage-only']
const local = values['local-companion']
if (local)
  assert.ok(
    !stageOnly && !process.env.GITHUB_ACTIONS,
    'Local companion archives are for local installation tests',
  )
if (!stageOnly) assert.equal(git('status', '--porcelain'), '', 'Commit source before making a release')
assert.equal(host.version, core.version)
assert.equal(host.license, 'MIT')
assert.equal(core.license, 'MIT')
assert.match(companion.sourceCommit, /^[a-f0-9]{40}$/)
assert.match(companion.inputSha256, /^[a-f0-9]{64}$/)
assert.equal(companion.bundleDsh, host.engines.dsh, 'Review the bundled pet before changing the host range')
assert.equal(
  companion.tarball,
  `https://github.com/Xiaxin1235/dsh-coopanion/releases/download/v${companion.version}/dsh-coopanion-${companion.version}.tgz`,
)
for (const dir of ['host', 'core'])
  assert.ok(existsSync(join(root, `packages/${dir}/lib/index.js`)), 'Run pnpm build first')

const out = join(root, local ? '.dsh-dev/local-release' : 'dist/release')
mkdirSync(out, { recursive: true })
const stage = mkdtempSync(join(out, 'stage-'))
for (const name of ['lib', 'companion', 'welcome', 'LICENSE', 'THIRD_PARTY_NOTICES.md'])
  cpSync(join(root, 'packages/host', name), join(stage, name), { recursive: true })
const worldArt = join(root, 'packages/host/world')
if (existsSync(worldArt)) cpSync(worldArt, join(stage, 'world'), { recursive: true })
// The vendored core lives under a versioned directory. Harness updates a running profile
// in place (hot reload), and Node keeps evaluated modules cached by URL: a fixed
// vendor/core path made the new host import the previous version's cached core
// ("does not provide an export named ..."). A new path per release is always fresh.
const vendorCore = `vendor/core-${host.version}`
cpSync(join(root, 'packages/core/lib'), join(stage, vendorCore, 'lib'), { recursive: true })
cpSync(join(root, 'packages/core/LICENSE'), join(stage, vendorCore, 'LICENSE'))

// Keep the original module/resource layout. The private import is local to this
// package, so installation never needs the unpublished workspace core package.
function rewrite(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) rewrite(path)
    else if (/\.(?:js|ts)$/.test(entry.name)) {
      const text = readFileSync(path, 'utf8')
      writeFileSync(path, text.replace(/(['"])@whalemaid\/core\1/g, '$1#whalemaid/core$1'))
    }
  }
}
rewrite(join(stage, 'lib'))
const pkg = globalThis.structuredClone(host)
delete pkg.scripts
delete pkg.devDependencies
delete pkg.dependencies['@whalemaid/core']
for (const [name, version] of Object.entries(core.dependencies ?? {})) {
  assert.ok(!pkg.dependencies[name] || pkg.dependencies[name] === version, `Conflicting ${name}`)
  pkg.dependencies[name] = version
}
pkg.dependencies['@takboo/dsh-coopanion'] = companion.version
pkg.bundledDependencies = ['@takboo/dsh-coopanion']
pkg.imports = {
  '#whalemaid/core': {
    types: `./${vendorCore}/lib/types/index.d.ts`,
    default: `./${vendorCore}/lib/index.js`,
  },
}
pkg.files.push(
  `${vendorCore}/lib/**/*.js`,
  `${vendorCore}/lib/types/**/*.d.ts`,
  `${vendorCore}/LICENSE`,
  'DISTRIBUTION.md',
  'release-source.json',
)
saveJson(join(stage, 'package.json'), pkg)
writeFileSync(
  join(stage, 'cordis.patch.yml'),
  readFileSync(join(root, 'packages/host/cordis.patch.yml'), 'utf8') +
    // DSH resolves inserted relative paths beside this patch. Keep a profile's
    // top-level development link from shadowing the bundled pet.
    "\n- insert:\n    - id: dsh-coopanion\n      name: './node_modules/@takboo/dsh-coopanion/dist/index.js'\n      config:\n        autoStart: true\n        roam: true\n        size: 150\n        notifications: true\n        bubbleDurationMs: 12000\n        defaultChatTarget: companion\n",
)
writeFileSync(
  join(stage, 'DISTRIBUTION.md'),
  `# WhaleMaid complete installation\n\nThis is a multi-license distribution. WhaleMaid and its private core are MIT licensed. Source: https://github.com/Xiaxin1235/WhaleMaid\n\nThe separate AGPL-3.0-or-later companion fork ${companion.version} is included as an npm bundled dependency, with its corresponding source, LICENSE, THIRD_PARTY_NOTICES.md and artwork notices under node_modules/@takboo/dsh-coopanion. It retains its own package identity and license; its implementation is not copied into WhaleMaid's MIT source. The two plugins still communicate through public DSH services. Fork source: https://github.com/Xiaxin1235/dsh-coopanion/tree/${companion.sourceCommit}\nUpstream and attribution: https://github.com/takboo/dsh-coopanion\nWhaleMaid adapts the bundled copy's DSH engine and DSH peer ranges in package.json and the root of npm-shrinkwrap.json. Its code, artwork, sources and notices are unchanged. See release-source.json for the original archive SHA-256 and the supported range of this distribution, and scripts/bundled-companion.mjs in the WhaleMaid source for the packaging step. Other bundled runtime dependencies retain their own licenses. No package is published to the upstream npm account.\n`,
)
const source = {
  sourceCommit: git('rev-parse', 'HEAD'),
  version: host.version,
  companion,
  ...(local ? { local: true } : {}),
}
saveJson(join(stage, 'release-source.json'), source)
if (stageOnly) {
  console.log(stage)
} else {
  assert.ok(process.env.npm_execpath, 'Run through pnpm pack:release')
  const fetchRelease = async (url) => {
    const response = await globalThis.fetch(url, { signal: globalThis.AbortSignal.timeout(120000) })
    assert.equal(response.status, 200, 'Published companion release is required: ' + url)
    return response
  }
  const bytes = local
    ? readFileSync(resolve(local))
    : new Uint8Array(await (await fetchRelease(companion.tarball)).arrayBuffer())
  const verified = local
    ? readJson(join(dirname(resolve(local)), 'verification.json'))
    : await (await fetchRelease(companion.tarball.replace(/[^/]+$/, 'verification.json'))).json()
  assert.equal(verified.name, companion.name)
  assert.equal(verified.version, companion.version)
  assert.equal(verified.sourceCommit, companion.sourceCommit)
  assert.equal(verified.sha256, companion.inputSha256)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), verified.sha256)
  const dependency = join(out, `companion-${companion.version}.tgz`)
  writeFileSync(dependency, bytes)
  // Keep the consumer's blockExoticSubdeps protection enabled. Fetch the
  // verified archive only while assembling this separate distribution tree.
  writeFileSync(
    join(stage, 'pnpm-workspace.yaml'),
    'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\nblockExoticSubdeps: true\n',
  )
  const assembling = globalThis.structuredClone(pkg)
  delete assembling.bundledDependencies
  assembling.dependencies['@takboo/dsh-coopanion'] = `file:${dependency.replaceAll('\\', '/')}`
  saveJson(join(stage, 'package.json'), assembling)
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, '--dir', stage, 'install', '--ignore-scripts', '--lockfile=false'],
    { stdio: 'inherit' },
  )
  const pet = join(stage, 'node_modules/@takboo/dsh-coopanion')
  const manifest = readJson(join(pet, 'package.json'))
  const lock = readJson(join(pet, 'npm-shrinkwrap.json'))
  setBundledHostRange(manifest, lock, companion)
  // Replace files instead of overwriting a possible hard link into the pnpm store.
  for (const [filename, data] of [
    ['package.json', manifest],
    ['npm-shrinkwrap.json', lock],
  ]) {
    const path = join(pet, filename)
    saveJson(path + '.whalemaid', data)
    renameSync(path + '.whalemaid', path)
  }
  saveJson(join(stage, 'package.json'), pkg)
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, '--dir', stage, 'pack', '--pack-destination', out],
    { stdio: 'inherit' },
  )
  const packed = join(out, `${host.name}-${host.version}.tgz`)
  assert.ok(existsSync(packed))
  const versioned = join(out, `dsh-whalemaid-full-${host.version}.tgz`)
  const alias = join(out, 'dsh-whalemaid-full.tgz')
  cpSync(packed, versioned)
  cpSync(packed, alias)
  const packedBytes = readFileSync(packed)
  const sha256 = createHash('sha256').update(packedBytes).digest('hex')
  saveJson(join(out, 'verification.json'), { name: host.name, ...source, sha256 })
  writeFileSync(
    join(out, 'SHA256SUMS'),
    `${sha256}  dsh-whalemaid-full-${host.version}.tgz\n${sha256}  dsh-whalemaid-full.tgz\n`,
  )
  console.log(`Complete installation package: ${versioned}`)
}
