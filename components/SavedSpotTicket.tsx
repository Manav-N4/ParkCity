import { useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import SpotImage from './ui/SpotImage';
import VerificationBadge from './VerificationBadge';
import { useTheme } from '../contexts/ThemeContext';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';
import { freeSlotsLabel, type ParkingSpot } from '../types/parking';
import { availabilityLevel } from '../lib/availability';

// Fixed geometry, so the notches sit on the tear line and SavedScreen can
// size the swipe action and tell which cards have scrolled into view.
const PHOTO_HEIGHT = 168;
const TOP_HEIGHT = 92;
const TEAR_HEIGHT = 18;
const BOTTOM_HEIGHT = 62;
const NOTCH = 18;
const DASHES = Array.from({ length: 22 }, (_, i) => i);

export const SAVED_TICKET_HEIGHT =
  PHOTO_HEIGHT + TOP_HEIGHT + TEAR_HEIGHT + BOTTOM_HEIGHT;
export const SAVED_TICKET_GAP = spacing.md;

type Props = {
  spot: ParkingSpot;
  onPress: () => void;
  onRemove: () => void;
  removing: boolean;
  removeDisabled: boolean;
  photoVisible: boolean;
};

/**
 * Full-width saved spot, in the same ticket language as Home's "Parking
 * near you" cards: photo band, name, a perforated tear line with side
 * notches, then a stub with the rate and a View action.
 */
export default function SavedSpotTicket({
  spot,
  onPress,
  onRemove,
  removing,
  removeDisabled,
  photoVisible,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const heartScale = useRef(new Animated.Value(1)).current;

  const verificationTier =
    spot.verification_tier ??
    (spot.source === 'google_raw' ? 'google_raw' : 'unverified');

  const address =
    typeof spot.address === 'string' && spot.address.trim().length > 0
      ? spot.address.trim()
      : null;

  const slotsText = freeSlotsLabel(spot);
  const slotsLevel = availabilityLevel(spot);

  const handleRemove = () => {
    heartScale.setValue(0.75);
    Animated.spring(heartScale, {
      toValue: 1,
      friction: 4,
      tension: 180,
      useNativeDriver: true,
    }).start();
    onRemove();
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View parking details for ${spot.name}`}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.clip}>
        <SpotImage
          lookupUrl={spot.photo_lookup_url}
          variant="card"
          visible={photoVisible}
          style={styles.photo}
        >
          {/* Soft top shade so the badge and heart read on any photo */}
          <LinearGradient
            colors={['rgba(31,27,20,0.28)', 'rgba(31,27,20,0)']}
            locations={[0, 0.5]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          <View style={styles.badgePosition}>
            <VerificationBadge tier={verificationTier} variant="onImage" />
          </View>

          <Pressable
            onPress={handleRemove}
            disabled={removeDisabled}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${spot.name} from saved spots`}
            accessibilityState={{ disabled: removeDisabled, busy: removing }}
            style={({ pressed }) => [
              styles.heart,
              pressed && styles.heartPressed,
              removing && styles.heartBusy,
            ]}
          >
            <Animated.View style={{ transform: [{ scale: heartScale }] }}>
              <Ionicons name="heart" size={20} color={colors.error} />
            </Animated.View>
          </Pressable>
        </SpotImage>

        {/* Name and address */}
        <View style={styles.top}>
          <Text
            style={styles.name}
            numberOfLines={address || slotsText ? 1 : 2}
          >
            {spot.name}
          </Text>
          {address && (
            <View style={styles.addressRow}>
              <Ionicons
                name="location-outline"
                size={14}
                color={colors.textSecondary}
              />
              <Text style={styles.address} numberOfLines={1}>
                {address}
              </Text>
            </View>
          )}
          {slotsText && (
            <View style={styles.slotsRow}>
              <View
                style={[
                  styles.slotsDot,
                  slotsLevel === 'low' && styles.slotsDotLow,
                  slotsLevel === 'full' && styles.slotsDotFull,
                ]}
              />
              <Text style={styles.slotsText} numberOfLines={1}>
                {slotsText}
              </Text>
            </View>
          )}
        </View>

        {/* Perforated tear line */}
        <View style={styles.tear} pointerEvents="none">
          {DASHES.map((d) => (
            <View key={d} style={styles.dash} />
          ))}
        </View>

        {/* Stub */}
        <View style={styles.bottom}>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>RATE</Text>
            <Text style={styles.fieldValue} numberOfLines={1}>
              {spot.price_per_hour == null ? '—' : `₹${spot.price_per_hour}/hr`}
            </Text>
          </View>

          <View style={styles.viewPill}>
            <Text style={styles.viewText}>View</Text>
            <Ionicons
              name="arrow-forward"
              size={14}
              color={colors.primaryDeep}
            />
          </View>
        </View>
      </View>

      {/* Notches on the tear line, showing the screen behind */}
      <View style={[styles.notch, styles.notchLeft]} pointerEvents="none" />
      <View style={[styles.notch, styles.notchRight]} pointerEvents="none" />
    </Pressable>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    // Shadow lives on the outer view; the inner view clips the photo.
    card: {
      height: SAVED_TICKET_HEIGHT,
      marginBottom: SAVED_TICKET_GAP,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      ...shadow.md,
    },
    cardPressed: {
      transform: [{ scale: 0.985 }],
    },
    clip: {
      flex: 1,
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    photo: {
      height: PHOTO_HEIGHT,
      backgroundColor: colors.skeleton,
    },
    badgePosition: {
      position: 'absolute',
      top: 12,
      left: 12,
      maxWidth: '72%',
    },
    heart: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.favoriteBackground,
      borderWidth: 1,
      borderColor: colors.favoriteBorder,
      ...shadow.sm,
    },
    heartPressed: {
      transform: [{ scale: 0.92 }],
    },
    heartBusy: {
      opacity: 0.5,
    },
    top: {
      height: TOP_HEIGHT,
      paddingHorizontal: 18,
      justifyContent: 'center',
      gap: 3,
    },
    name: {
      color: colors.text,
      fontSize: typography.headline,
      lineHeight: typography.headlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.snug,
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    address: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: typography.small - 1,
      lineHeight: 18,
    },
    slotsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 1,
    },
    slotsDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    slotsDotLow: {
      backgroundColor: colors.warning,
    },
    slotsDotFull: {
      backgroundColor: colors.error,
    },
    slotsText: {
      color: colors.text,
      fontSize: typography.small - 1,
      lineHeight: 18,
      fontWeight: fontWeight.semibold,
    },
    tear: {
      height: TEAR_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: NOTCH / 2 + 8,
    },
    dash: {
      flex: 1,
      height: 1.5,
      marginHorizontal: 2.5,
      borderRadius: 1,
      backgroundColor: colors.borderStrong,
    },
    bottom: {
      height: BOTTOM_HEIGHT,
      paddingHorizontal: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    field: {
      flex: 1,
      minWidth: 0,
    },
    fieldLabel: {
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 13,
      letterSpacing: 1.1,
      fontWeight: fontWeight.semibold,
    },
    fieldValue: {
      marginTop: 2,
      color: colors.text,
      fontSize: typography.body - 1,
      lineHeight: 20,
      fontWeight: fontWeight.bold,
      fontVariant: ['tabular-nums'],
    },
    viewPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    viewText: {
      color: colors.primaryDeep,
      fontSize: typography.small - 1,
      fontWeight: fontWeight.semibold,
    },
    notch: {
      position: 'absolute',
      top: PHOTO_HEIGHT + TOP_HEIGHT + (TEAR_HEIGHT - NOTCH) / 2,
      width: NOTCH,
      height: NOTCH,
      borderRadius: NOTCH / 2,
      backgroundColor: colors.background,
    },
    notchLeft: {
      left: -NOTCH / 2,
    },
    notchRight: {
      right: -NOTCH / 2,
    },
  });
