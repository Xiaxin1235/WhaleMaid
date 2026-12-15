import { readFileSync, writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { dump, load } from 'js-yaml'

const sdk = argv[2] ?? '0.2.2-rc.1'
const splitAuth = sdk === '0.3.0-rc.1'
if (!splitAuth && sdk !== '0.2.2-rc.1') throw Error('Unsupported SDK: ' + sdk)
const host = 'packages/host/package.json'
const root = 'package.json'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const write = (path, manifest) => writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')

const plugin = read(host)
for (const name of Object.keys(plugin.devDependencies))
  if (name.startsWith('@deepseek-ai/dsh-')) plugin.devDependencies[name] = sdk
plugin.devDependencies['@deepseek-ai/cordis'] = splitAuth ? '4.2.0' : '4.1.0'
const fixtures = splitAuth
  ? ['host-webserver', 'host-authentication-token', 'tool-registry-ptc']
  : ['tool-executor-native', 'tool-executor-ptc']
for (const fixture of fixtures) plugin.devDependencies['@deepseek-ai/dsh-' + fixture] = sdk
write(host, plugin)
const workspace = read(root)
workspace.devDependencies['@deepseek-ai/dsh-plugin-market-index'] = sdk
write(root, workspace)

// Exercise the new runtime dependencies without changing the production manifest ranges.
const config = 'pnpm-workspace.yaml'
const settings = load(readFileSync(config, 'utf8'))
settings.overrides = {
  ...settings.overrides,
  '@deepseek-ai/dsh-atomic-write': sdk,
  '@deepseek-ai/dsh-home-paths': sdk,
  '@deepseek-ai/schemastery': splitAuth ? '3.20.0' : '3.19.0',
}
writeFileSync(config, dump(settings))
