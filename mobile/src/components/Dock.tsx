import React, { useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, shadows } from '@/theme/tokens';
import { CrewIcon, HomeIcon, MicIcon, SkillsIcon, YouIcon } from './icons';
import { PopIn } from './painted/Motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const TABS: Record<string, { label: string; icon: (active: boolean) => React.ReactNode }> = {
  index: { label: 'Today', icon: (active) => <HomeIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2.1} /> },
  crew: { label: 'Crew', icon: (active) => <CrewIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2.1} /> },
  skills: { label: 'Skills', icon: (active) => <SkillsIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2.1} /> },
  you: { label: 'You', icon: (active) => <YouIcon size={21} color={colors.ink} strokeWidth={active ? 2.5 : 2.1} /> },
};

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
      <PopIn key={active ? 'on' : 'off'} from={0.72}>
        <View style={[styles.iconToken, active && styles.iconTokenActive]}>{tab.icon(active)}</View>
      </PopIn>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
        {tab.label}
      </Text>
    </Pressable>
  );
}

/** Painted bottom dock: Today · Crew · raised Log/Record · Skills · You. */
export function Dock({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [micScale] = useState(() => new Animated.Value(1));
  const activeName = state.routes[state.index]?.name ?? 'index';
  const pressMic = (to: number) => {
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
      <View style={styles.bar}>
        <TabButton name="index" active={activeName === 'index'} onPress={() => go('index')} />
        <TabButton name="crew" active={activeName === 'crew'} onPress={() => go('crew')} />

        <View style={styles.centerSlot}>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="Log practice or record a proof"
            onPress={() => router.push('/log')}
            onPressIn={() => pressMic(0.9)}
            onPressOut={() => pressMic(1)}
            style={[styles.mic, { transform: [{ scale: micScale }] }]}
          >
            <MicIcon size={27} color={colors.cream} />
          </AnimatedPressable>
          <Text style={styles.centerLabel}>Log</Text>
        </View>

        <TabButton name="skills" active={activeName === 'skills'} onPress={() => go('skills')} />
        <TabButton name="you" active={activeName === 'you'} onPress={() => go('you')} />
      </View>
    </View>
  );
}

const BAR_HEIGHT = 62;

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
  },
  tab: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconToken: {
    width: 34,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  iconTokenActive: {
    backgroundColor: colors.marigold,
    borderColor: colors.ink,
    ...shadows.cardSmall,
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
    width: 76,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  mic: {
    position: 'absolute',
    top: -24,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.vermilion,
    borderWidth: 3,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '2px 3px 0px #1b1a2f',
  },
  centerLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    color: colors.ink,
  },
});
