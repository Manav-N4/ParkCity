import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useFonts } from 'expo-font';
import QRCode from 'react-native-qrcode-svg';

import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
} from '../constants/tokens';
import {
  ONBOARDING_LOGO_ASPECT_RATIO,
  onboardingImages,
} from '../constants/images';
import type { PublicProfile } from '../lib/api';
import { buildProfileQrValue, formatMemberId } from '../lib/profileQr';

// The digital parking ticket that carries a member's profile QR code.
//
// Like a printed ticket, it looks the same in light and dark mode, so it uses
// fixed colours rather than the theme. The outer "canvas" is part of the
// component: it's what gets saved/shared as a PNG, giving the image a clean
// background and letting the perforation notches read as cut-outs.

const PALETTE = {
  canvas: lightColors.background, // #FAF6EE
  ivory: '#FFFDF7',
  band: lightColors.champagneSoft,
  gold: lightColors.gold,
  goldDeep: lightColors.goldDeep,
  champagne: lightColors.champagne,
  hairline: lightColors.borderStrong,
  ink: lightColors.text,
  muted: lightColors.textSecondary,
  qrInk: '#14110C',
  qrPaper: '#FFFFFF',
};

const PLATE_FONT = 'BarlowCondensed-SemiBold';

const CANVAS_PADDING = 20;
const NOTCH = 26;
const DASHES = Array.from({ length: 16 }, (_, i) => i);

type Props = {
  profile: PublicProfile;
  // Width of the ticket itself (the canvas adds padding around it).
  width: number;
};

function initialsOf(name: string | null) {
  if (!name) return 'P';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '');
  return letters.join('') || 'P';
}

function memberSince(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date
    .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    .toUpperCase();
}

// A notch on one side of the perforation: a half-circle cut-out with a gold
// edge, clipped so only the inner half shows.
function Notch({ side }: { side: 'left' | 'right' }) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.notchClip,
        side === 'left' ? styles.notchClipLeft : styles.notchClipRight,
      ]}
    >
      <View
        style={[
          styles.notchCircle,
          side === 'left' ? styles.notchCircleLeft : styles.notchCircleRight,
        ]}
      />
    </View>
  );
}

const ProfileTicket = forwardRef<View, Props>(function ProfileTicket(
  { profile, width },
  ref
) {
  const [fontLoaded] = useFonts({
    [PLATE_FONT]: require('../assets/fonts/BarlowCondensed-SemiBold.ttf'),
  });

  const qrValue = buildProfileQrValue(profile.public_id);

  // QR sizing: the library draws its quiet zone inside `size`, so the code
  // sits on a white tile instead, with at least 4 modules of white margin
  // (a profile code is QR version 3: 29 modules).
  const qrSize = Math.round(width * 0.56);
  const qrPadding = Math.ceil((qrSize / 25) * 4);

  const displayName = profile.name?.trim() || 'ParkCity member';
  const since = memberSince(profile.member_since);
  const serialFont = fontLoaded
    ? { fontFamily: PLATE_FONT }
    : { fontWeight: fontWeight.bold };

  return (
    // collapsable={false}: Android must keep this view so it can be captured.
    <View ref={ref} collapsable={false} style={styles.canvas}>
      <View style={[styles.shadowWrap, { width }]}>
        <View style={styles.ticket}>
          {/* Brand band */}
          <View style={styles.band}>
            <Image
              source={onboardingImages.logo}
              style={[styles.logo, { aspectRatio: ONBOARDING_LOGO_ASPECT_RATIO }]}
              contentFit="contain"
              accessible={false}
            />
          </View>

          {/* Identity */}
          <View style={styles.identity}>
            <View style={styles.avatarRing}>
              {profile.avatar_url ? (
                <Image
                  source={{ uri: profile.avatar_url }}
                  style={styles.avatar}
                  contentFit="cover"
                  accessible={false}
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitials}>
                    {initialsOf(profile.name)}
                  </Text>
                </View>
              )}
            </View>

            <Text style={styles.name} numberOfLines={2}>
              {displayName}
            </Text>

            <View style={styles.memberRow}>
              <View style={styles.diamond} />
              <Text style={styles.memberLabel}>PARKCITY MEMBER</Text>
              <View style={styles.diamond} />
            </View>
          </View>

          {/* Perforation */}
          <View style={styles.perforation}>
            <Notch side="left" />
            <View style={styles.dashes}>
              {DASHES.map((d) => (
                <View key={d} style={styles.dash} />
              ))}
            </View>
            <Notch side="right" />
          </View>

          {/* QR */}
          <View style={styles.qrSection}>
            <View style={[styles.qrTile, { padding: qrPadding }]}>
              <QRCode
                value={qrValue}
                size={qrSize}
                color={PALETTE.qrInk}
                backgroundColor={PALETTE.qrPaper}
                ecl="M"
              />
            </View>

            <Text style={styles.instruction}>
              Scan to view my ParkCity profile
            </Text>
          </View>

          {/* Serial strip */}
          <View style={styles.serial}>
            <View style={styles.serialField}>
              <Text style={styles.serialLabel}>MEMBER ID</Text>
              <Text style={[styles.serialValue, serialFont]} numberOfLines={1}>
                {formatMemberId(profile.public_id)}
              </Text>
            </View>

            {since && (
              <>
                <View style={styles.serialDivider} />
                <View style={[styles.serialField, styles.serialFieldRight]}>
                  <Text style={styles.serialLabel}>MEMBER SINCE</Text>
                  <Text style={[styles.serialValue, serialFont]}>{since}</Text>
                </View>
              </>
            )}
          </View>
        </View>
      </View>
    </View>
  );
});

export default ProfileTicket;

export const PROFILE_TICKET_CANVAS_PADDING = CANVAS_PADDING;

const styles = StyleSheet.create({
  canvas: {
    alignSelf: 'center',
    padding: CANVAS_PADDING,
    backgroundColor: PALETTE.canvas,
    borderRadius: 28,
  },

  // Shadow lives outside the clipped ticket (iOS drops shadows on views
  // with overflow hidden).
  shadowWrap: {
    borderRadius: 22,
    backgroundColor: PALETTE.ivory,
    shadowColor: '#3A2A08',
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },

  ticket: {
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: PALETTE.champagne,
    backgroundColor: PALETTE.ivory,
    overflow: 'hidden',
  },

  band: {
    alignItems: 'center',
    paddingVertical: 14,
    backgroundColor: PALETTE.band,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: PALETTE.champagne,
  },

  logo: {
    width: 118,
  },

  identity: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 18,
  },

  avatarRing: {
    padding: 3,
    borderRadius: 48,
    borderWidth: 1.5,
    borderColor: PALETTE.gold,
    backgroundColor: PALETTE.ivory,
  },

  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
  },

  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.band,
  },

  avatarInitials: {
    color: PALETTE.goldDeep,
    fontSize: 26,
    fontWeight: fontWeight.bold,
  },

  name: {
    marginTop: 12,
    color: PALETTE.ink,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: fontWeight.bold,
    letterSpacing: letterSpacing.tight,
    textAlign: 'center',
  },

  memberRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  diamond: {
    width: 5,
    height: 5,
    backgroundColor: PALETTE.gold,
    transform: [{ rotate: '45deg' }],
  },

  memberLabel: {
    color: PALETTE.goldDeep,
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: fontWeight.semibold,
    letterSpacing: 2,
  },

  perforation: {
    height: NOTCH,
    justifyContent: 'center',
  },

  dashes: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: NOTCH / 2 + 10,
  },

  dash: {
    flex: 1,
    height: 1.5,
    marginHorizontal: 2.5,
    borderRadius: 1,
    backgroundColor: PALETTE.champagne,
  },

  notchClip: {
    position: 'absolute',
    top: 0,
    width: NOTCH / 2,
    height: NOTCH,
    overflow: 'hidden',
  },

  notchClipLeft: {
    left: 0,
  },

  notchClipRight: {
    right: 0,
  },

  notchCircle: {
    position: 'absolute',
    top: 0,
    width: NOTCH,
    height: NOTCH,
    borderRadius: NOTCH / 2,
    borderWidth: 1.5,
    borderColor: PALETTE.champagne,
    backgroundColor: PALETTE.canvas,
  },

  notchCircleLeft: {
    left: -NOTCH / 2,
  },

  notchCircleRight: {
    right: -NOTCH / 2,
  },

  qrSection: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 18,
  },

  qrTile: {
    borderRadius: 16,
    backgroundColor: PALETTE.qrPaper,
    borderWidth: 1,
    borderColor: PALETTE.hairline,
  },

  instruction: {
    marginTop: 12,
    color: PALETTE.muted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },

  serial: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: PALETTE.band,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: PALETTE.champagne,
  },

  serialField: {
    flex: 1,
    minWidth: 0,
  },

  serialFieldRight: {
    flex: 0,
    alignItems: 'flex-end',
  },

  serialDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginHorizontal: 14,
    backgroundColor: PALETTE.champagne,
  },

  serialLabel: {
    color: PALETTE.muted,
    fontSize: 9,
    lineHeight: 12,
    fontWeight: fontWeight.semibold,
    letterSpacing: 1.2,
  },

  serialValue: {
    marginTop: 2,
    color: PALETTE.ink,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: 1.2,
  },
});
