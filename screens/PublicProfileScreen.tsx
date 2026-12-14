import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../App';
import { useTheme } from '../contexts/ThemeContext';
import { supabase } from '../lib/supabase';
import {
  getPublicProfile,
  PublicProfileError,
  type PublicProfile,
} from '../lib/api';
import { getErrorMessage } from '../lib/errorMessage';
import { formatMemberId, isValidPublicId } from '../lib/profileQr';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';

import PrimaryButton from '../components/ui/PrimaryButton';
import EmptyState from '../components/ui/EmptyState';

type Props = NativeStackScreenProps<RootStackParamList, 'PublicProfile'>;

type LoadState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error'; message: string }
  | { status: 'ready'; profile: PublicProfile };

function initialsOf(name: string | null) {
  if (!name) return 'P';
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '');
  return letters.join('') || 'P';
}

function memberSince(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export default function PublicProfileScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { publicId } = route.params;

  const [state, setState] = useState<LoadState>({ status: 'loading' });

  const load = useCallback(async () => {
    // Deep links and scans are validated before navigating; check again so a
    // malformed id never reaches the server.
    if (!isValidPublicId(publicId)) {
      setState({ status: 'unavailable' });
      return;
    }

    setState({ status: 'loading' });
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setState({ status: 'error', message: 'Sign in again to view profiles.' });
        return;
      }

      const profile = await getPublicProfile(session.access_token, publicId);
      setState({ status: 'ready', profile });
    } catch (error) {
      if (error instanceof PublicProfileError) {
        if (error.status === 404 || error.status === 400) {
          setState({ status: 'unavailable' });
          return;
        }
        if (error.status === 429) {
          setState({
            status: 'error',
            message: 'Too many scans in a short time. Wait a moment and try again.',
          });
          return;
        }
      }
      setState({
        status: 'error',
        message: getErrorMessage(error, "Couldn't load this profile."),
      });
    }
  }, [publicId]);

  useEffect(() => {
    void load();
  }, [load]);

  const scanAgain = () => navigation.replace('ScanQR');

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </Pressable>
      </View>

      {state.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : state.status === 'unavailable' ? (
        <View style={styles.center}>
          <EmptyState
            icon="person-remove-outline"
            heading="Profile unavailable"
            subtext="This ParkCity profile isn’t available. The code may be wrong, or the account may have been removed."
          />
          <PrimaryButton
            title="Scan another code"
            onPress={scanAgain}
            style={styles.stateButton}
          />
        </View>
      ) : state.status === 'error' ? (
        <View style={styles.center}>
          <EmptyState
            icon="cloud-offline-outline"
            heading="Couldn't load this profile"
            subtext={state.message}
          />
          <PrimaryButton
            title="Try again"
            onPress={() => void load()}
            style={styles.stateButton}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + spacing.xl },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.avatarRing}>
              {state.profile.avatar_url ? (
                <Image
                  source={{ uri: state.profile.avatar_url }}
                  style={styles.avatar}
                  contentFit="cover"
                  accessibilityLabel={`${state.profile.name ?? 'Member'}'s photo`}
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitials}>
                    {initialsOf(state.profile.name)}
                  </Text>
                </View>
              )}
            </View>

            <Text style={styles.name} numberOfLines={2}>
              {state.profile.name?.trim() || 'ParkCity member'}
            </Text>

            <View style={styles.memberRow}>
              <View style={styles.diamond} />
              <Text style={styles.memberLabel}>PARKCITY MEMBER</Text>
              <View style={styles.diamond} />
            </View>

            <View style={styles.divider} />

            <View style={styles.fields}>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>MEMBER ID</Text>
                <Text style={styles.fieldValue}>
                  {formatMemberId(state.profile.public_id)}
                </Text>
              </View>

              {memberSince(state.profile.member_since) && (
                <View style={[styles.field, styles.fieldRight]}>
                  <Text style={styles.fieldLabel}>MEMBER SINCE</Text>
                  <Text style={styles.fieldValue}>
                    {memberSince(state.profile.member_since)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <PrimaryButton
            title="Scan another code"
            variant="outline"
            onPress={scanAgain}
            style={styles.scanButton}
          />
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },

    header: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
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
      ...shadow.sm,
    },

    pressed: {
      opacity: 0.75,
    },

    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },

    stateButton: {
      alignSelf: 'center',
      minWidth: 200,
      paddingHorizontal: spacing.xl,
    },

    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
    },

    card: {
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xl,
      paddingBottom: spacing.lg,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.champagne,
      backgroundColor: colors.surface,
      ...shadow.md,
    },

    avatarRing: {
      padding: 4,
      borderRadius: 60,
      borderWidth: 1.5,
      borderColor: colors.gold,
    },

    avatar: {
      width: 104,
      height: 104,
      borderRadius: 52,
    },

    avatarFallback: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.champagneSoft,
    },

    avatarInitials: {
      color: colors.goldDeep,
      fontSize: 34,
      fontWeight: fontWeight.bold,
    },

    name: {
      marginTop: spacing.md,
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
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
      backgroundColor: colors.gold,
      transform: [{ rotate: '45deg' }],
    },

    memberLabel: {
      color: colors.goldDeep,
      fontSize: 10.5,
      fontWeight: fontWeight.semibold,
      letterSpacing: 2,
    },

    divider: {
      alignSelf: 'stretch',
      height: StyleSheet.hairlineWidth,
      marginTop: spacing.lg,
      marginBottom: spacing.md,
      backgroundColor: colors.border,
    },

    fields: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.md,
    },

    field: {
      flexShrink: 1,
    },

    fieldRight: {
      alignItems: 'flex-end',
    },

    fieldLabel: {
      color: colors.textSecondary,
      fontSize: 9.5,
      fontWeight: fontWeight.semibold,
      letterSpacing: 1.2,
    },

    fieldValue: {
      marginTop: 3,
      color: colors.text,
      fontSize: typography.small,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.6,
    },

    scanButton: {
      marginTop: spacing.lg,
    },
  });
