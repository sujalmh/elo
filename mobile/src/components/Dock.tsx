import React, { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, shadows } from '@/theme/tokens';
import { CrewIcon, HomeIcon, MicIcon, SkillsIcon, YouIcon } from './icons';
import { useReducedMotion } from './painted/Motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const TABS: Record<string, { label: string; icon: (active: boolean) => React.ReactNode }> = {
  index: { label: 'Today', icon: (active) => <HomeIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2} /> },
  crew: { label: 'Crew', icon: (active) => <CrewIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2} /> },
  skills: { label: 'Skills', icon: () => <SkillsIcon size={21} color={colors.ink} strokeWidth={2.1} /> },
  you: { label: 'You', icon: () => <YouIcon size={21} color={colors.ink} strokeWidth={2.1} /> },
};
const ORDER = ['index', 'crew', 'skills', 'you'];
const CENTER_SLOT = 76;
const BAR_HEIGHT = 64;
const INDICATOR_W = 46;
const INDICATOR_H = 30;
const INDICATOR_TOP = 8;
/* Top-to-bottom paper fade above the dock (colors.cream #FAF6F0 at increasing alpha). */
const APRON_ALPHAS = [0.15, 0.4, 0.65, 0.85, 1] as const;

/**
 * Calm pastel bottom dock: white bar, soft shadow and a springing active-tab indicator pill
 * that glides between Today / Crew / Skills / You (icon + label crossfade; no sliding pages).
 * The raised Log button stays the one primary action.
 */
export function Dock({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [barW, setBarW] = useState(0);
  const [micScale] = useState(() => new Animated.Value(1));
  const [indicatorX] = useState(() => new Animated.Value(0));
  const [indicatorOpacity] = useState(() => new Animated.Value(0));
  const activeName = state.routes[state.index]?.name ?? 'index';
  const activeSlot = Math.max(0, ORDER.indexOf(activeName));

  const indicatorCenter = (slot: number) => {
    const side = barW > 0 ? (barW - CENTER_SLOT) / ORDER.length : 0;
    if (slot < 2) return side * (slot + 0.5);
    return side * (slot + 0.5) + CENTER_SLOT;
  };

  useEffect(() => {
    if (barW <= 0) return;
    const x = indicatorCenter(activeSlot) - INDICATOR_W / 2;
    if (reduced) {
      indicatorX.setValue(x);
      indicatorOpacity.setValue(1);
      return;
    }
    Animated.spring(indicatorX, {
      toValue: x,
      useNativeDriver: true,
      friction: 9,
      tension: 95,
    }).start();
    Animated.timing(indicatorOpacity, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlot, barW, reduced, indicatorX, indicatorOpacity]);

  const pressMic = (to: number) => {
    if (reduced) return;
    // Single spring config family (speed/bounciness) — never mix with friction/tension.
    Animated.spring(micScale, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  };
  const go = (name: string) => {
    if (activeName === name) return;
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    navigateToTab(route.key);
  };

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom }]}>
      {/* Soft paper apron above the dock so scrolling content fades into the paper instead of
          hard-clipping behind the raised Log FAB. Non-interactive; bar/FAB draw above it. */}
      <View pointerEvents="none" style={styles.apron}>
        {APRON_ALPHAS.map((alpha) => (
          <View key={alpha} style={[styles.apronStrip, { backgroundColor: `rgba(250,246,240,${alpha})` }]} />
        ))}
      </View>
      <View style={styles.bar} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
        {barW > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.indicator,
              reduced
                ? { opacity: 1 }
                : { opacity: indicatorOpacity, transform: [{ translateX: indicatorX }] },
            ]}
          />
        ) : null}
        {ORDER.slice(0, 2).map((name) => (
          <TabButton key={name} name={name} active={activeName === name} onPress={() => go(name)} />
        ))}

        <View style={styles.centerSlot}>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="Log practice or record a proof"
            onPress={() => router.push('/log')}
            onPressIn={() => pressMic(0.9)}
            onPressOut={() => pressMic(1)}
            style={[styles.mic, { transform: [{ scale: micScale }] }]}
          >
            <MicIcon size={26} color={colors.white} />
          </AnimatedPressable>
          <Text style={styles.centerLabel}>Log</Text>
        </View>

        {ORDER.slice(2).map((name) => (
          <TabButton key={name} name={name} active={activeName === name} onPress={() => go(name)} />
        ))}
      </View>
    </View>
  );
}

function TabButton({
  name,
  active,
  onPress,
}: {
  name: string;
  active: boolean;
  onPress: () => void;
}) {
  const tab = TABS[name];
  if (!tab) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={tab.label}
      onPress={onPress}
      style={styles.tab}
      hitSlop={6}
    >
      <View style={styles.iconToken}>{tab.icon(active)}</View>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
        {tab.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    ...shadows.dock,
  },
  apron: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -30,
    height: 30,
  },
  apronStrip: { flex: 1 },
  bar: {
    height: BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    top: INDICATOR_TOP,
    left: 0,
    width: INDICATOR_W,
    height: INDICATOR_H,
    borderRadius: 999,
    backgroundColor: colors.lavender,
  },
  tab: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  iconToken: {
    width: 34,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 14,
    color: colors.inkMuted,
  },
  tabLabelActive: {
    fontFamily: fonts.bold,
    color: colors.ink,
  },
  centerSlot: {
    width: CENTER_SLOT,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 6,
    zIndex: 1,
  },
  mic: {
    position: 'absolute',
    top: -20,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.primary,
  },
  centerLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    color: colors.ink,
  },
});
