import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, shadows } from '@/theme/tokens';
import { DUR, EASE_OUT } from '@/theme/motion';
import { CrewIcon, HomeIcon, SkillsIcon, YouIcon } from './icons';
import { OllieStamp } from './painted/Ollie';
import { useReducedMotion } from './painted/Motion';
import { useOllieChat } from '@/state/ollieChat';
import { rememberOllieOrigin } from '@/state/ollieMorph';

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

/**
 * Painted pastel dock: cream bar with an ink top edge, a springing pastel indicator pill
 * with ink outline + offset shadow gliding between Today / Crew / Skills / You, and a raised
 * painted Ollie button (opens the Talk to Ollie sheet; Ollie logs practice, changes plans
 * and adds skills in chat).
 */
export function Dock({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { openOllie } = useOllieChat();
  const ollieBtnRef = useRef<React.ComponentRef<typeof View> | null>(null);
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
      duration: DUR.state,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlot, barW, reduced, indicatorX, indicatorOpacity]);

  const pressMic = (to: number) => {
    if (reduced) return;
    Animated.timing(micScale, {
      toValue: to,
      duration: to < 1 ? DUR.press : 140,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  };
  const go = (name: string) => {
    if (activeName === name) return;
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    navigateToTab(route.key);
  };
  /* The Ollie button measures itself, then the chat sheet morphs out of that exact rect. */
  const openOllieFromDock = () => {
    const go = () => openOllie({ surface: 'coach' });
    const node = ollieBtnRef.current;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) rememberOllieOrigin({ x, y, width, height });
        go();
      });
    } else {
      go();
    }
  };

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom }]}>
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
          <View ref={ollieBtnRef} collapsable={false} style={styles.ollieWrap}>
            <AnimatedPressable
              testID="dock-ollie"
              accessibilityRole="button"
              accessibilityLabel="Talk to Ollie"
              onPress={openOllieFromDock}
              onPressIn={() => pressMic(0.9)}
              onPressOut={() => pressMic(1)}
              style={[styles.mic, { transform: [{ scale: micScale }] }]}
            >
              <OllieStamp size={40} />
            </AnimatedPressable>
          </View>
          <Text style={styles.centerLabel}>Ollie</Text>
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
    backgroundColor: colors.cream,
    borderTopWidth: 2,
    borderTopColor: colors.ink,
    ...shadows.dock,
  },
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
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
    ...shadows.cardSmall,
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
    color: colors.inkSoft,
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
  ollieWrap: {
    position: 'absolute',
    top: -22,
    width: 56,
    height: 56,
  },
  mic: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.butter,
    borderWidth: 3,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    boxShadow: '2px 3px 0px #272838',
  },
  centerLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    color: colors.ink,
  },
});
