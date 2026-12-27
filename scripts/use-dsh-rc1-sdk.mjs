import { readFileSync, writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { dump, load } from 'js-yaml'

const sdk = argv[2] ?? '0.2.2-rc.1'
const versions = new Map([
  ['0.2.2-rc.1', { cordis: '4.1.0', schemastery: '3.19.0', splitAuth: false }],
  ['0.3.0-rc.1', { cordis: '4.2.0', schemastery: '3.20.0', splitAuth: true }],
  ['0.4.0-rc.1', { cordis: '4.3.0', schemastery: '3.21.0', splitAuth: true }],
])
const dependencies = versions.get(sdk)
if (!dependencies) throw Error('Unsupported SDK: ' + sdk)
const host = 'packages/host/package.json'
const root = 'package.json'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const write = (path, manifest) => writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')

const plugin = read(host)
for (const name of Object.keys(plugin.devDependencies))
  if (name.startsWith('@deepseek-ai/dsh-')) plugin.devDependencies[name] = sdk
plugin.devDependencies['@deepseek-ai/cordis'] = dependencies.cordis
const fixtures = dependencies.splitAuth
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
  '@deepseek-ai/schemastery': dependencies.schemastery,
}
writeFileSync(config, dump(settings))
