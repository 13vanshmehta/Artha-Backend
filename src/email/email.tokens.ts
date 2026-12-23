/**
 * Artha Email System Design Tokens
 * Premium, minimalist fintech design system optimized for cross-client HTML email rendering.
 */
export const EMAIL_DESIGN_TOKENS = {
  colors: {
    // Brand Colors
    primaryNavy: '#000000',
    secondaryBlue: '#111827',
    lightBlueSurface: '#FFFFFF',
    accentBlue: '#111827',
    accentStrip: '#FFFFFF',
    warmSurface: '#FFFFFF',
    warmBorder: '#E5E7EB',
    footerBg: '#FFFFFF',

    // Surfaces & Neutrals
    emailBackground: '#FFFFFF',
    cardBackground: '#FFFFFF',
    border: '#E5E7EB',
    divider: '#E5E7EB',

    // Typography
    textPrimary: '#111111',
    textSecondary: '#4B5563',
    textMuted: '#6B7280',
    textInverse: '#FFFFFF',

    // Semantic States
    success: '#047857',
    successSurface: '#F9FAFB',
    successBorder: '#E5E7EB',
    warning: '#92400E',
    warningSurface: '#F9FAFB',
    warningBorder: '#E5E7EB',
    danger: '#991B1B',
    dangerSurface: '#F9FAFB',
    dangerBorder: '#E5E7EB',
    infoSurface: '#F9FAFB',
    infoBorder: '#E5E7EB',
  },
  typography: {
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    codeFontFamily:
      "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace",
  },
  dimensions: {
    containerMaxWidth: '520px',
    borderRadiusCard: '0px',
    borderRadiusButton: '2px',
    borderRadiusBadge: '4px',
  },
  branding: {
    appName: 'Artha',
    tagline: 'Know. Spend. Grow.',
    defaultSupportEmail: 'aartha.app@gmail.com',
    defaultAppUrl: 'https://artha.app',
    // Fallback hosted logo image; renders crisp HTML wordmark when missing
    defaultLogoUrl:
      'https://raw.githubusercontent.com/13vanshmehta/Artha-App/main/src/assets/branding/artha_icon_blue.png',
  },
} as const;
