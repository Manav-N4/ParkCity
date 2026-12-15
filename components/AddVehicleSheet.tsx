
import { haptics } from '../lib/haptics';
import { getErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import NumberPlateInput from './ui/NumberPlateInput';
import PrimaryButton from './ui/PrimaryButton';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  spacing,
  typography,
} from '../constants/tokens';
import { useTheme } from '../contexts/ThemeContext';
import { useKeyboardAwareScroll } from '../hooks/useKeyboardAwareScroll';
import { addVehicle, type Vehicle } from '../lib/api';
import { supabase } from '../lib/supabase';
import {
  checkVehicleNumber,
  normalizeVehicleNumber,
  vehicleNumberMessage,
} from '../lib/vehicleNumber';

type Props = {
  visible: boolean;
  // Current vehicles, used for the duplicate check and the primary toggle.
  vehicles: Vehicle[];
  onClose: () => void;
  // Called with the full, ordered list returned by the server.
  onSaved: (vehicles: Vehicle[]) => void;
};

export default function AddVehicleSheet({
  visible,
  vehicles,
  onClose,
  onSaved,
}: Props) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { keyboardHeight } = useKeyboardAwareScroll();

  const [value, setValue] = useState('');
  const [makePrimary, setMakePrimary] = useState(false);
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Start fresh each time the sheet opens.
  useEffect(() => {
    if (visible) {
      setValue('');
      setMakePrimary(false);
      setTouched(false);
      setServerError(null);
    }
  }, [visible]);

  const isFirstVehicle = vehicles.length === 0;
  const normalized = normalizeVehicleNumber(value);
  const isDuplicate = vehicles.some(
    (vehicle) => vehicle.vehicle_number === normalized
  );
  const plateCheck = checkVehicleNumber(normalized);
  const isValid = plateCheck.valid && !isDuplicate;

  const fieldError =
    serverError ??
    (isDuplicate
      ? 'This vehicle is already saved'
      : touched && normalized.length > 0 && !plateCheck.valid
        ? vehicleNumberMessage(plateCheck.reason)
        : null);

  const close = () => {
    if (savingRef.current) return;
    onClose();
  };

  const handleSave = async () => {
    setTouched(true);
    if (!isValid || savingRef.current) return;

    savingRef.current = true;
    setSaving(true);
    setServerError(null);

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;

      const accessToken = data.session?.access_token;
      if (!accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const result = await addVehicle(
        accessToken,
        normalized,
        isFirstVehicle || makePrimary
      );

      savingRef.current = false;
      haptics.success();
      onSaved(result.vehicles);
    } catch (error) {
      setServerError(
        getErrorMessage(error, 'Could not add this vehicle. Please try again.')
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />

        <View
          style={[
            styles.sheet,
            {
              paddingBottom:
                Math.max(insets.bottom, spacing.md) + spacing.sm + keyboardHeight,
            },
          ]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />

          <Text style={styles.overline}>MY VEHICLES</Text>
          <Text style={styles.title} accessibilityRole="header">
            Add a vehicle
          </Text>

          <View style={styles.plate}>
            <NumberPlateInput
              value={value}
              onChangeText={(next) => {
                setValue(next);
                setServerError(null);
              }}
              onBlur={() => setTouched(true)}
              onSubmitEditing={() => void handleSave()}
              accessibilityLabel="Vehicle number"
              error={fieldError}
              valid={isValid}
              autoFocus
            />
          </View>

          {isFirstVehicle ? (
            <Text style={styles.note}>
              This will be your primary vehicle.
            </Text>
          ) : (
            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleLabel}>Make primary</Text>
                <Text style={styles.toggleHint}>
                  Shown first in your vehicles
                </Text>
              </View>
              <Switch
                value={makePrimary}
                onValueChange={setMakePrimary}
                disabled={saving}
                trackColor={{
                  false: isDark ? colors.borderStrong : colors.textSecondary,
                  true: colors.primary,
                }}
                thumbColor={colors.white}
                accessibilityLabel="Make primary"
              />
            </View>
          )}

          <View style={styles.actions}>
            <PrimaryButton
              title="Save vehicle"
              onPress={() => void handleSave()}
              loading={saving}
              disabled={saving}
            />
            <PrimaryButton
              title="Cancel"
              variant="outline"
              onPress={close}
              disabled={saving}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: colors.overlay,
    },
    sheet: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      backgroundColor: colors.background,
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      marginBottom: spacing.md,
      backgroundColor: colors.borderStrong,
    },
    overline: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
    },
    title: {
      marginTop: 4,
      color: colors.text,
      fontSize: typography.headline + 2,
      lineHeight: 27,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.snug,
    },
    plate: {
      marginTop: spacing.md,
    },
    note: {
      marginTop: spacing.md,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    toggleText: {
      flex: 1,
      minWidth: 0,
    },
    toggleLabel: {
      color: colors.text,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: fontWeight.semibold,
    },
    toggleHint: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
    },
    actions: {
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
  });
