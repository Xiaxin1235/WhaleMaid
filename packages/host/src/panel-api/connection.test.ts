import { createServer } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import * as connection from '@deepseek-ai/dsh-client-connection'
import { expect, test, vi } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { installPanelApi } from './index.js'
import { snapshot } from '../../tests/panel-fixture.js'

async function startConnection(ctx: Context) {
  const records = new Map<string, unknown>()
  ctx.provide('credentials', {
    async modifyRecord(key: string, update: (record: unknown) => Promise<unknown>) {
      const record = await update(records.get(key))
      if (record !== undefined) records.set(key, record)
      return records.get(key)
    },
    async readRecord(key: string) {
      return records.get(key)
    },
  })
  if (Object.hasOwn(connection, 'ConnectionAuthentication')) {
    // DSH 0.3 authenticates on the web server before the route receives its peer.
    const web = '@deepseek-ai/dsh-host-webserver'
    const token = '@deepseek-ai/dsh-host-authentication-token'
    const { WebServer } = await import(web)
    const { apply } = await import(token)
    await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 }).await()
    await connection.apply(ctx)
    await apply(ctx, { cookieMaxAgeDays: 1 })
    const base = (ctx.get('webServer') as { getOrigin(): string }).getOrigin()
    const entries: { url: string }[] = []
    const webCtx = ctx as Context & {
      emit(event: 'webserver/entry-url', baseUrl: string, output: { url: string }[]): void
    }
    webCtx.emit('webserver/entry-url', base + '/', entries)
    expect(entries).toHaveLength(1)
    return { base, login: entries[0]!.url }
  }

  // Older SDKs sign the index cookie and check the HTTP request inside Connection.
  const routes = new Map<string, (req: IncomingMessage, res: ServerResponse) => Promise<void>>()
  ctx.provide('webServer', {
    host: '127.0.0.1',
    protocol: 'http:',
    register(route: { path: string; handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> }) {
      routes.set(route.path, route.handler)
      return () => {
        routes.delete(route.path)
      }
    },
  })
  await connection.apply(ctx)
  const legacy = ctx.connection as typeof ctx.connection & {
    authorizeIndex(req: IncomingMessage, res: ServerResponse): boolean
    authenticatedUrl(url: string): string
  }
  const server = createServer((req, res) => {
    if (req.method === 'GET') legacy.authorizeIndex(req, res)
    else void routes.get('/api')!(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  ctx.effect(() => () => new Promise<void>((resolve) => server.close(() => resolve())))
  const address = server.address() as { port: number }
  const base = 'http://127.0.0.1:' + address.port
  return { base, login: legacy.authenticatedUrl(base + '/') }
}

test('real DSH Connection refuses unauthenticated HTTP before dispatch; its signed cookie admits owner', async () => {
  const ctx = new Context()
  const read = vi.fn(() => snapshot),
    write = vi.fn()
  try {
    const { base, login } = await startConnection(ctx)
    // Exercise the actual plugin scope. Registering routes on the root context
    // would hide missing authentication injections in newer Cordis versions.
    await ctx
      .plugin({
        name: 'whalemaid-panel-test',
        apply(child: Context) {
          installPanelApi(child, read, {
            goals: () => [],
            setPaused: write,
            revokeScope: write,
            takeoverStore: write,
          })
        },
      })
      .await()
    const request = (cookie?: string, origin?: string, method = 'status', payload: unknown = {}) =>
      fetch(`${base}/api/whaledot/${method}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
          ...(origin ? { origin } : {}),
        },
        body: JSON.stringify({
          type: 'client-request',
          rpcId: 'test',
          method: `whaledot/${method}`,
          payload,
        }),
      })
    const denied = await request()
    expect(denied.status).toBe(401)
    expect(await denied.text()).toBe('unauthorized')
    expect((await request(undefined, undefined, 'set-paused', { paused: true })).status).toBe(401)
    expect((await request(undefined, undefined, 'revoke-scope', { scopeId: 'scope_1' })).status).toBe(401)
    expect(read).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
    const response = await fetch(login, { redirect: 'manual' })
    expect(response.status).toBe(303)
    const cookie = response.headers.get('set-cookie')?.split(';')[0]
    expect(cookie).toBeTruthy()
    const accepted = await request(cookie)
    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({ result: { ok: true, value: snapshot } })
    expect((await request(cookie, 'http://untrusted.invalid')).status).toBe(403)
    expect(
      await (await request(cookie, undefined, 'set-paused', { paused: true, extra: 1 })).json(),
    ).toMatchObject({
      result: { ok: false, error: { code: 'whaledot/invalid-input' } },
    })
    expect(write).not.toHaveBeenCalled()
    expect(await (await request(cookie, undefined, 'set-paused', { paused: true })).json()).toMatchObject({
      result: { ok: true, value: { paused: true } },
    })
    expect(write).toHaveBeenCalledWith(true)
    expect(
      await (await request(cookie, undefined, 'revoke-scope', { scopeId: 'scope_1' })).json(),
    ).toMatchObject({
      result: { ok: true, value: { scopeId: 'scope_1' } },
    })
  } finally {
    await ctx.fiber.dispose()
  }
})
