export const tokens = {
  colors: {
    black: '#000000',
    white: '#FFFFFF',
    textPrimary: '#161616',
    textSecondary: '#7B7B7B',
    textMuted: '#A8A8A8',
    border: '#E0E0E0',
    surface: '#F7F7F7',
    error: '#D92D20',
    errorSurface: '#FEF3F2',
    success: '#067647',
    successSurface: '#ECFDF3',
    info: '#161616',
    overlay: 'rgba(0, 0, 0, 0.45)',
  },
  radii: {
    sm: 8,
    md: 12,
    card: 16,
    sheet: 24,
    pill: 42,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },
  fonts: {
    regular: 'PlusJakartaSans_400Regular',
    medium: 'PlusJakartaSans_500Medium',
    semibold: 'PlusJakartaSans_600SemiBold',
    bold: 'PlusJakartaSans_700Bold',
  },
  typography: {
    h1: { fontSize: 28, lineHeight: 34 },
    h2: { fontSize: 22, lineHeight: 28 },
    h3: { fontSize: 18, lineHeight: 24 },
    body: { fontSize: 15, lineHeight: 22 },
    caption: { fontSize: 13, lineHeight: 18 },
    small: { fontSize: 11, lineHeight: 16 },
  },
} as const;

export type Tokens = typeof tokens;
