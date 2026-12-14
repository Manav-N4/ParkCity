import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';

import type { RootStackParamList } from '../App';
import { useTheme } from '../contexts/ThemeContext';
import { haptics } from '../lib/haptics';
import { parseProfileQrValue } from '../lib/profileQr';
import {
  colors as lightColors,
  fontWeight,
  radius,
  spacing,
  typography,
} from '../constants/tokens';

import PrimaryButton from '../components/ui/PrimaryButton';
import EmptyState from '../components/ui/EmptyState';

type Props = NativeStackScreenProps<RootStackParamList, 'ScanQR'>;

const FRAME_SIZE = 250;
const CORNER = 34;
// How long the "not a ParkCity code" hint stays, and how long the same
// invalid code is ignored afterwards (the camera reports it many times a
// second).
const INVALID_HINT_MS = 2500;

export default function ScanQRScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const [permission, requestPermission] = useCameraPermissions();
  const [invalidHint, setInvalidHint] = useState(false);

  // Locks scanning after the first valid code, so the camera seeing the
  // same code again can't navigate twice.
  const handled = useRef(false);
  const lastInvalid = useRef<{ data: string; at: number } | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Coming back to this screen starts a fresh scan.
  useFocusEffect(
    useCallback(() => {
      handled.current = false;
      lastInvalid.current = null;
      return undefined;
    }, []),
  );

  useEffect(
    () => () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  const showInvalidHint = () => {
    setInvalidHint(true);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setInvalidHint(false), INVALID_HINT_MS);
  };

  const handleScanned = ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;

    const publicId = parseProfileQrValue(data);

    if (!publicId) {
      const now = Date.now();
      const last = lastInvalid.current;
      if (last && last.data === data && now - last.at < INVALID_HINT_MS) return;
      lastInvalid.current = { data, at: now };
      haptics.error();
      showInvalidHint();
      return;
    }

    handled.current = true;
    haptics.success();
    // Replace, so Back from the profile returns to where the scan started.
    navigation.replace('PublicProfile', { publicId });
  };

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
      <Pressable
        onPress={() => navigation.goBack()}
        style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Close scanner"
        hitSlop={6}
      >
        <Ionicons name="close" size={22} color={lightColors.white} />
      </Pressable>
      <Text style={styles.headerTitle}>Scan QR code</Text>
      <View style={styles.headerSpacer} />
    </View>
  );

  // Permission still loading.
  if (!permission) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator size="large" color={lightColors.white} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.screen, styles.permissionScreen]}>
        <View style={[styles.permissionHeader, { paddingTop: insets.top + spacing.sm }]}>
          <Pressable
            onPress={() => navigation.goBack()}
            style={({ pressed }) => [styles.lightBackButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={6}
          >
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.center}>
          <EmptyState
            icon="camera-outline"
            heading={
              permission.canAskAgain ? 'Scan ParkCity QR codes' : 'Camera access is off'
            }
            subtext={
              permission.canAskAgain
                ? 'Allow camera access to scan another member’s ParkCity ticket. The camera is only used while this screen is open.'
                : 'Turn on camera access for ParkCity in Settings to scan QR codes.'
            }
          />
          <PrimaryButton
            title={permission.canAskAgain ? 'Allow camera' : 'Open settings'}
            onPress={() => {
              if (permission.canAskAgain) {
                void requestPermission();
              } else {
                void Linking.openSettings();
              }
            }}
            style={styles.permissionButton}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* Only one camera preview may run; unmount it when not focused. */}
      {isFocused && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleScanned}
        />
      )}

      {/* Dimmed surround with a clear scanning window */}
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.dim} />
        <View style={styles.frameRow}>
          <View style={styles.dim} />
          <View style={styles.frame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
          <View style={styles.dim} />
        </View>
        <View style={[styles.dim, styles.dimBottom]}>
          <Text style={styles.instruction}>
            Point your camera at a ParkCity QR code
          </Text>
          {invalidHint && (
            <View style={styles.hint}>
              <Ionicons name="alert-circle" size={16} color={lightColors.white} />
              <Text style={styles.hintText}>
                That isn’t a ParkCity profile code
              </Text>
            </View>
          )}
        </View>
      </View>

      {header}

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <PrimaryButton
          title="Show my ticket"
          variant="outline"
          onPress={() => navigation.replace('ProfileTicket')}
          style={styles.footerButton}
        />
      </View>
    </View>
  );
}

const DIM = 'rgba(0,0,0,0.58)';

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: '#000000',
    },

    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },

    header: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
    },

    closeButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.45)',
    },

    headerTitle: {
      color: lightColors.white,
      fontSize: typography.body,
      fontWeight: fontWeight.semibold,
    },

    headerSpacer: {
      width: 40,
    },

    pressed: {
      opacity: 0.75,
    },

    overlay: {
      ...StyleSheet.absoluteFill,
    },

    dim: {
      flex: 1,
      backgroundColor: DIM,
    },

    dimBottom: {
      alignItems: 'center',
      paddingTop: spacing.lg,
      paddingHorizontal: spacing.lg,
    },

    frameRow: {
      flexDirection: 'row',
      height: FRAME_SIZE,
    },

    frame: {
      width: FRAME_SIZE,
      height: FRAME_SIZE,
    },

    corner: {
      position: 'absolute',
      width: CORNER,
      height: CORNER,
      borderColor: lightColors.champagne,
    },

    cornerTL: {
      top: 0,
      left: 0,
      borderTopWidth: 4,
      borderLeftWidth: 4,
      borderTopLeftRadius: radius.lg,
    },

    cornerTR: {
      top: 0,
      right: 0,
      borderTopWidth: 4,
      borderRightWidth: 4,
      borderTopRightRadius: radius.lg,
    },

    cornerBL: {
      bottom: 0,
      left: 0,
      borderBottomWidth: 4,
      borderLeftWidth: 4,
      borderBottomLeftRadius: radius.lg,
    },

    cornerBR: {
      bottom: 0,
      right: 0,
      borderBottomWidth: 4,
      borderRightWidth: 4,
      borderBottomRightRadius: radius.lg,
    },

    instruction: {
      color: lightColors.white,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      fontWeight: fontWeight.semibold,
      textAlign: 'center',
    },

    hint: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(217,54,54,0.9)',
    },

    hintText: {
      color: lightColors.white,
      fontSize: typography.small,
      fontWeight: fontWeight.semibold,
    },

    footer: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      bottom: 0,
    },

    footerButton: {
      backgroundColor: 'rgba(255,255,255,0.92)',
    },

    // Permission screen (normal app chrome)
    permissionScreen: {
      backgroundColor: colors.background,
    },

    permissionHeader: {
      paddingHorizontal: spacing.lg,
    },

    lightBackButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },

    permissionButton: {
      alignSelf: 'center',
      minWidth: 200,
      paddingHorizontal: spacing.xl,
    },
  });
