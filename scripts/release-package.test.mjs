import semver from 'semver'
import { untestedDshVersions } from './dsh-canary-versions.mjs'
import { setBundledHostRange } from './bundled-companion.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
test('staged complete manifest loads the private core and declares both components', () => {
  const stage = execFileSync(process.execPath, ['scripts/pack-release.mjs', '--stage-only'], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
  const pkg = JSON.parse(readFileSync(join(stage, 'package.json'), 'utf8'))
  assert.equal(pkg.dependencies['@whalemaid/core'], undefined)
  // The market also checks dependencies that ship with DSH. A pinned helper can
  // reject the entire bundle on a newer host even when engines.dsh matches.
  for (const name of ['@deepseek-ai/dsh-home-paths', '@deepseek-ai/dsh-atomic-write']) {
    assert.equal(pkg.dependencies[name], undefined)
    assert.equal(pkg.peerDependencies[name], pkg.engines.dsh)
  }
  assert.equal(
    pkg.dependencies['@takboo/dsh-coopanion'],
    JSON.parse(readFileSync(join(root, 'market/companion.json'), 'utf8')).version,
  )
  assert.deepEqual(pkg.bundledDependencies, ['@takboo/dsh-coopanion'])
  assert.ok(!JSON.stringify(pkg).includes('workspace:'))
  const patch = readFileSync(join(stage, 'cordis.patch.yml'), 'utf8')
  assert.equal(patch.match(/id: dsh-coopanion\b/g)?.length, 1)
  assert.match(
    patch,
    /id: dsh-coopanion\n\s+name: '\.\/node_modules\/@takboo\/dsh-coopanion\/dist\/index\.js'/,
  )
  assert.equal(patch.match(/^\s+- id: whaledot\s*$/gm)?.length, 1)
  assert.ok(patch.includes('id: preset-whaledot-companion'))
  // A per-release core directory keeps hot updates from reusing the previous core module.
  assert.deepEqual(readdirSync(join(stage, 'vendor')), [`core-${pkg.version}`])
  assert.equal(pkg.imports['#whalemaid/core'].default, `./vendor/core-${pkg.version}/lib/index.js`)
  assert.ok(existsSync(join(stage, `vendor/core-${pkg.version}/lib/index.js`)))
  assert.ok(!readdirSync(stage).includes('desktop'))
  assert.ok(pkg.files.includes('lib/**/*.js'))
  assert.ok(pkg.files.includes('THIRD_PARTY_NOTICES.md'))
  assert.ok(pkg.files.includes('welcome/*'))
  assert.match(readFileSync(join(stage, 'THIRD_PARTY_NOTICES.md'), 'utf8'), /ZipZipPipe/)
  const client = readFileSync(join(stage, 'lib/client.js'), 'utf8')
  for (const [name, mime] of [
    ['dafeiyu.webp', 'image/webp'],
    ['dafeiyu.gif', 'image/gif'],
    ['dafeiyu-still.png', 'image/png'],
  ]) {
    const source = join(root, 'packages/host/welcome', name)
    if (!existsSync(source)) continue
    const bytes = readFileSync(source)
    assert.ok(bytes.length <= 600_000, name + ' exceeds 600 KB')
    assert.ok(readFileSync(join(stage, 'welcome', name)).equals(bytes), name + ' is missing from the package')
    assert.ok(
      !client.includes('data:' + mime + ';base64,'),
      name + ' must load on demand, not with the client',
    )
  }
  // Resolve against the installed development dependencies only for this load
  // check. The actual archive separately materializes the verified bundled pet.
  mkdirSync(join(stage, 'node_modules'), { recursive: true })
  for (const packageDir of ['host', 'core']) {
    const modules = join(root, 'packages', packageDir, 'node_modules')
    for (const name of readdirSync(modules).filter((name) => name !== '.bin' && name !== '@whalemaid')) {
      const names = name.startsWith('@')
        ? readdirSync(join(modules, name)).map((child) => name + '/' + child)
        : [name]
      for (const dep of names) {
        const target = join(stage, 'node_modules', dep)
        mkdirSync(dirname(target), { recursive: true })
        try {
          symlinkSync(join(modules, dep), target, 'junction')
        } catch (error) {
          if (error.code !== 'EEXIST') throw error
        }
      }
    }
  }
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import assert from 'node:assert/strict'; const core = await import('#whalemaid/core'); assert.equal(typeof core.resolveLocale, 'function'); const host = await import('./lib/index.js'); assert.equal(typeof host.apply, 'function'); await import('./lib/companion/agent.js');",
    ],
    { cwd: stage, stdio: 'pipe' },
  )
})

test('only the bundled pet and its shrinkwrap adopt the reviewed DSH range', () => {
  const input = JSON.parse(readFileSync(join(root, 'market/companion.json'), 'utf8'))
  const host = JSON.parse(readFileSync(join(root, 'packages/host/package.json'), 'utf8'))
  assert.equal(input.bundleDsh, host.engines.dsh)
  const original = {
    name: input.name,
    version: input.version,
    license: input.license,
    engines: { node: '>=22.19', dsh: '0.3.0-rc.2' },
    peerDependencies: { '@deepseek-ai/dsh-agent': '0.3.0-rc.2', '@deepseek-ai/cordis': '^4' },
  }
  const manifest = globalThis.structuredClone(original)
  const lock = { packages: { '': globalThis.structuredClone(original) } }
  setBundledHostRange(manifest, lock, input)
  assert.deepEqual(manifest, {
    ...original,
    engines: { ...original.engines, dsh: input.bundleDsh },
    peerDependencies: { ...original.peerDependencies, '@deepseek-ai/dsh-agent': input.bundleDsh },
  })
  assert.deepEqual(lock.packages[''], manifest)
  assert.throws(() => setBundledHostRange(original, lock, input))
  assert.throws(() => setBundledHostRange(manifest, lock, { ...input, version: '0.0.0' }))
})

test('DSH prerelease matching accepts 0.4 RCs and preserves the next minor boundary', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'packages/host/package.json'), 'utf8'))
  assert.equal(pkg.engines.dsh, '>=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0')
  for (const version of [
    '0.2.1-rc.2',
    '0.2.1-rc.3',
    '0.2.2-rc.1',
    '0.2.2',
    '0.3.0-rc.1',
    '0.3.0-rc.2',
    '0.3.0-rc.5',
    '0.3.0',
    '0.3.1-rc.1',
    '0.4.0-rc.1',
    '0.4.0',
    '0.4.1-rc.1',
  ])
    assert.ok(semver.satisfies(version, pkg.engines.dsh, { includePrerelease: true }), version)
  for (const version of [
    '0.2.1-rc.1',
    '0.3.0-alpha.1',
    '0.3.0-rc.0',
    '0.4.0-alpha.3',
    '0.4.0-rc.0',
    '0.5.0-alpha.1',
    '0.5.0',
  ])
    assert.ok(!semver.satisfies(version, pkg.engines.dsh, { includePrerelease: true }), version)
})

test('canary deduplicates published tags, skips the release matrix and rejects malformed tags', () => {
  assert.deepEqual(untestedDshVersions({ latest: '0.2.2', next: '0.2.2' }, ['0.2.2-rc.1']), ['0.2.2'])
  assert.deepEqual(untestedDshVersions({ latest: '0.2.2-rc.1', next: '0.3.0-alpha.1' }, ['0.2.2-rc.1']), [
    '0.3.0-alpha.1',
  ])
  assert.deepEqual(untestedDshVersions({ latest: '0.2.2-rc.1' }, ['0.2.2-rc.1']), [])
  assert.throws(() => untestedDshVersions({ latest: 'latest' }, []), /Invalid DSH dist-tag/)
})
