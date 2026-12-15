
import { getErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../App';
import { checkOutFromSpot } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';
import ElapsedRing from '../components/ui/ElapsedRing';
import PrimaryButton from '../components/ui/PrimaryButton';

type Props = NativeStackScreenProps<
  RootStackParamList,
  'ActiveParking'
>;

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatTime(dateString: string) {
  return new Date(dateString).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

// Ticket perforation: semicircle bites cut into both edges of the pass.
const BITE = 12;
const DASHES = Array.from({ length: 24 }, (_, i) => i);

export default function ActiveParkingScreen({
  route,
  navigation,
}: Props) {
  const { session } = route.params;
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { showDialog } = useDialog();

  const [checkingOut, setCheckingOut] = useState(false);
  const [actionBarHeight, setActionBarHeight] = useState(80);

  const ringSize = width < 360 ? 184 : 212;

  // Soft "live" pulse on the status dot.
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const pulseStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
    transform: [
      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) },
    ],
  };

  const handleCheckout = () => {
    showDialog({
      type: 'confirmation',
      title: 'End parking session?',
      message: 'Are you sure you have left this parking spot?',
      actions: [
        {
          label: 'Cancel',
          variant: 'secondary',
        },
        {
          label: 'Yes, I have left',
          variant: 'destructive',
          onPress: confirmCheckout,
        },
      ],
    });
  };

  const confirmCheckout = async () => {
    if (checkingOut) return;

    setCheckingOut(true);

    try {
      const {
        data: { session: authSession },
        error,
      } = await supabase.auth.getSession();

      if (error) throw error;

      if (!authSession?.access_token) {
        throw new Error('Please sign in again to end your parking session.');
      }

      const result = await checkOutFromSpot(
        authSession.access_token,
        session.id,
      );

      const cost =
        result.estimated_cost == null
          ? 'Cost unavailable'
          : `Estimated cost: ₹${result.estimated_cost.toFixed(2)}`;

      showDialog({
        type: 'success',
        title: 'Parking session completed',
        message: `Duration: ${result.duration_minutes} minutes\n${cost}`,
        actions: [
          {
            label: 'Done',
            onPress: () => {
              // Replace so the ended session's screen is removed from the
              // stack; leaving Satisfaction then returns to where the user
              // started instead of this screen.
              navigation.replace('Satisfaction', {
                spotId: session.spot_id,
                sessionId: session.id,
              });
            },
          },
        ],
        dismissible: false,
      });
    } catch (error) {
      showDialog({
        type: 'error',
        title: 'Checkout failed',
        message:
          getErrorMessage(error, 'Could not end your parking session. Please try again.'),
      });
    } finally {
      setCheckingOut(false);
    }
  };

  const hasValidCheckIn = !Number.isNaN(
    new Date(session.checked_in_at).getTime(),
  );

  const address = session.parking_spots?.address;

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: insets.top + spacing.sm,
            paddingBottom: actionBarHeight + spacing.md,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.backButtonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to Home"
          hitSlop={6}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </Pressable>

        <View style={styles.header}>
          <Text style={styles.eyebrow}>YOUR PARKING</Text>

          <Text style={styles.title}>Active Session</Text>

          <Text style={styles.subtitle}>
            Your parking session is currently active.
          </Text>
        </View>

        {/* Session pass */}
        <View style={styles.pass}>
          {/* ---------- Where ---------- */}
          <View style={styles.passTop}>
            <View style={styles.passTopRow}>
              <View style={styles.statusChip}>
                <View style={styles.statusDotWrap}>
                  <Animated.View style={[styles.statusPulse, pulseStyle]} />
                  <View style={styles.statusDot} />
                </View>
                <Text style={styles.statusText}>Currently parked</Text>
              </View>

              <View style={styles.carMark}>
                <Ionicons name="car" size={18} color={colors.primaryDeep} />
              </View>
            </View>

            <Text style={styles.spotName} numberOfLines={2}>
              {session.parking_spots?.name ?? 'Parking location'}
            </Text>

            <View style={styles.addressRow}>
              <Ionicons
                name="location-outline"
                size={15}
                color={colors.textSecondary}
              />
              <Text style={styles.address} numberOfLines={2}>
                {address ?? 'Address unavailable'}
              </Text>
            </View>
          </View>

          {/* ---------- Perforation ---------- */}
          <View style={styles.perforationRow} pointerEvents="none">
            <View style={[styles.bite, styles.biteLeft]} />
            <View style={styles.perforation}>
              {DASHES.map((d) => (
                <View key={d} style={styles.dash} />
              ))}
            </View>
            <View style={[styles.bite, styles.biteRight]} />
          </View>

          {/* ---------- How long ---------- */}
          <View style={styles.passBottom}>
            <ElapsedRing
              startedAt={session.checked_in_at}
              size={ringSize}
            />

            {hasValidCheckIn && (
              <View style={styles.facts}>
                <View style={styles.fact}>
                  <Text style={styles.factLabel}>SESSION STARTED</Text>
                  <Text style={styles.factValue}>
                    {formatTime(session.checked_in_at)}
                  </Text>
                </View>

                <View style={styles.factDivider} />

                <View style={[styles.fact, styles.factRight]}>
                  <Text style={styles.factLabel}>DATE</Text>
                  <Text style={styles.factValue} numberOfLines={1}>
                    {formatDate(session.checked_in_at)}
                  </Text>
                </View>
              </View>
            )}
          </View>
        </View>

        <View style={styles.notice}>
          <View style={styles.noticeIcon}>
            <Ionicons
              name="information"
              size={15}
              color={colors.goldDeep}
            />
          </View>
          <Text style={styles.noticeText}>
            Remember to check out when you leave. Your parking duration and
            estimated cost will be calculated after checkout.
          </Text>
        </View>
      </ScrollView>

      {/* Floating checkout over a soft fade, no hard bar */}
      <View
        style={[
          styles.actionBar,
          { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
        onLayout={(event) =>
          setActionBarHeight(event.nativeEvent.layout.height)
        }
        pointerEvents="box-none"
      >
        <LinearGradient
          colors={[`${colors.background}00`, colors.background]}
          locations={[0, 0.45]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.actionButton}>
          <PrimaryButton
            title="I've left this parking spot"
            variant="destructive"
            onPress={handleCheckout}
            loading={checkingOut}
            disabled={checkingOut}
          />
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scroll: {
      flex: 1,
    },
    container: {
      paddingHorizontal: spacing.lg,
    },
    backButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
      ...shadow.sm,
    },
    backButtonPressed: {
      transform: [{ scale: 0.95 }],
    },
    header: {
      marginBottom: spacing.lg,
    },
    eyebrow: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
      marginBottom: spacing.xs,
    },
    title: {
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      marginTop: spacing.xs,
    },

    // Session pass
    pass: {
      borderRadius: radius.xxl,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.md,
    },
    passTop: {
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: spacing.md,
    },
    passTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    statusChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    statusDotWrap: {
      width: 8,
      height: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusPulse: {
      ...StyleSheet.absoluteFill,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    statusText: {
      color: colors.primaryDeep,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
      fontWeight: fontWeight.semibold,
    },
    carMark: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    spotName: {
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: 6,
    },
    address: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },

    // Perforation with bites showing the screen behind the pass.
    perforationRow: {
      height: BITE * 2,
      flexDirection: 'row',
      alignItems: 'center',
    },
    perforation: {
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginHorizontal: 6,
    },
    dash: {
      width: 6,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.border,
    },
    bite: {
      width: BITE * 2,
      height: BITE * 2,
      borderRadius: BITE,
      backgroundColor: colors.background,
    },
    biteLeft: {
      marginLeft: -BITE,
    },
    biteRight: {
      marginRight: -BITE,
    },

    passBottom: {
      alignItems: 'center',
      paddingTop: spacing.md,
      paddingBottom: 20,
      paddingHorizontal: 20,
    },
    facts: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 20,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    fact: {
      flex: 1,
      gap: 3,
    },
    factRight: {
      alignItems: 'flex-end',
    },
    factDivider: {
      width: StyleSheet.hairlineWidth,
      alignSelf: 'stretch',
      backgroundColor: colors.border,
      marginHorizontal: spacing.md,
    },
    factLabel: {
      color: colors.textSecondary,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.semibold,
      letterSpacing: letterSpacing.overline,
    },
    factValue: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      fontWeight: fontWeight.bold,
      fontVariant: ['tabular-nums'],
    },

    // Notice
    notice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      marginTop: spacing.md,
      padding: 14,
      borderRadius: radius.lg,
      backgroundColor: colors.champagneSoft,
    },
    noticeIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.goldDeep,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noticeText: {
      flex: 1,
      color: colors.text,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },

    // Floating action over a fade
    actionBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingTop: spacing.xl,
    },
    actionButton: {
      paddingHorizontal: spacing.lg,
    },
  });
