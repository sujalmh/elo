import type { TextStyle, ViewStyle } from 'react-native';

/** Painted League palette — mirrors app/globals.css. */
export const colors = {
  indigo: '#1e2a78',
  indigoDeep: '#141d56',
  indigoSoft: '#3244a6',
  cream: '#fbf1de',
  paper: '#f3e4cb',
  paperDeep: '#e8d3ae',
  marigold: '#f6a723',
  marigoldLight: '#ffc64b',
  butter: '#f6c453',
  marigoldSoft: '#ffe9be',
  vermilion: '#e4472b',
  vermilionDeep: '#c7361c',
  vermilionSoft: '#fbdcd3',
  leaf: '#1e7a52',
  leafDeep: '#155c3d',
  leafSoft: '#d5ebdd',
  sky: '#2f6f9f',
  skySoft: '#d7e7f3',
  rose: '#b34262',
  roseSoft: '#f4d8e0',
  ink: '#1b1a2f',
  inkSoft: '#4b4a63',
  inkMuted: '#78768c',
  white: '#ffffff',
  scrim: 'rgba(27, 26, 47, 0.45)',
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

export const radii = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 36 } as const;

/** Hard ink offset shadows — no blur, painted-card feel. */
export const shadows = {
  card: {
    boxShadow: '3px 3px 0px #1b1a2f',
  } satisfies ViewStyle,
  cardSmall: {
    boxShadow: '2px 2px 0px #1b1a2f',
  } satisfies ViewStyle,
  primary: {
    boxShadow: '3px 4px 0px #1b1a2f',
  } satisfies ViewStyle,
  dock: {
    boxShadow: '0px -2px 0px #1b1a2f',
  } satisfies ViewStyle,
  none: {} satisfies ViewStyle,
};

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
