import type { Locale } from './i18n/index.js'

/**
 * The welcome dialog shows once per release listed here. When a release has
 * notable changes, bump this value and replace the notes alongside CHANGELOG.
 * Leave it unchanged for a release that needs no announcement.
 */
export const WELCOME_RELEASE = '1.7.0'

/** Short what's-new notes for WELCOME_RELEASE, three to five lines each. */
export const WELCOME_NOTES: Record<Locale, readonly string[]> = {
  'zh-CN': [
    '支持 DSH 0.3.0-rc.1 和 rc.2，保留原有 0.2 系列兼容性。',
    '修复更新 Harness 后面板无法读取状态、目标和通知的问题。',
    '完整包内置 Coopanion 0.6.7，恢复大肥鱼续聊和宅邸舞台。',
  ],
  en: [
    'WhaleMaid now supports DSH 0.3.0-rc.1 and rc.2 alongside the existing 0.2 hosts.',
    'The panel can load status, goals and notifications after the Harness update.',
    'Bundled Coopanion 0.6.7 restores chat from the desktop pet and the mansion stage.',
  ],
}
