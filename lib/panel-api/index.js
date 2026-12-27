import { welcomeArt, worldArt } from '../welcome-art.js';
import { WorldPreferencePatchSchema, WorldPreferencesSchema } from '#whalemaid/core';
import { EmptyRequestSchema, WorldArtSchema, WorldViewSchema } from './contract.js';
import { RadarPreviewSchema, RadarSettingsSchema, RadarSubscribeSchema, GoalIdSchema } from '#whalemaid/core';
import { defaultInitiativeSettings, InitiativeSettingsSchema, WELCOME_RELEASE } from '#whalemaid/core';
import { MemoryTextSchema, MemoryScopeSchema } from '#whalemaid/core';
import { NotificationPreferencesSchema } from '#whalemaid/core';
import { NotificationCenterRequestSchema, NotificationCenterSchema, RouteSuggestionSchema, ReminderSchema, } from './contract.js';
import { exportTrace } from '../autopilot/trace.js';
import { SetAutopilotSchema, TraceRequestSchema, TraceResponseSchema } from './contract.js';
import { z } from 'zod';
import { VerifyTaskSchema, ResolveDecisionSchema, VerificationLogSchema } from './contract.js';
import { ExecuteNextSchema, ExecuteResultSchema, PANEL_CHANNEL, PANEL_PREFIX, PausedSchema, RevokeScopeSchema, TakeoverSchema, StatusSchema, CompanionRebuildSchema, PANEL_METHODS, WelcomeStatusSchema, WelcomeArtRequestSchema, WelcomeArtSchema, DraftStartedSchema, DraftStatusSchema, ProjectFactsSchema, GoalDetailSchema, ConfirmResultSchema, InitiativePanelSchema, InitiativeSettingsPatchSchema, InitiativeRestoreSchema, InitiativeFindingRequestSchema, InitiativeEvidenceResponseSchema, InitiativeDeleteSchema, RadarCredentialRequest, RadarDetailSchema, } from './contract.js';
import { CodexPanelSchema, CodexSettingsSchema } from '../codex/contract.js';
import { EverydayApprovalPanelSchema, EverydayApprovalSettingsSchema } from '../everyday-approval/contract.js';
import { status, goals, languagePatch, LanguageResponseSchema, failure, panelError } from './handlers.js';
/** Peer is supplied by Connection after admission, never accepted from a payload. */
export function createPanelHandler(runtime) {
    return async (method, input, signal, peer) => {
        let result;
        if (!peer || peer.principal.kind !== 'owner' || peer.signal.aborted) {
            return {
                ok: false,
                error: { ...panelError('whaledot/unauthorized', 'Authenticated owner required').error, details: {} },
            };
        }
        try {
            signal.throwIfAborted();
            switch (method) {
                case 'world':
                    EmptyRequestSchema.parse(input);
                    result = WorldViewSchema.parse(runtime.mansion.snapshot());
                    break;
                case 'world-preferences':
                    result = WorldPreferencesSchema.parse(runtime.mansion.update(WorldPreferencePatchSchema.parse(input)));
                    break;
                case 'world-art':
                    EmptyRequestSchema.parse(input);
                    result = WorldArtSchema.parse(runtime.mansion?.preferences().enabled ? await worldArt() : {});
                    break;
                case 'welcome-status':
                    z.strictObject({}).parse(input);
                    result = WelcomeStatusSchema.parse({
                        ...(runtime.welcome?.welcomeStatus(WELCOME_RELEASE) ?? { show: false, firstRun: false }),
                        release: WELCOME_RELEASE,
                        language: runtime.snapshot().language,
                    });
                    break;
                case 'welcome-art': {
                    const src = await welcomeArt(WelcomeArtRequestSchema.parse(input).kind);
                    result = WelcomeArtSchema.parse(src ? { src } : {});
                    break;
                }
                case 'welcome-seen':
                    z.strictObject({}).parse(input);
                    runtime.welcome?.markWelcomeSeen(WELCOME_RELEASE);
                    result = { ok: true };
                    break;
                case 'codex':
                    z.strictObject({}).parse(input);
                    result = CodexPanelSchema.parse(await runtime.codex.panel());
                    break;
                case 'codex-settings':
                    result = CodexPanelSchema.parse(await runtime.codex.settings(CodexSettingsSchema.parse(input)));
                    break;
                case 'everyday-approvals':
                    z.strictObject({}).parse(input);
                    result = EverydayApprovalPanelSchema.parse(runtime.everydayApprovals.panel());
                    break;
                case 'everyday-approval-settings':
                    result = EverydayApprovalPanelSchema.parse(runtime.everydayApprovals.settings(EverydayApprovalSettingsSchema.parse(input)));
                    break;
                case 'daily-brief':
                    z.strictObject({}).parse(input);
                    result = runtime.brief.panel();
                    break;
                case 'daily-brief-settings': {
                    const q = z.strictObject({ enabled: z.boolean() }).parse(input);
                    await runtime.setDailyBrief(q.enabled);
                    result = q;
                    break;
                }
                case 'initiative':
                    z.strictObject({}).parse(input);
                    result = InitiativePanelSchema.parse(runtime.initiative.panel());
                    break;
                case 'initiative-settings':
                    result = InitiativeSettingsSchema.parse(await runtime.setInitiative(InitiativeSettingsPatchSchema.parse(input)));
                    break;
                case 'initiative-evidence':
                    result = InitiativeEvidenceResponseSchema.parse(runtime.initiative.evidence(InitiativeFindingRequestSchema.parse(input).id));
                    break;
                case 'initiative-delete':
                    result = { deleted: runtime.initiative.delete(InitiativeDeleteSchema.parse(input).id) };
                    break;
                case 'initiative-restore':
                    runtime.initiative.restore(InitiativeRestoreSchema.parse(input));
                    result = { restored: true };
                    break;
                case 'radar-detail':
                case 'radar-check': {
                    const { goalId } = z.strictObject({ goalId: GoalIdSchema }).parse(input);
                    if (method === 'radar-check')
                        await runtime.radar.check(goalId, true);
                    const detail = await runtime.radar.detail(goalId);
                    const router = runtime.notificationRouter;
                    const notice = detail.hold && router?.initiative?.conflictNotice(goalId);
                    result = RadarDetailSchema.parse({
                        ...detail,
                        ...(notice && router ? { conflict: { suggestions: router.options(notice) } } : {}),
                    });
                    break;
                }
                case 'radar-preview':
                    result = RadarPreviewSchema.parse(await runtime.radar.preview(ExecuteNextSchema.parse(input).goalId));
                    break;
                case 'radar-subscribe':
                    result = RadarDetailSchema.parse(await runtime.radar.subscribe(RadarSubscribeSchema.parse(input)));
                    break;
                case 'radar-settings':
                    result = RadarSettingsSchema.parse(await runtime.setRadar(RadarSettingsSchema.parse(input)));
                    break;
                case 'radar-credential':
                    result = await runtime.radar.setCredential(RadarCredentialRequest.parse(input).token);
                    break;
                case 'radar-excerpt':
                    result = await runtime.radar.excerpt(InitiativeFindingRequestSchema.parse(input).id, signal);
                    break;
                case 'companion-archives':
                    z.strictObject({}).parse(input);
                    result = runtime.archives.view();
                    break;
                case 'companion-restore': {
                    const q = z
                        .strictObject({ confirm: z.literal(true), id: z.string().min(1).max(200).optional() })
                        .parse(input);
                    result = await runtime.archives.restore(q.id);
                    break;
                }
                case 'companion-archive-settings': {
                    const q = z.strictObject({ enabled: z.boolean() }).parse(input);
                    await runtime.setArchiveEarlier(q.enabled);
                    result = q;
                    break;
                }
                case 'recall-list':
                    z.strictObject({}).parse(input);
                    result = runtime.recall.panelList();
                    break;
                case 'recall-delete': {
                    const q = z.strictObject({ id: z.string().min(1).max(200) }).parse(input);
                    await runtime.recall.remove(q.id);
                    result = { deleted: true };
                    break;
                }
                case 'recall-clear':
                    z.strictObject({ confirm: z.literal(true) }).parse(input);
                    await runtime.recall.remove();
                    result = { deleted: true };
                    break;
                case 'recall-settings': {
                    const q = z
                        .strictObject({ enabled: z.boolean().optional(), summarize: z.boolean().optional() })
                        .parse(input);
                    await runtime.setRecallSettings(q);
                    result = q;
                    break;
                }
                case 'companion-drafts':
                    z.strictObject({}).parse(input);
                    result = runtime.intake.companionDrafts(peer);
                    break;
                case 'companion-action-events':
                    z.strictObject({}).parse(input);
                    result = runtime
                        .autopilot.store.autopilotEvents.list()
                        .filter((e) => e.actor === 'companion-proposal')
                        .slice(-20);
                    break;
                case 'memory-proposals': {
                    const query = z.strictObject({ goalId: z.string().optional() }).parse(input);
                    result = runtime.memoryDrafts.list().filter((p) => !query.goalId || p.goalId === query.goalId);
                    break;
                }
                case 'memory-proposal-resolve': {
                    const q = z
                        .strictObject({
                        id: z.string().min(1),
                        choice: z.enum(['confirm', 'decline']),
                        text: MemoryTextSchema.optional(),
                    })
                        .parse(input);
                    result = runtime.memoryDrafts.resolve(q.id, q.choice, q.text, 'panel');
                    break;
                }
                case 'memories-consolidate': {
                    const q = z.strictObject({ scope: MemoryScopeSchema }).parse(input);
                    result = await runtime.memoryDrafts.consolidate(q.scope);
                    break;
                }
                case 'memory-draft-settings': {
                    const q = z.strictObject({ enabled: z.boolean() }).parse(input);
                    await runtime.setDraftProjectLessons(q.enabled);
                    result = q;
                    break;
                }
                case 'memories-list': {
                    const query = z.strictObject({ includeArchived: z.boolean().optional() }).parse(input);
                    result = runtime.memory.panelList(query.includeArchived);
                    break;
                }
                case 'memory-update': {
                    const q = z
                        .strictObject({ id: z.string().min(1), version: z.int().positive(), text: MemoryTextSchema })
                        .parse(input);
                    result = runtime.memory.update(q.id, q.version, { text: q.text });
                    break;
                }
                case 'memory-archive':
                case 'memory-restore': {
                    const q = z.strictObject({ id: z.string().min(1), version: z.int().positive() }).parse(input);
                    result = runtime.memory.update(q.id, q.version, {
                        status: method === 'memory-archive' ? 'archived' : 'active',
                    });
                    break;
                }
                case 'memory-delete': {
                    const q = z
                        .strictObject({ id: z.string().min(1), version: z.int().positive(), confirm: z.literal(true) })
                        .parse(input);
                    const row = runtime.memory.store.memories.get(q.id);
                    if (!row || row.version !== q.version)
                        throw Error('stale-version');
                    runtime.memory.store.memories.delete(q.id);
                    result = { deleted: true };
                    break;
                }
                case 'memories-export': {
                    const q = z.strictObject({ format: z.enum(['markdown', 'json']) }).parse(input);
                    result = runtime.memory.export(q.format);
                    break;
                }
                case 'notification-center': {
                    const query = NotificationCenterRequestSchema.parse(input);
                    result = NotificationCenterSchema.parse(runtime.notifier.center(query.goalId));
                    break;
                }
                case 'notification-preferences': {
                    const preferences = NotificationPreferencesSchema.parse(input);
                    runtime.notifier.store.setNotificationPreferences(preferences);
                    result = preferences;
                    break;
                }
                case 'route-suggestion': {
                    const r = await runtime.notificationRouter.route({
                        ...RouteSuggestionSchema.parse(input),
                        source: 'panel',
                        peer,
                    });
                    result = r;
                    break;
                }
                case 'remind-notification':
                    runtime.notificationRouter.remind(ReminderSchema.parse(input).notificationId);
                    result = { ok: true };
                    break;
                case 'notification-navigation': {
                    z.strictObject({}).parse(input);
                    result =
                        runtime
                            .notifier.store.notificationChoices.list()
                            .filter((c) => c.source === 'inbox' &&
                            c.result === 'succeeded' &&
                            ['open-panel', 'view-diff', 'open-goal', 'open-decision', 'evidence'].includes(c.action) &&
                            c.at > Date.now() - 300000)
                            .at(-1) ?? null;
                    break;
                }
                case 'set-autopilot':
                    result = runtime.autopilot.setAutopilot(SetAutopilotSchema.parse(input));
                    break;
                case 'export-trace':
                    result = TraceResponseSchema.parse(exportTrace(runtime.autopilot.store, TraceRequestSchema.parse(input).goalId));
                    break;
                case 'verify-task':
                    result = await runtime.verification.verifyTask(VerifyTaskSchema.parse(input).taskId);
                    break;
                case 'reconcile-task':
                    result = await runtime.verification.reconcileTask(VerifyTaskSchema.parse(input).taskId);
                    break;
                case 'resolve-decision': {
                    const { notificationId, choice, ...extra } = ResolveDecisionSchema.parse(input);
                    const r = await runtime.notificationRouter.routeChoice(notificationId, choice, peer, extra);
                    if (!r.ok)
                        return {
                            ok: false,
                            error: {
                                ...panelError('whaledot/notification-choice-rejected', r.reason ?? 'option-rejected').error,
                                details: {},
                            },
                        };
                    result = r;
                    break;
                }
                case 'verification-log': {
                    const { runId, phase, index } = VerificationLogSchema.parse(input);
                    result = await runtime.verification.logTail(runId, phase, index);
                    break;
                }
                case 'execute-next': {
                    const { goalId } = ExecuteNextSchema.parse(input);
                    result = ExecuteResultSchema.parse(await runtime.execution.executeNextTask(goalId, { kind: 'panel', peer }));
                    break;
                }
                case 'draft-goal':
                    result = DraftStartedSchema.parse(runtime.intake.start(input, peer));
                    break;
                case 'draft-status':
                    result = DraftStatusSchema.parse(await runtime.intake.preparedStatus(input, peer));
                    break;
                case 'cancel-draft':
                    result = runtime.intake.cancel(input, peer);
                    break;
                case 'project-facts':
                    result = ProjectFactsSchema.parse(await runtime.intake.project(input, peer));
                    break;
                case 'confirm-goal':
                    result = ConfirmResultSchema.parse(await runtime.intake.confirm(input, peer));
                    break;
                case 'reauthorize-goal':
                    result = GoalDetailSchema.parse(await runtime.intake.reauthorize(input, peer));
                    break;
                case 'goal-detail':
                    result = GoalDetailSchema.parse(runtime.intake.detail(input, peer));
                    break;
                case 'set-goal-paused':
                    result = GoalDetailSchema.parse(runtime.intake.setPaused(input, peer));
                    break;
                case 'status':
                    result = status(input, runtime.snapshot());
                    break;
                case 'goals':
                    result = goals(input, runtime.goals());
                    break;
                case 'set-paused': {
                    const patch = PausedSchema.parse(input);
                    runtime.setPaused(patch.paused);
                    result = PausedSchema.parse(patch);
                    break;
                }
                case 'companion-rebuild': {
                    CompanionRebuildSchema.parse(input);
                    if (!runtime.rebuildCompanion)
                        throw new Error('companion-unavailable');
                    await runtime.rebuildCompanion();
                    result = StatusSchema.parse(runtime.snapshot());
                    break;
                }
                case 'takeover-store': {
                    TakeoverSchema.parse(input);
                    runtime.takeoverStore();
                    result = StatusSchema.parse(runtime.snapshot());
                    break;
                }
                case 'revoke-scope': {
                    const patch = RevokeScopeSchema.parse(input);
                    runtime.revokeScope(patch.scopeId, peer);
                    result = RevokeScopeSchema.parse(patch);
                    break;
                }
                case 'language': {
                    const patch = languagePatch(input);
                    await runtime.setLanguage(patch);
                    result = LanguageResponseSchema.parse(patch);
                    break;
                }
                default:
                    return {
                        ok: false,
                        error: { ...panelError('whaledot/not-found', 'Unknown panel method').error, details: {} },
                    };
            }
            return { ok: true, value: result };
        }
        catch (error) {
            runtime.logFailure?.(method, error);
            return { ok: false, error: { ...failure(error).error, details: {} } };
        }
    };
}
export function installPanelApi(ctx, snapshot, storage) {
    const settingsEntryId = ctx.fiber.entry?.options.id;
    ctx.inject(['connection'], (child) => {
        const runtime = {
            snapshot,
            ...storage,
            async setRadar(next) {
                const settings = child.get('settings');
                const form = settings?.describe().find((form) => form.ns === settingsEntryId);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                await settings.update(form.ns, { radar: next }, form.revision);
                storage.radar?.controlsChanged();
                storage.initiative?.refresh();
                return next;
            },
            async setInitiative(patch) {
                const initiative = storage.initiative;
                const settings = child.get('settings');
                const form = settings?.describe().find((form) => form.ns === settingsEntryId);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                const next = patch.kind === 'reset' ? defaultInitiativeSettings() : initiative.settings();
                if (patch.kind === 'enabled')
                    next.enabled = patch.value;
                if (patch.kind === 'brief')
                    next.channels.brief = patch.value;
                if (patch.kind === 'cards')
                    next.channels.cards = patch.value;
                if (patch.kind === 'asks')
                    next.channels.asks = patch.value;
                if (patch.kind === 'journal')
                    next.companion.journal = patch.value;
                if (patch.kind === 'limits')
                    next.limits = patch.value;
                if (patch.kind === 'detector-enabled')
                    next.detectors[patch.detector].enabled = patch.value;
                if (patch.kind === 'detector-level')
                    next.detectors[patch.detector].maxLevel = patch.value;
                await settings.update(form.ns, { initiative: next }, form.revision);
                initiative.refresh();
                void storage.notifier?.sweep().catch((error) => storage.logFailure?.('initiative-settings', error));
                return next;
            },
            async setDailyBrief(enabled) {
                const settings = child.get('settings');
                const editor = child.get('configEditor');
                const entry = editor?.entries().find((entry) => entry.fiber === ctx.fiber);
                const form = settings?.describe().find((form) => form.ns === entry?.options.id);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                const value = z
                    .object({
                    companion: z
                        .object({ dailyBrief: z.object({}).passthrough().optional() })
                        .passthrough()
                        .optional(),
                })
                    .passthrough()
                    .parse(form.value);
                await settings.update(form.ns, { companion: { ...value.companion, dailyBrief: { ...value.companion?.dailyBrief, enabled } } }, form.revision);
            },
            async setArchiveEarlier(enabled) {
                const settings = child.get('settings');
                const editor = child.get('configEditor');
                const entry = editor?.entries().find((entry) => entry.fiber === ctx.fiber);
                const form = settings?.describe().find((form) => form.ns === entry?.options.id);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                const value = z
                    .object({ companion: z.object({}).passthrough().optional() })
                    .passthrough()
                    .parse(form.value);
                await settings.update(form.ns, { companion: { ...value.companion, archiveEarlier: enabled } }, form.revision);
            },
            async setRecallSettings(patch) {
                const settings = child.get('settings');
                const editor = child.get('configEditor');
                const entry = editor?.entries().find((entry) => entry.fiber === ctx.fiber);
                const form = settings?.describe().find((form) => form.ns === entry?.options.id);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                const value = z
                    .object({
                    companion: z
                        .object({ recall: z.object({}).passthrough().optional() })
                        .passthrough()
                        .optional(),
                })
                    .passthrough()
                    .parse(form.value);
                await settings.update(form.ns, { companion: { ...value.companion, recall: { ...value.companion?.recall, ...patch } } }, form.revision);
            },
            async setDraftProjectLessons(enabled) {
                const settings = child.get('settings');
                const editor = child.get('configEditor');
                const entry = editor?.entries().find((entry) => entry.fiber === ctx.fiber);
                const form = settings?.describe().find((form) => form.ns === entry?.options.id);
                if (!form || !settings)
                    throw Error('settings-unavailable');
                const value = z
                    .object({
                    companion: z
                        .object({ memory: z.object({}).passthrough().optional() })
                        .passthrough()
                        .optional(),
                })
                    .passthrough()
                    .parse(form.value);
                await settings.update(form.ns, {
                    companion: {
                        ...value.companion,
                        memory: { ...value.companion?.memory, draftProjectLessons: enabled },
                    },
                }, form.revision);
            },
            async setLanguage(patch) {
                const settings = child.get('settings');
                // Match the exact plugin fiber, not a hard-coded profile entry name.
                const editor = child.get('configEditor');
                const entry = editor?.entries().find((entry) => entry.fiber === ctx.fiber);
                const form = settings?.describe().find((form) => form.ns === entry?.options.id);
                if (!settings || !form)
                    throw new Error('Settings form unavailable');
                await settings.update(form.ns, patch, form.revision);
            },
        };
        const mount = (owner) => {
            for (const method of PANEL_METHODS) {
                owner.effect(() => owner.connection.fetch.register(createPanelRoute(method, runtime, (request) => owner.connection.admit(request))));
            }
        };
        // Connection.admit checks the caller's injections. Resolve the associated service
        // only after Connection starts. DSH 0.4 uses a colon, 0.3 a dot, and 0.2 has
        // authentication built into Connection itself.
        const authentication = ['connection:authentication', 'connection.authentication'].find((key) => child.get(key));
        if (authentication)
            child.inject(['connection', authentication], mount);
        else
            mount(child);
    });
}
/** Exact Connection routes coexist with Gateway's exclusive /api interceptor. */
export function createPanelRoute(method, runtime, admit) {
    const endpoint = `${PANEL_PREFIX}/${method}`;
    const envelope = z.strictObject({
        type: z.literal('client-request'),
        rpcId: z.string().min(1).max(128),
        method: z.literal(endpoint),
        payload: z.unknown(),
    });
    const handler = createPanelHandler(runtime);
    return {
        path: `${PANEL_CHANNEL}/${endpoint}`,
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
            // The Web bridge already admitted an owner. Reuse its own admission API to obtain
            // the exact live peer (browser or API), never derive identity from the JSON body.
            const admission = admit(request);
            if ('rejection' in admission)
                return Response.json(panelError('whaledot/unauthorized', 'Authenticated owner required'), {
                    status: admission.rejection,
                });
            const parsed = envelope.safeParse(await request.json().catch(() => undefined));
            if (!parsed.success)
                return Response.json(panelError('whaledot/invalid-input', 'Invalid panel request'), { status: 400 });
            const result = await handler(method, parsed.data.payload, request.signal, admission.peer);
            return Response.json({ type: 'server-response', rpcId: parsed.data.rpcId, result });
        },
    };
}
//# sourceMappingURL=index.js.map