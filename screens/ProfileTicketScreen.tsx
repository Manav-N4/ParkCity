import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import type { RootStackParamList } from '../App';
import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import { supabase } from '../lib/supabase';
import { getMyPublicProfile, type PublicProfile } from '../lib/api';
import { getErrorMessage } from '../lib/errorMessage';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';

import ProfileTicket, {
  PROFILE_TICKET_CANVAS_PADDING,
} from '../components/ProfileTicket';
import PrimaryButton from '../components/ui/PrimaryButton';
import EmptyState from '../components/ui/EmptyState';

type Props = NativeStackScreenProps<RootStackParamList, 'ProfileTicket'>;

const TICKET_MAX_WIDTH = 330;

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; profile: PublicProfile };

export default function ProfileTicketScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { showDialog } = useDialog();

  const ticketRef = useRef<View>(null);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);

  const ticketWidth = Math.min(
    TICKET_MAX_WIDTH,
    windowWidth - spacing.lg * 2 - PROFILE_TICKET_CANVAS_PADDING * 2,
  );

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setState({
          status: 'error',
          message: 'Sign in again to view your ticket.',
        });
        return;
      }

      const profile = await getMyPublicProfile(session.access_token);
      setState({ status: 'ready', profile });
    } catch (error) {
      setState({
        status: 'error',
        message: getErrorMessage(error, "Couldn't load your ticket."),
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Renders the ticket (with its clean canvas) to a PNG in the cache folder.
  const captureTicket = async () => {
    if (!ticketRef.current) throw new Error('Ticket is not ready yet.');
    return captureRef(ticketRef, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    });
  };

  const handleShare = async () => {
    if (busy) return;
    setBusy('share');
    try {
      if (!(await Sharing.isAvailableAsync())) {
        showDialog({
          type: 'error',
          title: "Can't share on this device",
          message: 'Sharing isn’t available here. Try saving the ticket instead.',
        });
        return;
      }

      const uri = await captureTicket();
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        UTI: 'public.png',
        dialogTitle: 'Share your ParkCity ticket',
      });
    } catch (error) {
      showDialog({
        type: 'error',
        title: "Couldn't share your ticket",
        message: getErrorMessage(error, 'Please try again.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy('save');
    try {
      // Save-only access: the app never reads the user's photos.
      const permission = await requestPermissionsAsync(true);

      if (!permission.granted) {
        showDialog({
          type: 'warning',
          title: 'Allow access to save',
          message: permission.canAskAgain
            ? 'ParkCity needs permission to save your ticket to your photos.'
            : 'Photo access is off for ParkCity. Turn it on in Settings to save your ticket.',
          actions: permission.canAskAgain
            ? [{ label: 'OK', variant: 'primary' }]
            : [
                { label: 'Not now', variant: 'secondary' },
                {
                  label: 'Open settings',
                  variant: 'primary',
                  onPress: () => {
                    void Linking.openSettings();
                  },
                },
              ],
        });
        return;
      }

      const uri = await captureTicket();
      await Asset.create(uri);

      showDialog({
        type: 'success',
        title: 'Saved to your photos',
        message: 'Your ParkCity ticket is in your gallery.',
      });
    } catch (error) {
      showDialog({
        type: 'error',
        title: "Couldn't save your ticket",
        message: getErrorMessage(error, 'Please try again.'),
      });
    } finally {
      setBusy(null);
    }
  };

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

        <Text style={styles.title}>My ParkCity ticket</Text>

        <Pressable
          onPress={() => navigation.navigate('ScanQR')}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Scan a ParkCity QR code"
          hitSlop={6}
        >
          <Ionicons name="scan-outline" size={20} color={colors.text} />
        </Pressable>
      </View>

      {state.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Preparing your ticket…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View style={styles.center}>
          <EmptyState
            icon="qr-code-outline"
            heading="Couldn't load your ticket"
            subtext={state.message}
          />
          <PrimaryButton
            title="Try again"
            onPress={() => void load()}
            style={styles.retryButton}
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
          <Text style={styles.subtitle}>
            Let other ParkCity members scan this to see your profile.
          </Text>

          <ProfileTicket
            ref={ticketRef}
            profile={state.profile}
            width={ticketWidth}
          />

          <View style={styles.actions}>
            <PrimaryButton
              title="Share"
              variant="outline"
              onPress={() => void handleShare()}
              loading={busy === 'share'}
              disabled={busy !== null}
              style={styles.actionButton}
            />
            <PrimaryButton
              title="Save to photos"
              onPress={() => void handleSave()}
              loading={busy === 'save'}
              disabled={busy !== null}
              style={styles.actionButton}
            />
          </View>

          <Text style={styles.footnote}>
            Your code never changes, even if you update your name or photo.
            It only shows your name, photo and member-since date.
          </Text>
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
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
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

    title: {
      flex: 1,
      textAlign: 'center',
      color: colors.text,
      fontSize: typography.headline,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },

    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },

    loadingText: {
      marginTop: spacing.md,
      color: colors.textSecondary,
      fontSize: typography.small,
    },

    retryButton: {
      alignSelf: 'center',
      minWidth: 180,
      paddingHorizontal: spacing.xl,
    },

    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
      alignItems: 'center',
    },

    subtitle: {
      marginBottom: spacing.md,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      textAlign: 'center',
    },

    actions: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },

    actionButton: {
      flex: 1,
    },

    footnote: {
      marginTop: spacing.md,
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
      textAlign: 'center',
    },
  });
