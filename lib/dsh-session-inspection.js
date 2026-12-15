var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
/** DSH 0.3 keeps live lookups but no longer exposes the registry's roots(). */
export function isLiveRootAgent(ctx, agent) {
    const agents = ctx.get('agents');
    const { id, header } = agent.session;
    return (agents?.get(id) === agent &&
        (agents.roots === undefined || agents.roots().includes(agent)) &&
        header.origin !== 'subagent' &&
        !header.parentSession &&
        (header.delegationDepth ?? 0) === 0);
}
/** 0.2.1 uses SessionController.inspect. 0.2.2 moves point observations to SessionQueryEngine. */
export async function inspectSession(ctx, id, signal) {
    const env_1 = { stack: [], error: void 0, hasError: false };
    try {
        const controller = ctx.get('sessionController');
        if (controller?.inspect)
            return controller.inspect(id, signal);
        const query = ctx.get('sessionQuery');
        if (!query?.observeSession)
            throw Error('session-inspection-unavailable');
        const observation = __addDisposableResource(env_1, await query.observeSession(id, {
            projectionMode: 'none',
            ...(signal ? { signal } : {}),
        }), false);
        return { meta: observation.header, events: observation.events };
    }
    catch (e_1) {
        env_1.error = e_1;
        env_1.hasError = true;
    }
    finally {
        __disposeResources(env_1);
    }
}
/** Only documented absence codes permit replacement or an absent-session result. */
export function isMissingSession(error) {
    return (error instanceof Error &&
        (['ApiSessionNotFound', 'SessionPersistenceNotFoundError'].includes(error.name) ||
            ('code' in error && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND')));
}
//# sourceMappingURL=dsh-session-inspection.js.map