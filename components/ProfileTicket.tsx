import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useFonts } from 'expo-font';

import BrandedQRCode from './ui/BrandedQRCode';
import {
  colors as lightColors,
  fontWeight,
} from '../constants/tokens';
import type { PublicProfile } from '../lib/api';
import { buildProfileQrValue, formatMemberId } from '../lib/profileQr';

// The member's digital parking ticket, carrying their profile QR code.
//
// Follows the parkcity-web ticket (components/sections/Exit.tsx): a calm
// cream ticket with one hero element, generous space, Barlow Condensed
// uppercase type, wide caps labels, a 2px dashed perforation with real
// semicircle bites, and a stub holding only the P mark and one caps line.
//
// Like a printed ticket it looks the same in light and dark mode, so it uses
// fixed colours. The outer canvas is part of the component: it's what gets
// saved/shared as a PNG, and the bites are "holes" showing it.

const PALETTE = {
  canvas: lightColors.background, // cream #FAF6EE
  paper: '#FFFDF8',
  ink: lightColors.text,
  muted: lightColors.textSecondary,
  line: lightColors.border,
  lineStrong: lightColors.borderStrong,
  gold: lightColors.gold,
  goldDeep: lightColors.goldDeep,
  qrInk: '#14110C',
};

const DISPLAY_FONT = 'BarlowCondensed-SemiBold';

const CANVAS_PADDING = 20;
const RADIUS = 28;
const PAD = 28;
const BITE = 14; // bite radius, the web's --cut-r
const STUB_HEIGHT = 72; // the web's --stub-h (4.5rem)
const MARK = require('../assets/splash-mark.png');
const DASHES = Array.from({ length: 20 }, (_, i) => i);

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

const ProfileTicket = forwardRef<View, Props>(function ProfileTicket(
  { profile, width },
  ref
) {
  const [fontLoaded] = useFonts({
    [DISPLAY_FONT]: require('../assets/fonts/BarlowCondensed-SemiBold.ttf'),
  });

  const display = fontLoaded
    ? { fontFamily: DISPLAY_FONT }
    : { fontWeight: fontWeight.bold };

  const qrValue = buildProfileQrValue(profile.public_id);
  const qrSize = Math.round(width * 0.62);
  const displayName = profile.name?.trim() || 'ParkCity member';
  const since = memberSince(profile.member_since);

  return (
    // collapsable={false}: Android must keep this view so it can be captured.
    <View ref={ref} collapsable={false} style={styles.canvas}>
      <View style={[styles.shadowWrap, { width }]}>
        <View style={styles.ticket}>
          {/* ---------- Ticket body ---------- */}
          <View style={styles.body}>
            {/* Header: brand + pass type */}
            <View style={styles.headerRow}>
              <View style={styles.brand}>
                <Image
                  source={MARK}
                  style={styles.brandMark}
                  contentFit="contain"
                  accessible={false}
                />
                <Text style={[styles.wordmark, display]}>PARKCITY</Text>
              </View>
              <Text style={[styles.caps, styles.passType]}>MEMBER PASS</Text>
            </View>

            {/* The hero: the QR, straight on the paper */}
            <View style={styles.qrBlock}>
              <BrandedQRCode
                value={qrValue}
                size={qrSize}
                color={PALETTE.qrInk}
                eyeColor={PALETTE.goldDeep}
                background={PALETTE.paper}
                logo={MARK}
              />
            </View>

            {/* Who it's issued to */}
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
                    <Text style={[styles.avatarInitials, display]}>
                      {initialsOf(profile.name)}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.identityText}>
                <Text
                  style={[styles.name, display]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {displayName.toUpperCase()}
                </Text>
                {since && (
                  <Text style={styles.caps}>MEMBER SINCE {since}</Text>
                )}
              </View>
            </View>
          </View>

          {/* ---------- Stub, below the perforation ---------- */}
          <View style={styles.stub}>
            {/* Perforation: a 2px dashed line along the stub's top edge.
                Drawn as dashes because Android can't dash a single border. */}
            <View style={styles.perforation} pointerEvents="none">
              {DASHES.map((d) => (
                <View key={d} style={styles.dash} />
              ))}
            </View>

            <Image
              source={MARK}
              style={styles.stubMark}
              contentFit="contain"
              accessible={false}
            />
            <Text
              style={[styles.caps, styles.memberId]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              accessibilityLabel={`Member ID ${formatMemberId(profile.public_id)}`}
            >
              {formatMemberId(profile.public_id)}
            </Text>
          </View>

          {/* Semicircle bites cut on the perforation line. They show the
              canvas, so they read as holes in the paper. */}
          <View style={[styles.bite, styles.biteLeft]} pointerEvents="none" />
          <View style={[styles.bite, styles.biteRight]} pointerEvents="none" />
        </View>
      </View>
    </View>
  );
});

export default ProfileTicket;

export const PROFILE_TICKET_CANVAS_PADDING = CANVAS_PADDING;

// Wide caps labels: the web's `caps` utility (11px, 600, 0.22em).
const CAPS_TRACKING = 11 * 0.22;

const styles = StyleSheet.create({
  canvas: {
    alignSelf: 'center',
    padding: CANVAS_PADDING,
    backgroundColor: PALETTE.canvas,
    borderRadius: RADIUS + CANVAS_PADDING / 2,
  },

  // Warm shadow outside the clipped ticket (iOS drops shadows on views with
  // overflow hidden). Shadow colour #3B2F15, like the web's --shadow-lg.
  shadowWrap: {
    borderRadius: RADIUS,
    backgroundColor: PALETTE.paper,
    shadowColor: '#3B2F15',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },

  ticket: {
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: PALETTE.line,
    backgroundColor: PALETTE.paper,
    overflow: 'hidden',
  },

  body: {
    paddingHorizontal: PAD,
    paddingTop: PAD - 2,
    paddingBottom: PAD,
  },

  caps: {
    color: PALETTE.muted,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: fontWeight.semibold,
    letterSpacing: CAPS_TRACKING,
  },

  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  brandMark: {
    width: 18,
    height: 18,
  },

  wordmark: {
    color: PALETTE.ink,
    fontSize: 17,
    lineHeight: 20,
    letterSpacing: 3,
  },

  passType: {
    color: PALETTE.goldDeep,
  },

  qrBlock: {
    alignItems: 'center',
    marginTop: 26,
  },

  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    maxWidth: '100%',
    gap: 12,
    marginTop: 22,
  },

  avatarRing: {
    padding: 2,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: PALETTE.gold,
  },

  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },

  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: lightColors.champagneSoft,
  },

  avatarInitials: {
    color: PALETTE.goldDeep,
    fontSize: 18,
  },

  identityText: {
    flexShrink: 1,
    minWidth: 0,
  },

  // The member's name is the ticket's title.
  name: {
    color: PALETTE.ink,
    fontSize: 26,
    lineHeight: 28,
    letterSpacing: 0.8,
  },

  // Stub: fixed height so the perforation (its 2px dashed top border) and
  // the bites line up exactly. Centred mark + one caps line, like the web.
  stub: {
    height: STUB_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: PAD,
  },

  perforation: {
    position: 'absolute',
    top: 0,
    left: BITE + 6,
    right: BITE + 6,
    height: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  dash: {
    width: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: PALETTE.lineStrong,
  },

  stubMark: {
    width: 20,
    height: 20,
  },

  memberId: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    color: PALETTE.muted,
  },

  // Bites centred on the perforation line (1px inside the stub's top edge).
  bite: {
    position: 'absolute',
    bottom: STUB_HEIGHT - 1 - BITE,
    width: BITE * 2,
    height: BITE * 2,
    borderRadius: BITE,
    backgroundColor: PALETTE.canvas,
  },

  biteLeft: {
    left: -BITE,
  },

  biteRight: {
    right: -BITE,
  },
});
