import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  type GestureResponderEvent,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
  View,
} from 'react-native';
import { Text, TextInput } from '@/i18n/AppText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { colors, fonts, layout, radii, shadows, space, type as typeStyles } from '@/theme/tokens';
import { DUR, EASE_OUT } from '@/theme/motion';
import { BackIcon, CloseIcon } from './icons';
import { useReducedMotion } from './painted/Motion';
import type { AvatarColor, CheckKey, ProofGrid } from '@/api/contracts';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/* ------------------------------------------------------------------ */
/* Text                                                                 */
/* ------------------------------------------------------------------ */

export type TextVariant = keyof typeof typeStyles;

export function Txt({
  variant = 'body',
  color,
  style,
  children,
  ...rest
}: TextProps & { variant?: TextVariant; color?: string }) {
  return (
    <Text {...rest} style={[typeStyles[variant], color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

/* ------------------------------------------------------------------ */
/* Screen scaffold                                                      */
/* ------------------------------------------------------------------ */

export interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  footer?: React.ReactNode;
  bottomPad?: number;
  contentStyle?: StyleProp<ViewStyle>;
  keyboard?: boolean;
  /** Full-bleed field colour behind the content (defaults to cream). */
  background?: string;
  /** Use light status-bar icons on indigo / vermilion / leaf fields. */
  lightStatusBar?: boolean;
  /** Decorative layer rendered behind the scroll content (e.g. FieldDecor, soft shapes). */
  decor?: React.ReactNode;
  /** Optional ref to the body ScrollView (e.g. to reveal a focused input above the footer). */
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  /** Gentle scale/rise entrance on mount (disable for screens with their own shared-element morph). */
  entrance?: boolean;
}

export function Screen({
  children,
  scroll = true,
  footer,
  bottomPad = 28,
  contentStyle,
  keyboard = false,
  background,
  lightStatusBar = false,
  decor,
  scrollRef,
  entrance = true,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [enter] = useState(() => new Animated.Value(entrance ? 0 : 1));
  useEffect(() => {
    if (!entrance) {
      enter.setValue(1);
      return undefined;
    }
    if (reduced) {
      enter.setValue(1);
      return undefined;
    }
    const anim = Animated.timing(enter, {
      toValue: 1,
      duration: DUR.enter,
      delay: 10,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [entrance, reduced, enter]);
  /* Explicit keyboard padding: KeyboardAvoidingView's padding behaviour was unreliable in
     Expo Go on iOS here (onboarding composer + sign-up fields sat under the keyboard), so we
     track the keyboard height ourselves and shrink this screen's body by exactly that much. */
  const [keyboardPad] = useState(() => new Animated.Value(0));
  const sceneHeightRef = useRef(0);
  useEffect(() => {
    if (!keyboard) {
      keyboardPad.setValue(0);
      return undefined;
    }
    const ios = Platform.OS === 'ios';
    const animatePad = (toValue: number) => {
      Animated.timing(keyboardPad, {
        toValue: Math.max(0, toValue),
        duration: DUR.state,
        easing: EASE_OUT,
        useNativeDriver: false,
      }).start();
    };
    const showSub = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) => {
      const kb = event?.endCoordinates?.height ?? 0;
      /* Tab scenes are shorter than the window (the dock sits below): pad only by the overlap
         between the keyboard top and this screen's bottom, not the whole keyboard height. */
      const sceneH = sceneHeightRef.current;
      const windowH = Dimensions.get('window').height;
      animatePad(sceneH > 0 ? sceneH + kb - windowH : kb);
    });
    const hideSub = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => animatePad(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboard, keyboardPad]);
  const inner = scroll ? (
    <ScrollView
      ref={scrollRef}
      style={styles.flex}
      contentContainerStyle={[
        { paddingBottom: bottomPad + insets.bottom, paddingHorizontal: space.xl },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, { paddingHorizontal: space.xl }, contentStyle]}>{children}</View>
  );
  const footerNode = footer ? (
    <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>{footer}</View>
  ) : null;
  const innerAnimated = entrance && !reduced ? (
    <Animated.View
      style={[
        styles.flex,
        {
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
            { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
          ],
        },
      ]}
    >
      {inner}
    </Animated.View>
  ) : (
    inner
  );
  const body = (
    <>
      {innerAnimated}
      {footerNode}
    </>
  );
  return (
    <SafeAreaView
      edges={['top']}
      onLayout={(event) => {
        sceneHeightRef.current = event.nativeEvent.layout.height;
      }}
      style={[styles.screen, background ? { backgroundColor: background } : null]}
    >
      <StatusBar style={lightStatusBar ? 'light' : 'dark'} />
      {decor ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {decor}
        </View>
      ) : null}
      {keyboard ? <Animated.View style={[styles.flex, { paddingBottom: keyboardPad }]}>{body}</Animated.View> : body}
    </SafeAreaView>
  );
}

export function BackButton({
  onPress,
  accessibilityLabel = 'Back',
}: {
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
    >
      <BackIcon size={22} color={colors.ink} />
    </Pressable>
  );
}

export function TopBar({
  title,
  eyebrow,
  right,
  onBack,
  hideBack = false,
  tone = 'auto',
}: {
  title?: string;
  eyebrow?: string;
  right?: React.ReactNode;
  onBack?: () => void;
  hideBack?: boolean;
  /** 'light' = cream text + cream back circle on a coloured field. */
  tone?: 'auto' | 'light';
}) {
  const light = tone === 'light';
  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return (
    <View style={styles.topBar}>
      {!hideBack ? <BackButton onPress={handleBack} /> : <View style={styles.backSpacer} />}
      <View style={styles.topBarCopy}>
        {eyebrow ? (
          <Txt variant="eyebrow" numberOfLines={1} color={light ? colors.marigoldLight : undefined}>
            {eyebrow}
          </Txt>
        ) : null}
        {title ? (
          <Txt variant="subhead" numberOfLines={1} color={light ? colors.cream : undefined} style={styles.topBarTitle}>
            {title}
          </Txt>
        ) : null}
      </View>
      <View style={[styles.topBarRight, !right && light ? { width: 40 } : null]}>{right}</View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Cards, ribbons, seals                                                */
/* ------------------------------------------------------------------ */

export function Card({
  children,
  style,
  tone = 'white',
  flat = false,
  padded = true,
  hero = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?:
    | 'cream'
    | 'white'
    | 'paper'
    | 'lavender'
    | 'lavenderSoft'
    | 'peach'
    | 'peachSoft'
    | 'mint'
    | 'mintSoft'
    | 'butter'
    | 'marigoldSoft'
    | 'leafSoft'
    | 'skySoft'
    | 'vermilionSoft';
  flat?: boolean;
  padded?: boolean;
  /** Hero tier: soft shadow + slightly stronger border. Standard cards are calm white surfaces. */
  hero?: boolean;
}) {
  const bg: Record<string, string> = {
    cream: colors.cream,
    white: colors.white,
    paper: colors.paper,
    lavender: colors.lavender,
    lavenderSoft: colors.lavenderSoft,
    peach: colors.peach,
    peachSoft: colors.peachSoft,
    mint: colors.mint,
    mintSoft: colors.mintSoft,
    butter: colors.butter,
    marigoldSoft: colors.marigoldSoft,
    leafSoft: colors.leafSoft,
    skySoft: colors.skySoft,
    vermilionSoft: colors.vermilionSoft,
  };
  return (
    <View
      style={[
        styles.card,
        padded && styles.cardPadded,
        { backgroundColor: bg[tone] ?? colors.white },
        hero && styles.cardHero,
        !flat && (hero ? shadows.hero : shadows.cardSmall),
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Ribbon({
  children,
  tone = 'marigold',
  style,
  textStyle,
}: {
  children: React.ReactNode;
  tone?: 'marigold' | 'indigo' | 'vermilion' | 'leaf' | 'cream';
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const map: Record<string, { bg: string; fg: string }> = {
    marigold: { bg: colors.marigoldLight, fg: colors.ink },
    indigo: { bg: colors.lavender, fg: colors.ink },
    vermilion: { bg: colors.peach, fg: colors.ink },
    leaf: { bg: colors.mint, fg: colors.ink },
    cream: { bg: colors.cream, fg: colors.ink },
  };
  const t = map[tone] ?? map.marigold;
  return (
    <View style={[styles.ribbonWrap, style]}>
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        viewBox="0 0 100 28"
        preserveAspectRatio="none"
      >
        <Path
          d="M1.2 1.4 H98.8 L88.4 14 L98.8 26.6 H1.2 Z"
          fill={t.bg}
          stroke={colors.ink}
          strokeWidth={2.2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </Svg>
      <Text style={[styles.ribbonText, { color: t.fg }, textStyle]} numberOfLines={1}>
        {children}
      </Text>
    </View>
  );
}

export function Seal({
  label,
  tone = 'marigold',
  size = 34,
}: {
  label: string;
  tone?: 'marigold' | 'indigo' | 'vermilion' | 'leaf' | 'cream';
  size?: number;
}) {
  const map: Record<string, { bg: string; fg: string }> = {
    marigold: { bg: colors.marigoldLight, fg: colors.ink },
    indigo: { bg: colors.lavender, fg: colors.ink },
    vermilion: { bg: colors.peach, fg: colors.ink },
    leaf: { bg: colors.mint, fg: colors.ink },
    cream: { bg: colors.cream, fg: colors.ink },
  };
  const t = map[tone] ?? map.marigold;
  return (
    <View style={[styles.seal, { width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg }]}>
      <Text style={[styles.sealText, { color: t.fg, fontSize: size * 0.42 }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'leaf' | 'marigold' | 'vermilion' | 'indigo' | 'sky';
}) {
  const map: Record<string, { bg: string; fg: string }> = {
    neutral: { bg: colors.paper, fg: colors.ink },
    leaf: { bg: colors.mint, fg: colors.ink },
    marigold: { bg: colors.marigoldLight, fg: colors.ink },
    vermilion: { bg: colors.peach, fg: colors.ink },
    indigo: { bg: colors.lavender, fg: colors.ink },
    sky: { bg: colors.skySoft, fg: colors.ink },
  };
  const t = map[tone] ?? map.neutral;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons + chips                                                      */
/* ------------------------------------------------------------------ */

type BtnVariant = 'primary' | 'secondary' | 'indigo' | 'danger' | 'ghost' | 'leaf';
type BtnSize = 'sm' | 'md' | 'lg';

export function Btn({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  full = true,
  icon,
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  variant?: BtnVariant;
  size?: BtnSize;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const [press] = useState(() => new Animated.Value(0));
  const pressTo = (value: number) => {
    if (reduced) return;
    Animated.timing(press, {
      toValue: value,
      duration: value === 1 ? DUR.press : 140,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  };
  const variantMap: Record<BtnVariant, { bg: string; fg: string }> = {
    /* Painted pastel fills with ink text; all buttons keep an ink outline + offset shadow. */
    primary: { bg: colors.marigoldLight, fg: colors.ink },
    secondary: { bg: colors.cream, fg: colors.ink },
    indigo: { bg: colors.lavender, fg: colors.ink },
    danger: { bg: colors.peach, fg: colors.ink },
    ghost: { bg: 'transparent', fg: colors.ink },
    leaf: { bg: colors.mint, fg: colors.ink },
  };
  const v = variantMap[variant];
  const h = size === 'lg' ? 54 : size === 'md' ? 46 : 38;
  const fs = size === 'lg' ? 17.5 : size === 'md' ? 15.5 : 14;
  const isDisabled = disabled || loading;
  /* Disabled (unchanged/empty) buttons switch to a legible muted paper look instead of faded
     opacity; a loading button keeps its active colours and shows a spinner. */
  const isMuted = disabled && !loading;
  const isSecondary = variant === 'secondary';
  const isGhost = variant === 'ghost';
  const borderWidth = isGhost ? 0 : isSecondary ? 1.5 : 2;
  const shadowStyle =
    isGhost ? null : isSecondary ? shadows.cardSmall : shadows.primary;
  const nudge = isGhost ? 0 : 2;
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      hitSlop={size === 'sm' ? 6 : undefined}
      onPress={onPress}
      onPressIn={() => pressTo(1)}
      onPressOut={() => pressTo(0)}
      style={[
        styles.btn,
        {
          height: h,
          backgroundColor: isMuted ? colors.paper : v.bg,
          borderColor: isMuted ? colors.inkSoft : colors.ink,
          borderWidth,
          paddingHorizontal: size === 'sm' ? 14 : 20,
          alignSelf: full ? 'stretch' : 'flex-start',
          transform: [
            { translateX: press.interpolate({ inputRange: [0, 1], outputRange: [0, nudge] }) },
            { translateY: press.interpolate({ inputRange: [0, 1], outputRange: [0, nudge] }) },
          ],
        },
        shadowStyle,
        loading && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : icon ? (
        icon
      ) : null}
      <Text
        style={[styles.btnText, { color: isMuted ? colors.inkSoft : v.fg, fontSize: fs }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
  tone = 'indigo',
  small = false,
  disabled = false,
  leading,
  style,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'indigo' | 'marigold' | 'leaf';
  small?: boolean;
  disabled?: boolean;
  leading?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const selectedBg =
    tone === 'marigold' ? colors.marigoldLight : tone === 'leaf' ? colors.mint : colors.lavender;
  const selectedFg = colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        small && styles.chipSmall,
        {
          backgroundColor: disabled ? colors.paper : selected ? selectedBg : colors.cream,
          borderColor: disabled ? colors.inkSoft : colors.ink,
          borderWidth: 1.5,
        },
        pressed && styles.btnPressed,
        style,
      ]}
    >
      {leading}
      <Text
        style={[
          styles.chipText,
          small && { fontSize: 13 },
          { color: disabled ? colors.inkSoft : selected ? selectedFg : colors.ink },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  onPress,
  children,
  accessibilityLabel,
  style,
}: {
  onPress: () => void;
  children: React.ReactNode;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed, style]}
    >
      {children}
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Inputs                                                               */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  error,
  style,
  inputStyle,
  multiline,
  ...rest
}: TextInputProps & {
  label?: string;
  hint?: string;
  error?: string | null;
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.fieldWrap, style]}>
      {label ? <Txt variant="label" style={styles.fieldLabel}>{label}</Txt> : null}
      <TextInput
        {...rest}
        multiline={multiline}
        placeholderTextColor={colors.inkMuted}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          focused && { borderColor: colors.indigoDeep, backgroundColor: colors.white },
          error ? { borderColor: colors.vermilionDeep } : null,
          inputStyle,
        ]}
      />
      {error ? (
        <Txt variant="small" color={colors.vermilionDeep} style={styles.fieldHint}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="small" style={styles.fieldHint}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function ToggleRow({
  title,
  subtitle,
  value,
  onValueChange,
  disabled = false,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <Txt variant="bodyMedium">{title}</Txt>
        {subtitle ? (
          <Txt variant="small" style={{ marginTop: 2 }}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.paperDeep, true: colors.leaf }}
        thumbColor={colors.cream}
        ios_backgroundColor={colors.paperDeep}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Banners, loads, empties                                              */
/* ------------------------------------------------------------------ */

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.errorBanner} accessibilityRole="alert">
      <Txt variant="small" color={colors.vermilionDeep} style={styles.flex}>
        {message}
      </Txt>
      {onRetry ? (
        <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button">
          <Txt variant="label" color={colors.indigo}>
            Retry
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

export function NoticeBanner({ message, tone = 'info' }: { message: string; tone?: 'info' | 'success' | 'warn' }) {
  const map = {
    info: { bg: colors.skySoft, fg: colors.ink, border: colors.ink },
    success: { bg: colors.mint, fg: colors.ink, border: colors.ink },
    warn: { bg: colors.marigoldSoft, fg: colors.ink, border: colors.ink },
  } as const;
  const t = map[tone];
  return (
    <View style={[styles.notice, { backgroundColor: t.bg, borderColor: t.border }]}>
      <Txt variant="small" color={t.fg}>
        {message}
      </Txt>
    </View>
  );
}

export function LoadingView({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={colors.indigo} size="large" />
      <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 12 }}>
        {label}
      </Txt>
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <View style={styles.stateWrap}>
      <Card tone="vermilionSoft" style={{ width: '100%' }}>
        <Txt variant="heading">{title}</Txt>
        <Txt variant="body" style={{ marginTop: 6 }}>
          {message}
        </Txt>
        {onRetry ? (
          <Btn label={retryLabel} onPress={onRetry} variant="secondary" size="md" style={{ marginTop: 14 }} />
        ) : null}
      </Card>
    </View>
  );
}

export function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
  tone = 'cream',
}: {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'cream' | 'paper' | 'marigoldSoft';
}) {
  return (
    <Card tone={tone}>
      <Txt variant="heading">{title}</Txt>
      <Txt variant="body" style={{ marginTop: 6 }}>
        {message}
      </Txt>
      {actionLabel && onAction ? (
        <Btn label={actionLabel} onPress={onAction} variant="secondary" size="md" style={{ marginTop: 14 }} />
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Small display pieces                                                 */
/* ------------------------------------------------------------------ */

const AVATAR_BG: Record<AvatarColor, { bg: string; fg: string }> = {
  marigold: { bg: colors.butter, fg: colors.ink },
  leaf: { bg: colors.mint, fg: colors.leafDeep },
  indigo: { bg: colors.lavender, fg: colors.indigoDeep },
  vermilion: { bg: colors.peach, fg: colors.vermilionDeep },
  sky: { bg: colors.skySoft, fg: colors.skyDeep },
  rose: { bg: colors.roseSoft, fg: colors.roseDeep },
};

export function Avatar({
  name,
  color = 'marigold',
  size = 38,
}: {
  name: string;
  color?: AvatarColor;
  size?: number;
}) {
  const t = AVATAR_BG[color] ?? AVATAR_BG.marigold;
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg },
      ]}
    >
      <Text style={[styles.avatarText, { color: t.fg, fontSize: size * 0.42 }]}>{initial}</Text>
    </View>
  );
}

export function ProgressBar({
  value,
  color = colors.marigold,
  height = 12,
}: {
  value: number;
  color?: string;
  height?: number;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <View style={[styles.progressTrack, { height, borderRadius: height / 2 }]}>
      <View
        style={{
          width: `${Math.round(pct * 100)}%`,
          height: '100%',
          backgroundColor: color,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

export function SectionHeader({
  title,
  caption,
  right,
}: {
  title: string;
  caption?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.flex}>
        <Txt variant="heading">{title}</Txt>
        {caption ? (
          <Txt variant="small" style={{ marginTop: 2 }}>
            {caption}
          </Txt>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function ScoreMedallion({
  score,
  capped = false,
  size = 128,
  caption = 'PROOF SCORE',
}: {
  score: number | null;
  capped?: boolean;
  size?: number;
  caption?: string;
}) {
  const bg = score === null ? colors.paper : score >= 8 ? colors.mint : score >= 5 ? colors.marigoldLight : colors.peach;
  const fg = colors.ink;
  return (
    <View
      style={[
        styles.medallion,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
      ]}
    >
      <Text style={[styles.medallionScore, { color: fg, fontSize: size * 0.36 }]}>{score === null ? '-' : score.toFixed(1)}</Text>
      <Text style={[styles.medallionCaption, { color: fg, fontSize: Math.max(8.5, size * 0.078) }]}>
        {capped ? `${caption} · CAPPED` : caption}
      </Text>
    </View>
  );
}

const PROOF_FIVE: readonly { key: keyof ProofGrid; label: string }[] = [
  { key: 'showUp', label: 'Show up' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'explain', label: 'Explain' },
  { key: 'struggle', label: 'Struggle' },
  { key: 'growth', label: 'Growth' },
];

export function ProofTiles({
  grid,
  uncertain,
  compact = false,
}: {
  grid: ProofGrid | null | undefined;
  uncertain?: Partial<Record<CheckKey, boolean>> | null;
  compact?: boolean;
}) {
  if (!grid) return null;
  return (
    <View style={styles.tilesRow}>
      {PROOF_FIVE.map(({ key, label }) => {
        const raw = grid[key];
        const isUncertain = key !== 'showUp' && key !== 'growth' && uncertain?.[key as CheckKey] === true;
        const value = isUncertain ? '?' : String(raw);
        const bg = value === '?' ? colors.paper : raw === 2 ? colors.mint : raw === 1 ? colors.marigoldLight : colors.paper;
        const fg = value === '?' ? colors.inkSoft : colors.ink;
        return (
          <View key={key} style={styles.tileCol}>
            <View
              style={[
                styles.tile,
                compact && styles.tileCompact,
                { backgroundColor: bg },
              ]}
            >
              <Text style={[styles.tileVal, compact && { fontSize: 16 }, { color: fg }]}>{value}</Text>
            </View>
            <Txt variant="tiny" style={styles.tileLabel} numberOfLines={1}>
              {label}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Bottom sheet modal                                                   */
/* ------------------------------------------------------------------ */

export interface SheetMorphOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Bottom sheet modal with a springing entrance, drag-to-dismiss (handle/header), animated
 * backdrop, fit-content mode for short admin/confirm sheets, and an optional container morph
 * from a source pill/card rect (e.g. the hero Ollie pill → Talk to Ollie sheet).
 */
export function Sheet({
  visible,
  onClose,
  title,
  status,
  children,
  footer,
  scrollRef,
  fit = false,
  onContentSizeChange,
  morphOrigin = null,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Optional small status line under the title (e.g. live Ollie state in the chat header). */
  status?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Optional ref to the body ScrollView (e.g. to keep a chat thread scrolled to the newest turn). */
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  /** Short sheets (rename, confirms): hug their content instead of filling 86% of the screen. */
  fit?: boolean;
  /** Optional callback fired when the sheet body content changes size (chat auto-follow). */
  onContentSizeChange?: () => void;
  /** Source rect for a container morph (pill/card → sheet). Falls back to bottom spring. */
  morphOrigin?: SheetMorphOrigin | null;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [enter] = useState(() => new Animated.Value(0));
  const [dragY] = useState(() => new Animated.Value(0));
  const [panelH, setPanelH] = useState(0);
  const [layoutFallback, setLayoutFallback] = useState(false);
  const closingRef = useRef(false);
  /* Fit sheets need a definite ScrollView height: RN's ScrollView collapses to zero when it only
     has flexGrow/flexShrink/auto basis. Measure the body content and set an explicit height,
     capped to a share of the window (still scrollable + shrinkable when the keyboard is up). */
  const [fitContentHeight, setFitContentHeight] = useState(0);
  const fitMaxHeight = Math.max(180, Math.round(windowHeight * 0.56));
  const measureFitHeight = (value: number) => {
    const next = Math.ceil(value);
    if (next > 0) setFitContentHeight((prev) => (Math.abs(prev - next) > 0.5 ? next : prev));
  };
  const fitBodyHeight = Math.min(fitContentHeight > 0 ? fitContentHeight : 240, fitMaxHeight);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    if (reduced) {
      onClose();
      return;
    }
    closingRef.current = true;
    Animated.timing(enter, {
      toValue: 0,
      duration: DUR.sheetExit,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start(({ finished }) => {
      closingRef.current = false;
      dragY.setValue(0);
      if (finished) onClose();
    });
  }, [reduced, onClose, enter, dragY]);
  const canEnter = !morphOrigin || panelH > 0 || layoutFallback;

  // Wait for the panel layout when morphing so the first visible frame starts at the pill rect.
  useEffect(() => {
    closingRef.current = false;
    dragY.setValue(0);
    if (!visible) {
      enter.setValue(0);
      return undefined;
    }
    if (reduced) {
      enter.setValue(1);
      return undefined;
    }
    if (!canEnter) return undefined;
    // Single spring config family (friction + tension) — never mix with mass/bounciness/speed.
    const anim = Animated.spring(enter, {
      toValue: 1,
      useNativeDriver: true,
      /* Morphing from the pill: slightly softer tension (18/110) so the grow reads over ~0.45s
         instead of snapping in a couple of frames. Non-morph sheets keep 13/100. */
      friction: morphOrigin && panelH > 0 ? 18 : 13,
      tension: morphOrigin && panelH > 0 ? 110 : 100,
    });
    anim.start();
    return () => anim.stop();
  }, [visible, reduced, enter, dragY, canEnter, morphOrigin, panelH]);

  // Fallback if layout never reports (never leave the sheet stuck at opacity 0).
  useEffect(() => {
    if (!visible || !morphOrigin || panelH > 0 || layoutFallback) return undefined;
    const timer = setTimeout(() => setLayoutFallback(true), 260);
    return () => clearTimeout(timer);
  }, [visible, morphOrigin, panelH, layoutFallback]);

  /* Drag-to-dismiss on the sheet handle/header via direct responder props (no PanResponder
     built during render). Vertical drags pull the panel down with rubber-band resistance;
     releasing past the threshold or with enough velocity springs the sheet closed. */
  const dragStartRef = useRef({ x: 0, y: 0, lastY: 0, startT: 0, lastT: 0 });
  const dragHandlers = {
    onStartShouldSetResponder: (event: GestureResponderEvent) => {
      const { pageX, pageY } = event.nativeEvent;
      const now = Date.now();
      dragStartRef.current = { x: pageX, y: pageY, lastY: pageY, startT: now, lastT: now };
      /* Claim immediately on touch start: iOS wasn't granting move negotiation from the
         handle/title row, so the sheet never moved. The X button is a sibling outside this
         drag area and still receives its own taps. */
      return true;
    },
    onResponderTerminationRequest: () => false,
    onResponderMove: (event: GestureResponderEvent) => {
      const start = dragStartRef.current;
      const dy = Math.max(0, event.nativeEvent.pageY - start.y);
      start.lastY = event.nativeEvent.pageY;
      start.lastT = Date.now();
      dragY.setValue(dy > 120 ? 120 + (dy - 120) * 0.45 : dy);
    },
    onResponderRelease: (event: GestureResponderEvent) => {
      const start = dragStartRef.current;
      const dy = event.nativeEvent.pageY - start.y;
      const elapsed = Math.max(16, start.lastT - start.startT);
      const vy = (start.lastY - start.y) / elapsed;
      if (dy > 96 || vy > 0.65) {
        requestClose();
      } else {
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true, friction: 9, tension: 90 }).start();
      }
    },
    onResponderTerminate: () => {
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true, friction: 9, tension: 90 }).start();
    },
  };

  const hasMorph = Boolean(morphOrigin) && panelH > 0 && windowWidth > 0 && windowHeight > 0;
  let transform: Animated.WithAnimatedValue<ViewStyle>['transform'] | undefined;
  if (!reduced) {
    if (hasMorph && morphOrigin) {
      /* Two-axis shared-element morph: the sheet panel starts at the exact source pill rect
         (both width and height), then springs into the full bottom sheet. The panel is bottom-
         aligned at the window edge, so its centre is windowHeight - panelH / 2. All animated
         props here are native-driven (enter + dragY); no JS-driven style is added to this view. */
      const panelCenterX = windowWidth / 2;
      const panelCenterY = windowHeight - panelH / 2;
      const originCenterX = morphOrigin.x + morphOrigin.width / 2;
      const originCenterY = morphOrigin.y + morphOrigin.height / 2;
      const dx = originCenterX - panelCenterX;
      const dy = originCenterY - panelCenterY;
      const sx0 = Math.max(0.14, Math.min(0.95, morphOrigin.width / windowWidth));
      const sy0 = Math.max(0.05, Math.min(0.95, morphOrigin.height / panelH));
      transform = [
        { translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
        {
          translateY: Animated.add(
            enter.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }),
            dragY,
          ),
        },
        { scaleX: enter.interpolate({ inputRange: [0, 1], outputRange: [sx0, 1] }) },
        { scaleY: enter.interpolate({ inputRange: [0, 1], outputRange: [sy0, 1] }) },
      ];
    } else {
      transform = [
        {
          translateY: Animated.add(
            enter.interpolate({ inputRange: [0, 1], outputRange: [72, 0] }),
            dragY,
          ),
        },
        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
      ];
    }
  }
  /* While morphing from the pill, keep the flattened/scaled content hidden until the panel is
     most of the way open; non-morph sheets and Reduce Motion show content immediately. */
  const panelContentOpacity =
    hasMorph && !reduced
      ? enter.interpolate({ inputRange: [0, 0.42, 1], outputRange: [0, 0, 1] })
      : 1;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={requestClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.sheetRoot} behavior="padding">
        <Animated.View
          pointerEvents="auto"
          style={[StyleSheet.absoluteFill, { opacity: reduced ? 1 : enter }]}
        >
          <Pressable
            style={styles.sheetScrim}
            onPress={requestClose}
            accessibilityLabel="Close sheet"
          />
        </Animated.View>
        <Animated.View
          onLayout={(event) => {
            const next = Math.round(event.nativeEvent.layout.height);
            if (next > 0) setPanelH((prev) => (prev === next ? prev : next));
          }}
          style={[
            styles.sheetPanel,
            fit ? styles.sheetPanelFit : styles.sheetPanelTall,
            { paddingBottom: Math.max(insets.bottom, 18) },
            reduced
              ? null
              : {
                  /* Solid almost immediately so the Today page never shows through the growing panel. */
                  opacity: enter.interpolate({ inputRange: [0, 0.06, 1], outputRange: [0, 1, 1] }),
                  transform,
                },
          ]}
        >
          <Animated.View
            style={[
              fit ? null : styles.sheetContentFill,
              { opacity: panelContentOpacity },
            ]}
          >
            <View style={styles.sheetHeadRow}>
              <View {...dragHandlers} style={styles.sheetDragArea}>
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHead}>
                  <View style={styles.sheetHeadCopy}>
                    <Txt variant="heading">{title}</Txt>
                    {status ? <View style={styles.sheetStatus}>{status}</View> : null}
                  </View>
                </View>
              </View>
              <View style={styles.sheetCloseSlot}>
                <IconButton onPress={requestClose} accessibilityLabel="Close">
                  <CloseIcon size={20} />
                </IconButton>
              </View>
            </View>
            <ScrollView
              ref={scrollRef}
              style={fit ? [styles.sheetScrollFit, { height: fitBodyHeight }] : styles.sheetScroll}
              contentContainerStyle={styles.sheetScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onContentSizeChange={(width, height) => {
                if (fit) measureFitHeight(height);
                onContentSizeChange?.();
              }}
              showsVerticalScrollIndicator={false}
            >
              {fit ? (
                <View onLayout={(event) => measureFitHeight(event.nativeEvent.layout.height + 26)}>
                  {children}
                </View>
              ) : (
                children
              )}
            </ScrollView>
            {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
          </Animated.View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                               */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.cream },
  footer: {
    borderTopWidth: 2,
    borderTopColor: colors.ink,
    backgroundColor: colors.cream,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 0,
    paddingTop: 4,
    paddingBottom: 8,
    minHeight: 52,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    ...shadows.cardSmall,
  },
  backBtnPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], boxShadow: '1px 1px 0px #272838' },
  backSpacer: { width: 40 },
  topBarCopy: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  topBarTitle: { textAlign: 'center' },
  topBarRight: { width: 40, alignItems: 'flex-end', justifyContent: 'center' },
  /* Painted cards: 1.5px ink outline + hard offset shadow; hero cards step up to 2px + larger shadow. */
  card: {
    borderRadius: layout.cardRadius,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  cardHero: { borderWidth: 2, borderRadius: layout.heroRadius },
  cardPadded: { padding: layout.cardPad },
  ribbonWrap: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 30,
  },
  ribbonText: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 17,
    letterSpacing: 0.2,
    paddingLeft: 11,
    paddingRight: 21,
    paddingVertical: 6,
  },
  seal: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.ink,
    ...shadows.cardSmall,
  },
  sealText: { fontFamily: fonts.display, fontWeight: '700' },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 0.2 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    borderRadius: radii.lg,
    borderColor: colors.ink,
  },
  btnPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], opacity: 0.9 },
  btnText: { flexShrink: 1, fontFamily: fonts.display, fontWeight: '700', letterSpacing: 0.15 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.cream,
  },
  chipSmall: { minHeight: 32, paddingHorizontal: 11, paddingVertical: 5 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14 },
  fieldWrap: { marginBottom: space.md },
  fieldLabel: { marginBottom: 6 },
  input: {
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: radii.md,
    backgroundColor: colors.cream,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fonts.medium,
    fontSize: 16,
    color: colors.ink,
  },
  inputMultiline: { minHeight: 104, textAlignVertical: 'top' },
  fieldHint: { marginTop: 5 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.vermilionSoft,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: space.md,
    ...shadows.cardSmall,
  },
  notice: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: space.md,
    ...shadows.cardSmall,
  },
  centered: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
  stateWrap: { paddingTop: 24, alignItems: 'center' },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.ink,
    ...shadows.cardSmall,
  },
  avatarText: { fontFamily: fonts.display, fontWeight: '700' },
  progressTrack: {
    width: '100%',
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  divider: { height: 1.5, backgroundColor: colors.ink, opacity: 0.14, marginVertical: space.md },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: layout.sectionGap,
    marginBottom: layout.cardGap,
  },
  medallion: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.ink,
    ...shadows.card,
  },
  medallionScore: { fontFamily: fonts.display, lineHeight: undefined, marginTop: 4 },
  medallionCaption: { fontFamily: fonts.bold, letterSpacing: 0.8, marginTop: 2 },
  tilesRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  tileCol: { flex: 1, alignItems: 'center' },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileCompact: { width: 32, height: 32, borderRadius: 8 },
  tileVal: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24 },
  tileLabel: { marginTop: 4, textAlign: 'center' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  sheetPanel: {
    minHeight: 220,
    backgroundColor: colors.cream,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.ink,
    paddingHorizontal: space.xl,
    paddingTop: 10,
  },
  sheetPanelTall: {
    /* Concrete height: with only maxHeight, a ScrollView child using flex: 1 collapses the
       scrollable body to a thin strip on iOS as soon as a footer sits beside it. A definite
       height lets the body fill the panel between the header and the pinned footer. */
    height: '86%',
    maxHeight: '86%',
  },
  /* Optional content-hugging sheet for short admin/confirm forms: no fixed height, the body
     grows with its content (flexGrow 0 + flexShrink 1) and shrinks only past the cap. */
  sheetPanelFit: {
    minHeight: 0,
    maxHeight: '82%',
  },
  /* Tall sheets need the content wrapper to fill the fixed panel height so the ScrollView's
     flex:1 still resolves; fit sheets omit this (height-auto) so they keep hugging content. */
  sheetContentFill: { flex: 1 },
  sheetScroll: { flex: 1 },
  sheetScrollFit: { flexGrow: 0, flexShrink: 1 },
  sheetScrollContent: { paddingBottom: 26 },
  sheetFooter: {
    paddingTop: 10,
    paddingBottom: 2,
    flexShrink: 0,
    borderTopWidth: 1.5,
    borderTopColor: colors.ink,
    marginTop: 4,
  },
  sheetHeadRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  /* Drag area spans handle + title; the close button is a sibling outside it so X taps are never
     claimed by the drag responder. The +25px shift keeps the handle centred on the full panel. */
  sheetDragArea: { flex: 1 },
  sheetCloseSlot: { width: 40, paddingTop: 13 },
  sheetHandle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.inkSoft,
    marginBottom: 8,
    transform: [{ translateX: 25 }],
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 40,
    marginBottom: 10,
  },
  sheetHeadCopy: { flex: 1 },
  sheetStatus: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
});
