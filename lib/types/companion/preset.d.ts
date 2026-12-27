import type { Context } from '@deepseek-ai/cordis';
/**
 * Workspace reconnection can reuse a blank session under the host default.
 * The immutable header still names our preset, even when the live agent has
 * lost its persona and tools. Restore only our own current, unstarted blank.
 * DSH serializes select() and rechecks the turn boundary under its own lock.
 */
export declare function installCompanionPreset(ctx: Context, current: () => string | undefined, log: (message: string, error?: unknown) => void): void;
