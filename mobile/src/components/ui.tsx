import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { colors, fonts, radii, shadows, space, type as typeStyles } from '@/theme/tokens';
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
}: ScreenProps) {
  const insets = useSafeAreaInsets();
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
        duration: 180,
        easing: Easing.out(Easing.cubic),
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
  const body = (
    <>
      {inner}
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
      {!hideBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleBack}
          style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
          hitSlop={10}
        >
          <BackIcon size={22} color={colors.ink} />
        </Pressable>
      ) : (
        <View style={styles.backSpacer} />
      )}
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
  tone = 'cream',
  flat = false,
  padded = true,
  hero = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'cream' | 'white' | 'paper' | 'indigo' | 'marigoldSoft' | 'leafSoft' | 'skySoft' | 'vermilionSoft';
  flat?: boolean;
  padded?: boolean;
  /** Hero tier: 2px ink outline + card shadow. Standard cards sit at 1.5px + small shadow. */
  hero?: boolean;
}) {
  const bg: Record<string, string> = {
    cream: colors.cream,
    white: colors.white,
    paper: colors.paper,
    indigo: colors.indigo,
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
        { backgroundColor: bg[tone] },
        hero && styles.cardHero,
        !flat && (hero ? shadows.card : shadows.cardSmall),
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
    marigold: { bg: colors.marigold, fg: colors.ink },
    indigo: { bg: colors.indigo, fg: colors.cream },
    vermilion: { bg: colors.vermilionDeep, fg: colors.cream },
    leaf: { bg: colors.leaf, fg: colors.cream },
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
    marigold: { bg: colors.marigold, fg: colors.ink },
    indigo: { bg: colors.indigo, fg: colors.cream },
    vermilion: { bg: colors.vermilion, fg: colors.cream },
    leaf: { bg: colors.leaf, fg: colors.cream },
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
    leaf: { bg: colors.leaf, fg: colors.cream },
    marigold: { bg: colors.marigold, fg: colors.ink },
    vermilion: { bg: colors.vermilion, fg: colors.cream },
    indigo: { bg: colors.indigo, fg: colors.cream },
    sky: { bg: colors.sky, fg: colors.cream },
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
  const [scale] = useState(() => new Animated.Value(1));
  const pressTo = (value: number) => {
    if (reduced) return;
    Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: 5 }).start();
  };
  const variantMap: Record<BtnVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: colors.marigold, fg: colors.ink, border: colors.ink },
    secondary: { bg: colors.cream, fg: colors.ink, border: colors.ink },
    indigo: { bg: colors.indigo, fg: colors.cream, border: colors.ink },
    danger: { bg: colors.vermilionDeep, fg: colors.cream, border: colors.ink },
    ghost: { bg: 'transparent', fg: colors.ink, border: 'transparent' },
    leaf: { bg: colors.leaf, fg: colors.cream, border: colors.ink },
  };
  const v = variantMap[variant];
  const h = size === 'lg' ? 56 : size === 'md' ? 46 : 38;
  const fs = size === 'lg' ? 18 : size === 'md' ? 15.5 : 14;
  const isDisabled = disabled || loading;
  /* Border tier: solid primary CTAs keep the 2px outline + offset shadow; secondary actions
     step down to a 1.5px edge and small shadow; ghost has neither. */
  const isSolidPrimary =
    variant === 'primary' || variant === 'indigo' || variant === 'leaf' || variant === 'danger';
  const borderWidth = variant === 'ghost' ? 0 : isSolidPrimary ? 2 : 1.5;
  const shadowStyle = variant === 'ghost' ? null : isSolidPrimary ? shadows.primary : shadows.cardSmall;
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      onPressIn={() => pressTo(0.96)}
      onPressOut={() => pressTo(1)}
      style={[
        styles.btn,
        {
          height: h,
          backgroundColor: v.bg,
          borderColor: v.border,
          borderWidth,
          paddingHorizontal: size === 'sm' ? 14 : 20,
          alignSelf: full ? 'stretch' : 'flex-start',
          transform: [{ scale }],
        },
        shadowStyle,
        isDisabled && { opacity: 0.48 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : icon ? (
        icon
      ) : null}
      <Text style={[styles.btnText, { color: v.fg, fontSize: fs }]} numberOfLines={1}>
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
  const selectedBg = tone === 'marigold' ? colors.marigold : tone === 'leaf' ? colors.leaf : colors.indigo;
  const selectedFg = tone === 'marigold' ? colors.ink : colors.cream;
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
          backgroundColor: selected ? selectedBg : colors.cream,
          borderColor: selected ? colors.ink : 'rgba(27,26,47,0.26)',
          borderWidth: selected ? 1.5 : 1,
          opacity: disabled ? 0.45 : 1,
        },
        pressed && styles.btnPressed,
        style,
      ]}
    >
      {leading}
      <Text style={[styles.chipText, small && { fontSize: 13 }, { color: selected ? selectedFg : colors.ink }]} numberOfLines={1}>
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
          focused && { borderColor: colors.indigo, borderWidth: 2, backgroundColor: colors.white },
          error ? { borderColor: colors.vermilion } : null,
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
    info: { bg: colors.skySoft, fg: colors.ink, border: 'rgba(47,111,159,0.35)' },
    success: { bg: colors.leafSoft, fg: colors.ink, border: 'rgba(30,122,82,0.35)' },
    warn: { bg: colors.marigoldSoft, fg: colors.ink, border: 'rgba(246,167,35,0.55)' },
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
  marigold: { bg: colors.marigold, fg: colors.ink },
  leaf: { bg: colors.leaf, fg: colors.cream },
  indigo: { bg: colors.indigo, fg: colors.cream },
  vermilion: { bg: colors.vermilion, fg: colors.cream },
  sky: { bg: colors.sky, fg: colors.cream },
  rose: { bg: colors.rose, fg: colors.cream },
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
  const bg = score === null ? colors.paper : score >= 8 ? colors.leaf : score >= 5 ? colors.marigold : colors.vermilion;
  const fg = score !== null && score >= 8 ? colors.cream : score !== null && score >= 5 ? colors.ink : colors.cream;
  return (
    <View
      style={[
        styles.medallion,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
      ]}
    >
      <Text style={[styles.medallionScore, { color: fg, fontSize: size * 0.36 }]}>{score === null ? '—' : score.toFixed(1)}</Text>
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
        const bg = value === '?' ? colors.paper : raw === 2 ? colors.leaf : raw === 1 ? colors.marigold : colors.paper;
        const fg = value === '?' ? colors.inkSoft : raw === 2 ? colors.cream : colors.ink;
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

export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
  scrollRef,
  fit = false,
  onContentSizeChange,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Optional ref to the body ScrollView (e.g. to keep a chat thread scrolled to the newest turn). */
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  /** Short sheets (rename, confirms): hug their content instead of filling 86% of the screen. */
  fit?: boolean;
  /** Optional callback fired when the sheet body content changes size (chat auto-follow). */
  onContentSizeChange?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const [enter] = useState(() => new Animated.Value(0));
  /* Fit sheets need a definite ScrollView height: RN's ScrollView collapses to zero when it only
     has flexGrow/flexShrink/auto basis. Measure the body content and set an explicit height,
     capped to a share of the window (still scrollable + shrinkable when the keyboard is up). */
  const [fitContentHeight, setFitContentHeight] = useState(0);
  const fitMaxHeight = Math.max(180, Math.round(windowHeight * 0.56));
  const measureFitHeight = (value: number) => {
    const next = Math.ceil(value);
    if (next > 0) setFitContentHeight((prev) => (Math.abs(prev - next) > 0.5 ? next : prev));
  };
  /* Keep the last measured height between opens (no collapse flash); onLayout/onContentSizeChange
     re-measure whenever the open sheet's content changes (errors, helper text, etc.). */
  const fitBodyHeight = Math.min(fitContentHeight > 0 ? fitContentHeight : 240, fitMaxHeight);

  // Spring the sheet panel up while the modal scrim fades in (collapses to a static card
  // with Reduce Motion).
  useEffect(() => {
    if (!visible) {
      enter.setValue(0);
      return undefined;
    }
    if (reduced) {
      enter.setValue(1);
      return undefined;
    }
    // NOTE: RN's SpringAnimation allows only one config family at a time. Mixing
    // friction/tension with mass throws "You can define one of bounciness/speed,
    // tension/friction, or stiffness/damping/mass, but not more than one" at runtime.
    const anim = Animated.spring(enter, {
      toValue: 1,
      useNativeDriver: true,
      friction: 8.5,
      tension: 78,
    });
    anim.start();
    return () => anim.stop();
  }, [visible, reduced, enter]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.sheetRoot} behavior="padding">
        <Pressable style={styles.sheetScrim} onPress={onClose} accessibilityLabel="Close sheet" />
        <Animated.View
          style={[
            styles.sheetPanel,
            fit ? styles.sheetPanelFit : styles.sheetPanelTall,
            { paddingBottom: Math.max(insets.bottom, 18) },
            reduced
              ? null
              : {
                  transform: [
                    { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [64, 0] }) },
                    { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.975, 1] }) },
                  ],
                },
          ]}
        >
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHead}>
            <Txt variant="heading" style={styles.flex}>
              {title}
            </Txt>
            <IconButton onPress={onClose} accessibilityLabel="Close">
              <CloseIcon size={20} />
            </IconButton>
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
    paddingHorizontal: space.lg,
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
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.28)',
  },
  backBtnPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], boxShadow: '1px 1px 0px #1b1a2f' },
  backSpacer: { width: 40 },
  topBarCopy: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  topBarTitle: { textAlign: 'center' },
  topBarRight: { width: 40, alignItems: 'flex-end', justifyContent: 'center' },
  /* Tiered system: standard cards 1.5px ink + small offset shadow; hero cards 2px + full shadow. */
  card: {
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  cardHero: { borderWidth: 2 },
  cardPadded: { padding: space.lg },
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
  sealText: { fontFamily: fonts.bold },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.ink,
    paddingHorizontal: 7,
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
  btnPressed: { transform: [{ translateX: 2 }, { translateY: 2 }], boxShadow: '1px 1px 0px #1b1a2f' },
  btnText: { flexShrink: 1, fontFamily: fonts.display, fontWeight: '700', letterSpacing: 0.15 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.26)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.cream,
  },
  chipSmall: { minHeight: 34, paddingHorizontal: 11, paddingVertical: 5 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14.5 },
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
    borderWidth: 1,
    borderColor: colors.vermilion,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: space.md,
  },
  notice: {
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.16)',
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: space.md,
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
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.22)',
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  divider: { height: 1, backgroundColor: colors.ink, opacity: 0.12, marginVertical: space.md },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 18,
    marginBottom: 10,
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
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 3,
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
  sheetScroll: { flex: 1 },
  sheetScrollFit: { flexGrow: 0, flexShrink: 1 },
  sheetScrollContent: { paddingBottom: 26 },
  sheetFooter: { paddingTop: 10, flexShrink: 0 },
  sheetHandle: {
    alignSelf: 'center',
    width: 46,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.marigold,
    marginBottom: 8,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
});
