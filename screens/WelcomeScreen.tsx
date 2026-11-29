
import { haptics } from '../lib/haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../App';
import {
  colors,
  fontWeight,
  shadow,
  spacing,
} from '../constants/tokens';
import {
  ONBOARDING_LOGO_ASPECT_RATIO,
  onboardingImages,
} from '../constants/images';

type Props = NativeStackScreenProps<RootStackParamList, 'Welcome'>;

const KNOB_SIZE = 54;
const SLIDER_PADDING = 6;
// Clicks felt along the slider track, like the detents of a dial.
const NOTCHES = 10;

export default function WelcomeScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [sliderWidth, setSliderWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  // Last notch the knob passed, so each click fires once.
  const lastNotch = useRef(0);

  // Logo entrance: fade up once, or appear instantly with Reduce Motion.
  const intro = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;

    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduceMotion) => {
        if (cancelled) return;

        if (reduceMotion) {
          intro.setValue(1);
          return;
        }

        Animated.timing(intro, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }).start();
      });

    return () => {
      cancelled = true;
    };
  }, [intro]);

  // Coming back from the sign-in screen, the knob starts over.
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        translateX.setValue(0);
      }),
    [navigation, translateX],
  );

  const maxTravel = Math.max(
    0,
    sliderWidth - KNOB_SIZE - SLIDER_PADDING * 2,
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 5,

        onPanResponderMove: (_, gesture) => {
          const position = Math.max(
            0,
            Math.min(maxTravel, gesture.dx),
          );

          translateX.setValue(position);

          // Ratchet feel: a click at each notch along the track, both ways,
          // and a firmer one when the knob hits the end.
          const notch =
            maxTravel > 0 ? Math.round((position / maxTravel) * NOTCHES) : 0;
          if (notch !== lastNotch.current) {
            lastNotch.current = notch;
            if (notch === NOTCHES) haptics.medium();
            else haptics.selection();
          }
        },

        onPanResponderRelease: (_, gesture) => {
          const reachedEnd = lastNotch.current === NOTCHES;
          lastNotch.current = 0;

          if (gesture.dx >= maxTravel * 0.75 && maxTravel > 0) {
            // Already felt the end-stop while dragging? Don't repeat it.
            if (!reachedEnd) haptics.medium();
            Animated.spring(translateX, {
              toValue: maxTravel,
              useNativeDriver: true,
            }).start(() => {
              navigation.navigate('EmailLogin', {});
            });
          } else {
            Animated.spring(translateX, {
              toValue: 0,
              friction: 6,
              tension: 60,
              useNativeDriver: true,
            }).start();
          }
        },

        onPanResponderTerminate: () => {
          lastNotch.current = 0;
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [maxTravel, navigation, translateX],
  );

  // The label fades out as the knob slides over it.
  const labelOpacity = translateX.interpolate({
    inputRange: [0, Math.max(1, maxTravel * 0.6)],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const logoWidth = Math.min(windowWidth * 0.74, 340);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <Image
        source={onboardingImages.welcomeBackground}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition="bottom"
        accessible={false}
      />

      <Animated.View
        style={[
          styles.logoArea,
          { paddingTop: insets.top },
          {
            opacity: intro,
            transform: [
              {
                translateY: intro.interpolate({
                  inputRange: [0, 1],
                  outputRange: [14, 0],
                }),
              },
            ],
          },
        ]}
      >
        <Image
          source={onboardingImages.logo}
          style={{
            width: logoWidth,
            aspectRatio: ONBOARDING_LOGO_ASPECT_RATIO,
          }}
          contentFit="contain"
          accessibilityLabel="ParkCity. Intelligence in every space."
        />
      </Animated.View>

      <View
        style={[
          styles.sliderArea,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
      >
        <View
          style={styles.slider}
          onLayout={(event) =>
            setSliderWidth(event.nativeEvent.layout.width)
          }
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Slide to get started"
          accessibilityHint="Drag the arrow to the right to continue to sign in"
          accessibilityActions={[
            { name: 'activate', label: 'Get started' },
            { name: 'increment', label: 'Get started' },
          ]}
          onAccessibilityAction={() =>
            navigation.navigate('EmailLogin', {})
          }
        >
          {/* Green trail that follows the knob. It starts off to the left
              and moves with the knob, so its right edge tracks it. */}
          <View style={styles.trailClip} pointerEvents="none">
            <Animated.View
              style={[
                styles.trail,
                {
                  left: SLIDER_PADDING - maxTravel,
                  width: maxTravel + KNOB_SIZE,
                  transform: [{ translateX }],
                },
              ]}
            />
          </View>

          <Animated.Text
            style={[styles.sliderText, { opacity: labelOpacity }]}
          >
            Slide to get started
          </Animated.Text>

          <Animated.View
            {...panResponder.panHandlers}
            style={[
              styles.sliderKnob,
              {
                transform: [{ translateX }],
              },
            ]}
          >
            <Ionicons
              name="arrow-forward"
              size={24}
              color={colors.white}
            />
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // Matches the artwork while it loads.
    backgroundColor: '#F8E6D1',
  },

  logoArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // Keeps the logo above the skyline in the artwork.
    paddingBottom: '22%',
  },

  sliderArea: {
    paddingHorizontal: spacing.lg,
  },

  slider: {
    width: '100%',
    height: KNOB_SIZE + SLIDER_PADDING * 2,
    borderRadius: (KNOB_SIZE + SLIDER_PADDING * 2) / 2,
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.95)',
    justifyContent: 'center',
    alignItems: 'center',
    ...shadow.md,
  },

  trailClip: {
    ...StyleSheet.absoluteFill,
    borderRadius: (KNOB_SIZE + SLIDER_PADDING * 2) / 2,
    overflow: 'hidden',
  },

  trail: {
    position: 'absolute',
    top: SLIDER_PADDING,
    height: KNOB_SIZE,
    borderRadius: KNOB_SIZE / 2,
    backgroundColor: 'rgba(22,134,83,0.14)',
  },

  sliderText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.2,
  },

  sliderKnob: {
    position: 'absolute',
    left: SLIDER_PADDING,
    top: SLIDER_PADDING,
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    borderRadius: KNOB_SIZE / 2,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadow.sm,
  },
});
