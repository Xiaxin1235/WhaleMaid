import assert from 'node:assert/strict'
import process from 'node:process'
import { setTimeout, clearTimeout } from 'node:timers'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, realpath, rm, symlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { URL } from 'node:url'
import { chromium } from 'playwright-core'

const root = await realpath(await mkdtemp(join(tmpdir(), 'whalemaid-complete-')))
const home = join(root, 'home'),
  profileName = 'complete-install',
  profile = join(home, 'profiles', profileName)
const cli = resolve(
  process.env.DSH_TEST_RUNTIME ?? '.dsh-dev/complete-runtime',
  'node_modules/@deepseek-ai/dsh/lib/bin.js',
)
const runtime = JSON.parse(await readFile(join(dirname(cli), '../package.json'), 'utf8'))
if (process.env.DSH_TEST_VERSION) assert.equal(runtime.version, process.env.DSH_TEST_VERSION)
const archive = resolve(process.env.DSH_TEST_ARCHIVE ?? 'dist/release/dsh-whalemaid-full.tgz')
const report = JSON.parse(await readFile(join(dirname(archive), 'verification.json'), 'utf8'))
assert.equal(
  createHash('sha256')
    .update(await readFile(archive))
    .digest('hex'),
  report.sha256,
)
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(path|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|programfiles|programfiles\(x86\)|programw6432|display|xauthority|xdg_runtime_dir)$/i.test(
      key,
    ),
  ),
)
Object.assign(environment, {
  DSH_HOME: home,
  DSH_TELEMETRY_DISABLED: '1',
  DSH_PET_TEST_DATA_DIR: join(root, 'pet'),
  DSH_PET_TEST_NO_SANDBOX: '1',
})
const listener = createServer().listen(0, '127.0.0.1')
await once(listener, 'listening')
const port = listener.address().port
await new Promise((done) => listener.close(done))
environment.DSH_PET_TEST_DEBUG_PORT = String(port)
let host,
  browser,
  petBrowser,
  page,
  hostLog = ''
const run = async (args) => {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: root,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      output = (output + chunk).slice(-16000)
    })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 600000)
  try {
    const [code] = await once(child, 'exit')
    assert.equal(code, 0, output)
  } finally {
    clearTimeout(timeout)
  }
}
try {
  await mkdir(profile, { recursive: true })
  await writeFile(
    join(profile, 'package.json'),
    JSON.stringify({
      name: 'whalemaid-complete-test',
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }),
  )
  await writeFile(
    join(profile, 'pnpm-workspace.yaml'),
    'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n',
  )
  await run(['plugin', '--profile', profileName, 'add', archive])
  assert.ok(
    !existsSync(join(profile, 'compatibility.json')),
    'The complete package must install without a compatibility exemption',
  )
  const installed = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.ok(installed.dsh.profile.bundles.includes('dsh-whalemaid'))
  assert.ok(
    !installed.dsh.profile.bundles.includes('@takboo/dsh-coopanion'),
    'one complete bundle owns both components',
  )
  const maid = JSON.parse(await readFile(join(profile, 'node_modules/dsh-whalemaid/package.json'), 'utf8'))
  const petDirectory = join(profile, 'node_modules/dsh-whalemaid/node_modules/@takboo/dsh-coopanion')
  const petManifest = join(petDirectory, 'package.json')
  const pet = JSON.parse(await readFile(petManifest, 'utf8'))
  assert.equal(maid.version, report.version)
  assert.equal(pet.version, report.companion.version)
  const lock = JSON.parse(await readFile(join(petDirectory, 'npm-shrinkwrap.json'), 'utf8'))
  assert.equal(pet.engines.dsh, maid.engines.dsh, 'DSH independently checks the nested pet row')
  assert.equal(pet.engines.dsh, report.companion.bundleDsh)
  assert.deepEqual(lock.packages[''].engines, pet.engines)
  assert.deepEqual(lock.packages[''].peerDependencies, pet.peerDependencies)
  for (const [name, range] of Object.entries(pet.peerDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(range, maid.engines.dsh, name)
  }
  for (const name of ['@deepseek-ai/dsh-home-paths', '@deepseek-ai/dsh-atomic-write']) {
    assert.equal(maid.peerDependencies[name], maid.engines.dsh)
    for (const base of [profile, join(profile, 'node_modules/dsh-whalemaid')])
      assert.ok(!existsSync(join(base, 'node_modules', name)), name + ' must come from DSH')
  }
  // An old profile link must never run when the complete bundle starts.
  const oldPet = join(root, 'old-pet')
  const scope = join(profile, 'node_modules/@takboo')
  const staleLink = join(scope, 'dsh-coopanion')
  await mkdir(oldPet)
  await mkdir(scope, { recursive: true })
  await writeFile(
    join(oldPet, 'package.json'),
    JSON.stringify({
      name: '@takboo/dsh-coopanion',
      version: '0.0.0',
      type: 'module',
      main: './index.js',
    }),
  )
  await writeFile(join(oldPet, 'index.js'), 'throw new Error("stale Coopanion was loaded");\n')
  await symlink(oldPet, staleLink, 'junction')
  const source = JSON.parse(
    await readFile(join(profile, 'node_modules/dsh-whalemaid/release-source.json'), 'utf8'),
  )
  if (report.sourceCommit) assert.equal(source.sourceCommit, report.sourceCommit)
  assert.deepEqual(source.companion, report.companion)
  const observer = join(root, 'observer')
  await mkdir(observer)
  await writeFile(
    join(observer, 'package.json'),
    '{"name":"complete-install-observer","type":"module","private":true}',
  )
  await writeFile(
    join(observer, 'index.mjs'),
    `export const inject = ['appReady', 'appExit', 'webServer', 'connection']
    export function apply(ctx) {
      ctx.effect(() => ctx.appReady.onReady(() => {
        const base = 'http://127.0.0.1:' + ctx.webServer.port + '/'
        const entries = []
        if (!ctx.connection.authenticatedUrl) ctx.emit(ctx.webServer, 'webserver/entry-url', base, entries)
        const url = ctx.connection.authenticatedUrl?.(base) ?? entries.find(entry => entry.open)?.url
        if (!url) throw new Error('No authenticated DSH web entry')
        process.send?.({ type: 'ready', url })
      }))
      ctx.effect(() => {
        const view = id => {
          const agent = ctx.get('agents').get(id)
          if (!agent) return {}
          const tools = agent.ctx.get('tools')
          const has = name => Boolean(tools.get(name, agent))
          return {
            preset: ctx.get('agentPresets').composedPreset(agent.ctx),
            goals: has('whaledot_goals_overview'), memory: has('whaledot_memory_list'),
            codex: has('codex'), files: ['read', 'write', 'edit', 'glob', 'grep'].every(has),
            shell: has(process.platform === 'win32' ? 'pwsh' : 'bash'),
          }
        }
        const handler = message => {
          if (message?.type === 'shutdown') ctx.appExit(0)
          if (message?.type === 'scopes') {
            try {
              process.send?.({type: 'scopes', companion: view(message.companion), ordinary: view(message.ordinary)})
            } catch (error) {
              process.send?.({type: 'scopes', error: String(error)})
            }
          }
        }
        process.on('message', handler)
        return () => process.off('message', handler)
      })
    }`,
  )
  await writeFile(
    join(profile, 'cordis.patch.yml'),
    `- insert:\n    - id: complete-observer\n      name: ${JSON.stringify(join(observer, 'index.mjs').replaceAll('\\', '/'))}\n- id: locale\n  config:\n    preference: en\n- id: ui-settings-models\n  config:\n    credentialOnboarding: false\n- id: ui-settings-general\n  config:\n    welcomeNoticeVersion: '2026-09-28.1'\n`,
  )
  host = spawn(process.execPath, [cli, '--profile', profileName, '--no-open', '--port', '0'], {
    cwd: root,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  for (const stream of [host.stdout, host.stderr])
    stream.on('data', (chunk) => {
      hostLog = (hostLog + chunk).slice(-16000)
    })
  const url = await new Promise((done, reject) => {
    const timeout = setTimeout(() => reject(new Error('Complete host startup timed out')), 120000)
    host.on('message', (m) => {
      if (m?.type === 'ready') {
        clearTimeout(timeout)
        done(m.url)
      }
    })
    host.once('exit', (code) => {
      clearTimeout(timeout)
      reject(new Error(`Complete host exited ${code}`))
    })
  })
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Verify that the panel and stage use DSH's owner admission on both sides of the 0.3 split.
  const origin = new URL(url).origin
  const statusUrl = origin + '/api/whaledot/status'
  const request = {
    type: 'client-request',
    rpcId: 'complete-install-status',
    method: 'whaledot/status',
    payload: {},
  }
  const anonymous = await globalThis.fetch(statusUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: origin },
    body: JSON.stringify(request),
  })
  assert.equal(anonymous.status, 401, 'the panel refuses anonymous requests')
  await page.goto(url)
  const untrusted = await page.request.post(statusUrl, {
    headers: { Origin: 'https://untrusted.invalid' },
    data: request,
  })
  assert.equal(untrusted.status(), 403, 'the panel refuses a different origin')
  const status = await page.request.post(statusUrl, { headers: { Origin: origin }, data: request })
  assert.equal(status.status(), 200, 'authenticated panel route must reach the host')
  const result = (await status.json()).result
  assert.ok(result.ok, JSON.stringify(result.error))
  assert.equal(result.value.version, report.version)
  assert.equal(result.value.coopanion, true, 'bundled pet service is available')
  const stage = await page.request.get(origin + '/api/coopanion/stage/1', { headers: { Origin: origin } })
  assert.equal(stage.status(), 200, 'authenticated pet stage must load')
  assert.match(stage.headers()['content-security-policy'], /sandbox allow-scripts/)
  // A fresh install shows the modal welcome once; it must load its artwork on demand and close cleanly.
  const welcome = page.locator('dialog.whalemaid-welcome[open]')
  await welcome.waitFor({ timeout: 60000 })
  await page.waitForFunction(() => {
    // Runs in the page; reach the DOM through globalThis so Node lint rules apply unchanged.
    const image = globalThis.document.querySelector('dialog.whalemaid-welcome img.whalemaid-welcome-art')
    return Boolean(image?.complete && image.naturalWidth > 0)
  })
  await mkdir('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/complete-welcome.png' })
  await welcome.getByRole('button', { name: /^(Get started|开始使用)$/ }).click()
  await welcome.waitFor({ state: 'detached' })
  const creation = await page.request.post(new URL('/api/session/create', page.url()).href, {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      type: 'client-request',
      rpcId: 'complete-install-session',
      method: 'session/create',
      payload: { args: { request: { cwd: root } } },
    },
  })
  const session = (await creation.json()).result
  assert.ok(session?.ok && session.value?.sessionId, JSON.stringify(session))
  await page.getByRole('button', { name: 'WhaleMaid', exact: true }).click()
  await page.getByRole('heading', { name: 'WhaleMaid', exact: true }).waitFor()
  await page.getByText(report.version, { exact: true }).waitFor()
  assert.equal(await page.getByRole('alert').count(), 0, 'WhaleMaid status API is healthy')
  const outline = await page
    .locator('main.whaledot-panel > section')
    .first()
    .evaluate((element) => {
      const style = globalThis.getComputedStyle(element)
      return { style: style.borderTopStyle, width: style.borderTopWidth }
    })
  assert.deepEqual(outline, { style: 'solid', width: '1px' }, 'panel border must resolve in the host theme')
  const current = await page.request.post(statusUrl, { headers: { Origin: origin }, data: request })
  const companion = (await current.json()).result.value.companion
  assert.equal(companion?.state, 'ready', companion?.message)
  assert.ok(companion.sessionId, 'the companion has its own session')
  await mkdir('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/complete-host.png' })
  // Simulate the workspace UI reconnecting its blank without naming a preset.
  // Checking the session header would miss a switch to the host default.
  const reconnect = await page.request.post(new URL('/api/session/create', page.url()).href, {
    headers: { Origin: origin },
    data: {
      type: 'client-request',
      rpcId: 'complete-install-reconnect',
      method: 'session/create',
      payload: {
        args: { request: { sessionId: companion.sessionId, cwd: join(home, 'whaledot', 'companion') } },
      },
    },
  })
  const reused = (await reconnect.json()).result
  assert.equal(reused?.value?.sessionId, companion.sessionId, JSON.stringify(reused))
  const readScopes = () =>
    new Promise((done, reject) => {
      const listener = (message) => {
        if (message?.type !== 'scopes') return
        clearTimeout(timer)
        host.off('message', listener)
        done(message)
      }
      const timer = setTimeout(() => {
        host.off('message', listener)
        reject(Error('Agent scope observation timed out'))
      }, 15000)
      host.on('message', listener)
      host.send({ type: 'scopes', companion: companion.sessionId, ordinary: session.value.sessionId })
    })
  const scopeDeadline = Date.now() + 15000
  let scopes = await readScopes()
  while (!scopes.error && scopes.companion.preset !== 'whaledot-companion' && Date.now() < scopeDeadline) {
    await new Promise((done) => setTimeout(done, 100))
    scopes = await readScopes()
  }
  await writeFile('artifacts/agent-scopes.json', JSON.stringify(scopes, null, 2))
  assert.ifError(scopes.error)
  assert.deepEqual(scopes.companion, {
    preset: 'whaledot-companion',
    goals: true,
    memory: true,
    codex: false,
    files: true,
    shell: true,
  })
  assert.deepEqual(scopes.ordinary, {
    preset: 'standard',
    goals: false,
    memory: false,
    codex: true,
    files: true,
    shell: true,
  })
  // Since Coopanion 0.5.9 the pet prepares its Electron runtime in the background (a first
  // run may download it, trying the official source and then the mirror for up to 240 s),
  // so its window and debug port appear some time after the host UI.
  const petDeadline = Date.now() + 300000
  let petPage
  while (!petPage) {
    try {
      petBrowser ??= await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
      petPage = petBrowser.contexts()[0]?.pages()[0]
    } catch (error) {
      if (Date.now() > petDeadline) throw error
    }
    if (!petPage) {
      assert.ok(Date.now() <= petDeadline, 'The native pet did not start within 300 s')
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }
  await petPage.waitForSelector('#pet[data-host-ready=true][data-character=whale][data-mode]')
  assert.ok(
    await petPage.locator('#pet').evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 20 && rect.height > 20
    }),
    'the installed character has rendered geometry',
  )
  await petPage.screenshot({ path: 'artifacts/complete-pet.png' })
  assert.deepEqual(errors, [])
  await browser.close()
  browser = undefined
  await petBrowser.close()
  petBrowser = undefined
  const exited = once(host, 'exit')
  host.send({ type: 'shutdown' })
  await exited
  host = undefined
  await run(['plugin', '--profile', profileName, 'remove', 'dsh-whalemaid'])
  const removed = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.ok(!removed.dsh.profile.bundles.includes('dsh-whalemaid'))
  await writeFile(
    'artifacts/complete-install.json',
    JSON.stringify(
      {
        platform: process.platform,
        dsh: runtime.version,
        version: report.version,
        sha256: report.sha256,
        companion: pet.version,
        singleBundle: true,
        hostUi: true,
        ownerAdmission: true,
        stage: true,
        companionSession: true,
        agentScopes: true,
        sessionCreated: true,
        nativePet: true,
        uninstalled: true,
        modelCalls: 0,
      },
      null,
      2,
    ),
  )
  console.log(
    'Complete installation passed: one bundle, both components, real host UI and native pet, clean removal; no model calls.',
  )
} catch (error) {
  await mkdir('artifacts', { recursive: true })
  await page?.screenshot({ path: 'artifacts/complete-install-failure.png' }).catch(() => {})
  if (page)
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 6000),
    )
  console.error(hostLog.replace(/([?&]token=)[^&\s]+/g, '$1[REDACTED]'))
  throw error
} finally {
  await browser?.close()
  await petBrowser?.close()
  if (host?.connected) {
    const exited = once(host, 'exit')
    host.send({ type: 'shutdown' })
    const timer = setTimeout(() => host.kill('SIGKILL'), 10000)
    await exited
    clearTimeout(timer)
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5 })
}
