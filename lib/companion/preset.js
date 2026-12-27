import { COMPANION_PRESET } from './service.js';
/**
 * Workspace reconnection can reuse a blank session under the host default.
 * The immutable header still names our preset, even when the live agent has
 * lost its persona and tools. Restore only our own current, unstarted blank.
 * DSH serializes select() and rechecks the turn boundary under its own lock.
 */
export function installCompanionPreset(ctx, current, log) {
    const agents = ctx.agents;
    const pending = new Set();
    const restore = (agent) => {
        if (!agent || pending.has(agent))
            return;
        const { session } = agent;
        const { header } = session;
        if (header.agentPreset !== COMPANION_PRESET ||
            header.origin ||
            header.parentSession ||
            session.id !== current())
            return;
        const presets = ctx.get('agentPresets');
        // Early 0.2 releases expose the same read-only state via projections.
        const legacy = !agents.turnBoundaryOf || !presets?.presetForSession
            ? ctx.get('sessionProjections')
            : undefined;
        const boundary = agents.turnBoundaryOf?.(session) ?? legacy?.stateOf(session, 'turnBoundary');
        const active = presets?.presetForSession
            ? presets.presetForSession(session)
            : legacy?.stateOf(session, 'agentPreset');
        if (!boundary ||
            boundary.lastTurn !== 0 ||
            boundary.openTurnStartSeq !== null ||
            !presets?.defaultId ||
            presets.defaultId === COMPANION_PRESET ||
            typeof presets.select !== 'function' ||
            active !== presets.defaultId)
            return;
        pending.add(agent);
        void presets
            .select(agent, COMPANION_PRESET)
            .catch((error) => log('companion preset restore unavailable', error))
            .finally(() => pending.delete(agent));
    };
    ctx.on('session/event', (session, event) => {
        if (String(event.type) === 'agent-preset/selected' && session.header.agentPreset === COMPANION_PRESET)
            restore(agents.get(session.id));
    });
    ctx.on('agent/created', ({ agent }) => {
        restore(agent);
        return undefined;
    });
    for (const agent of agents.list())
        restore(agent);
}
//# sourceMappingURL=preset.js.map