import { describe, expect, test, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { COMPANION_PRESET } from './service.js'
import { installCompanionPreset } from './preset.js'

function fixture(
  overrides: {
    owner?: string
    origin?: string
    parentSession?: string
    header?: string
    lastTurn?: number
    openTurnStartSeq?: number
    active?: string
    defaultId?: string
    cold?: boolean
    old?: boolean
    projections?: boolean
    fail?: boolean
  } = {},
) {
  const session = {
    id: 'companion',
    header: {
      agentPreset: overrides.header ?? COMPANION_PRESET,
      origin: overrides.origin,
      parentSession: overrides.parentSession,
    },
  }
  const agent = { session }
  let active = overrides.active ?? 'standard'
  const select = vi.fn(async (_agent: unknown, id: string) => {
    if (overrides.fail) throw Error('locked')
    active = id
    emit()
    return id
  })
  const presets = {
    defaultId: overrides.defaultId ?? 'standard',
    presetForSession: overrides.old ? undefined : () => active,
    select,
  }
  const projections = {
    stateOf: (_session: unknown, key: string) =>
      key === 'agentPreset' ? active : { lastTurn: overrides.lastTurn ?? 0, openTurnStartSeq: null },
  }
  const agents = {
    list: () => (overrides.cold ? [agent] : []),
    get: (id: string) => (id === session.id ? agent : undefined),
    turnBoundaryOf: overrides.old
      ? undefined
      : () => ({ lastTurn: overrides.lastTurn ?? 0, openTurnStartSeq: overrides.openTurnStartSeq ?? null }),
  }
  const events = new Map<string, (...args: unknown[]) => void>()
  const ctx = {
    agents,
    get: (id: string) =>
      id === 'agentPresets'
        ? presets
        : id === 'sessionProjections' && overrides.projections
          ? projections
          : undefined,
    on: (event: string, handler: (...args: unknown[]) => void) => events.set(event, handler),
  } as unknown as Context
  const log = vi.fn()
  function emit(type = 'agent-preset/selected') {
    events.get('session/event')?.(session, { type })
  }
  installCompanionPreset(ctx, () => overrides.owner ?? 'companion', log)
  return { agent, select, log, emit, create: () => events.get('agent/created')?.({ agent }) }
}

describe('workspace reconnection and the companion preset', () => {
  test('restores only a defaulted blank and ignores its own selection event', async () => {
    const f = fixture()
    f.emit('session/title')
    expect(f.select).not.toHaveBeenCalled()
    f.emit()
    f.create()
    await Promise.resolve()
    f.emit()
    expect(f.select).toHaveBeenCalledExactlyOnceWith(f.agent, COMPANION_PRESET)
    expect(f.log).not.toHaveBeenCalled()
  })
  test('handles hydrated and newly attached agents under a custom host default', () => {
    const live = fixture({ active: 'chat', defaultId: 'chat', cold: true })
    const loaded = fixture()
    loaded.create()
    for (const f of [live, loaded])
      expect(f.select).toHaveBeenCalledExactlyOnceWith(f.agent, COMPANION_PRESET)
  })
  test.each([
    { owner: 'other' },
    { header: 'standard' },
    { origin: 'subagent' },
    { parentSession: 'parent' },
    { lastTurn: 1 },
    { openTurnStartSeq: 0 },
    { active: 'minimal' },
    { active: COMPANION_PRESET },
    { defaultId: COMPANION_PRESET },
    { old: true },
    { old: true, projections: true, lastTurn: 1 },
  ])('leaves other and locked sessions untouched %j', (options) => {
    const f = fixture(options)
    f.create()
    f.emit()
    expect(f.select).not.toHaveBeenCalled()
  })
  test('reads the 0.2 session projections when direct accessors are unavailable', () => {
    const f = fixture({ old: true, projections: true })
    f.emit()
    expect(f.select).toHaveBeenCalledExactlyOnceWith(f.agent, COMPANION_PRESET)
  })
  test('accepts a host lock without retrying or writing to the transcript', async () => {
    const f = fixture({ fail: true })
    f.emit()
    f.emit()
    await vi.waitFor(() => expect(f.log).toHaveBeenCalledTimes(1))
    expect(f.select).toHaveBeenCalledTimes(1)
  })
})
