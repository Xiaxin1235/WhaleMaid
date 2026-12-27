import type { Locale } from './i18n/index.js'

/**
 * The welcome dialog shows once per release listed here. When a release has
 * notable changes, bump this value and replace the notes alongside CHANGELOG.
 * Leave it unchanged for a release that needs no announcement.
 */
export const WELCOME_RELEASE = '1.8.0'

/** Short what's-new notes for WELCOME_RELEASE, three to five lines each. */
export const WELCOME_NOTES: Record<Locale, readonly string[]> = {
  'zh-CN': [
    '支持 DSH 0.4.0-rc.1，保留原有 0.2 和 0.3 系列兼容性。',
    '面板使用新版认证服务，继续校验登录身份和请求来源。',
    '完整包内置的 Coopanion 0.6.7 可在新版中启用，无需另装桌宠或放宽兼容性检查。',
  ],
  en: [
    'WhaleMaid now supports DSH 0.4.0-rc.1 and retains support for earlier 0.2 and 0.3 hosts.',
    'The panel uses the new authentication service and keeps owner and origin checks.',
    'Bundled Coopanion 0.6.7 starts on the new host without a separate install or a compatibility exemption.',
  ],
}
