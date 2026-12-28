import type { TextStyle, ViewStyle } from 'react-native';

/**
 * Elo "Painted Pastel League" palette.
 * Pastel colours, ink outlines, hard offset shadows and color-blocked fields: the Painted
 * League design language with the batch-8 pastel values. Semantic names are kept stable.
 */
export const colors = {
  /* Primary accents (deeper pastel-friendly accents for CTA / highlights) */
  indigo: '#6B6FD6',
  indigoDeep: '#474AA8',
  indigoSoft: '#DDD8F8',
  lavender: '#DDD8F8',
  lavenderSoft: '#EFECFD',

  /* Warm canvas + calm surfaces */
  cream: '#FAF6F0',
  paper: '#F3EEE6',
  paperDeep: '#E9E2D7',
  white: '#FFFDF9',

  /* Pastel hero tones + accents */
  marigold: '#E8B45C',
  marigoldLight: '#F3D28E',
  butter: '#F8E7BE',
  butterSoft: '#FDF4D9',
  marigoldSoft: '#FDF4D9',

  vermilion: '#E08B72',
  vermilionDeep: '#B65F48',
  vermilionSoft: '#FBE4DA',
  peach: '#FBE1CC',
  peachSoft: '#FFF0E6',
  coral: '#E08B72',

  leaf: '#4E9A78',
  leafDeep: '#2F6B52',
  leafSoft: '#D8EEE2',
  mint: '#D8EEE2',
  mintSoft: '#E9F5EE',

  sky: '#5B8DB0',
  skyDeep: '#3C6A8A',
  skySoft: '#D9E8F5',

  rose: '#C76A85',
  roseDeep: '#9C4A63',
  roseSoft: '#F7DCE4',

  /* Color-blocked pastel fields */
  fieldLavender: '#E4DFFB',
  fieldMint: '#D6EEE2',

  /* Ink + neutrals */
  ink: '#272838',
  inkSoft: '#5C5E72',
  /* Muted captions still clear WCAG AA (>= 4.4:1) on cream, paper and every pastel field. */
  inkMuted: '#5E6073',
  hairline: 'rgba(39,40,56,0.10)',
  line: 'rgba(39,40,56,0.08)',
  scrim: 'rgba(39,40,56,0.38)',
} as const;

export const fonts = {
  display: 'Fraunces_700Bold',
  displaySemi: 'Fraunces_600SemiBold',
  displayMedium: 'Fraunces_500Medium',
  displayItalic: 'Fraunces_600SemiBold_Italic',
  body: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
} as const;

export const fontAssets = {
  Fraunces_500Medium: require('@expo-google-fonts/fraunces/500Medium/Fraunces_500Medium.ttf'),
  Fraunces_600SemiBold: require('@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf'),
  Fraunces_700Bold: require('@expo-google-fonts/fraunces/700Bold/Fraunces_700Bold.ttf'),
  Fraunces_600SemiBold_Italic: require('@expo-google-fonts/fraunces/600SemiBold_Italic/Fraunces_600SemiBold_Italic.ttf'),
  InstrumentSans_400Regular: require('@expo-google-fonts/instrument-sans/400Regular/InstrumentSans_400Regular.ttf'),
  InstrumentSans_500Medium: require('@expo-google-fonts/instrument-sans/500Medium/InstrumentSans_500Medium.ttf'),
  InstrumentSans_600SemiBold: require('@expo-google-fonts/instrument-sans/600SemiBold/InstrumentSans_600SemiBold.ttf'),
  InstrumentSans_700Bold: require('@expo-google-fonts/instrument-sans/700Bold/InstrumentSans_700Bold.ttf'),
};

export const radii = { sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, pill: 999 } as const;

/** 4pt spacing scale. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 40 } as const;

/** Shared layout rhythm so every screen sits on the same grid. */
export const layout = {
  gutter: 20,
  cardPad: 16,
  cardGap: 12,
  sectionGap: 24,
  heroRadius: 24,
  cardRadius: 20,
  controlRadius: 14,
  dockBottomPad: 80,
  pushedBottomPad: 36,
} as const;

/** Hard offset ink shadows — the painted-card signature. No blur. */
export const shadows = {
  hero: { boxShadow: '4px 4px 0px #272838' } satisfies ViewStyle,
  card: { boxShadow: '3px 3px 0px #272838' } satisfies ViewStyle,
  cardSmall: { boxShadow: '2px 2px 0px #272838' } satisfies ViewStyle,
  primary: { boxShadow: '3px 4px 0px #272838' } satisfies ViewStyle,
  dock: { boxShadow: '0px -2px 0px #272838' } satisfies ViewStyle,
  none: {} satisfies ViewStyle,
} as const;

export const type = {
  hero: {
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 38,
    color: colors.ink,
    letterSpacing: -0.5,
  } satisfies TextStyle,
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 31,
    color: colors.ink,
  } satisfies TextStyle,
  heading: {
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 26,
    color: colors.ink,
  } satisfies TextStyle,
  subhead: {
    fontFamily: fonts.displaySemi,
    fontSize: 17,
    lineHeight: 22,
    color: colors.ink,
  } satisfies TextStyle,
  body: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
    color: colors.ink,
  } satisfies TextStyle,
  bodyMedium: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 23,
    color: colors.ink,
  } satisfies TextStyle,
  label: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.ink,
    letterSpacing: 0.2,
  } satisfies TextStyle,
  small: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSoft,
  } satisfies TextStyle,
  tiny: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.inkSoft,
  } satisfies TextStyle,
  button: {
    fontFamily: fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: colors.ink,
    letterSpacing: 0.1,
  } satisfies TextStyle,
  eyebrow: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.inkSoft,
  } satisfies TextStyle,
};
