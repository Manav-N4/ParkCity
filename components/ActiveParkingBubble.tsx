import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../contexts/ThemeContext';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  typography,
} from '../constants/tokens';
import { formatElapsed, useElapsedSeconds } from '../hooks/useElapsedSeconds';

type Props = {
  spotName: string;
  checkedInAt: string;
  // Distance from the screen's bottom edge, already clear of the tab bar.
  bottom: number;
  width: number;
  onPress: () => void;
};

/**
 * Floating "currently parked" pill shown above the tab bar on Home, like a
 * live-activity strip: pulsing status mark, spot name and a running timer.
 * Has its own one-second timer so Home itself doesn't re-render each tick.
 */
export default function ActiveParkingBubble({
  spotName,
  checkedInAt,
  bottom,
  width,
  onPress,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const elapsed = useElapsedSeconds(checkedInAt);

  // Soft "live" halo expanding out of the status mark.
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1800,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const haloStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
    transform: [
      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) },
    ],
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dock, { bottom }]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.bubble,
          { width },
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Currently parked at ${spotName}. View your active parking session`}
      >
        <View style={styles.mark}>
          <Animated.View style={[styles.halo, haloStyle]} />
          <View style={styles.markInner}>
            <Ionicons name="car" size={18} color={colors.white} />
          </View>
        </View>

        <View style={styles.content}>
          <View style={styles.statusRow}>
            <Text style={styles.overline}>CURRENTLY PARKED</Text>
            {elapsed !== null && (
              <>
                <View style={styles.sep} />
                <Text style={styles.timer}>{formatElapsed(elapsed)}</Text>
              </>
            )}
          </View>

          <Text style={styles.name} numberOfLines={1}>
            {spotName}
          </Text>
        </View>

        <View style={styles.chevron}>
          <Ionicons name="chevron-forward" size={16} color={colors.text} />
        </View>
      </Pressable>
    </View>
  );
}

const MARK = 40;

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    // Full-width, touch-transparent strip that centres the pill, the same
    // way the tab bar is docked, so both line up.
    dock: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 20,
    },
    bubble: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingLeft: 10,
      paddingRight: 10,
      paddingVertical: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.lg,
    },
    pressed: {
      transform: [{ scale: 0.98 }],
    },
    mark: {
      width: MARK,
      height: MARK,
      alignItems: 'center',
      justifyContent: 'center',
    },
    halo: {
      ...StyleSheet.absoluteFill,
      borderRadius: MARK / 2,
      backgroundColor: colors.primary,
    },
    markInner: {
      width: MARK,
      height: MARK,
      borderRadius: MARK / 2,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      flex: 1,
      minWidth: 0,
      gap: 1,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    overline: {
      color: colors.primaryDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
    },
    sep: {
      width: 3,
      height: 3,
      borderRadius: 1.5,
      backgroundColor: colors.borderStrong,
    },
    timer: {
      color: colors.textSecondary,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.semibold,
      letterSpacing: letterSpacing.wide,
      fontVariant: ['tabular-nums'],
    },
    name: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: 21,
      fontWeight: fontWeight.semibold,
      letterSpacing: letterSpacing.snug,
    },
    chevron: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
