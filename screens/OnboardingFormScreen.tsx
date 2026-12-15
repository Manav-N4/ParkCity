
import { haptics } from '../lib/haptics';
import { getErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import NumberPlateInput from '../components/ui/NumberPlateInput';
import PrimaryButton from '../components/ui/PrimaryButton';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { useKeyboardAwareScroll } from '../hooks/useKeyboardAwareScroll';
import { completeOnboarding } from '../lib/api';
import { supabase } from '../lib/supabase';
import {
  checkVehicleNumber,
  normalizeVehicleNumber,
  vehicleNumberMessage,
} from '../lib/vehicleNumber';

// Limits mirror the server (backend/routes/user.js).
const NAME_MAX = 100;
const ADDRESS_MAX = 300;
const ONBOARDING_MAX_VEHICLES = 3;
const STEP_COUNT = 3;

type VehicleRow = { key: number; value: string };

type RowCheck = {
  normalized: string;
  error: string | null;
  valid: boolean;
};

function nameFromMetadata(metadata: Record<string, unknown> | undefined) {
  const raw = metadata?.full_name ?? metadata?.name;
  return typeof raw === 'string' ? raw.trim().slice(0, NAME_MAX) : '';
}

export default function OnboardingFormScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardAwareScroll();
  const { user, profile, setProfile } = useAuth();
  const { showDialog } = useDialog();

  const [step, setStep] = useState(0);

  // Step 1: name, pre-filled from the profile or the Google account.
  const [name, setName] = useState(
    () => profile?.name?.trim() || nameFromMetadata(user?.user_metadata)
  );
  const [nameTouched, setNameTouched] = useState(false);

  // Step 2: vehicles.
  const nextRowKey = useRef(1);
  const [vehicleRows, setVehicleRows] = useState<VehicleRow[]>([
    { key: 0, value: '' },
  ]);
  const [touchedRows, setTouchedRows] = useState<Set<number>>(new Set());
  const [vehiclesAttempted, setVehiclesAttempted] = useState(false);

  // Step 3: address (optional).
  const [address, setAddress] = useState(profile?.address ?? '');

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [signingOut, setSigningOut] = useState(false);

  // ---- Step transition --------------------------------------------------

  const transition = useRef(new Animated.Value(1)).current;
  const direction = useRef(1);
  const reduceMotion = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotion.current = enabled;
      })
      .catch(() => {});
  }, []);

  const goToStep = (next: number) => {
    direction.current = next > step ? 1 : -1;
    setStep(next);
    keyboard.scrollRef.current?.scrollTo({ y: 0, animated: false });

    if (reduceMotion.current) {
      transition.setValue(1);
      return;
    }

    transition.setValue(0);
    Animated.timing(transition, {
      toValue: 1,
      duration: 260,
      useNativeDriver: true,
    }).start();
  };

  const stepStyle = {
    opacity: transition,
    transform: [
      {
        translateX: transition.interpolate({
          inputRange: [0, 1],
          outputRange: [24 * direction.current, 0],
        }),
      },
    ],
  };

  // Android Back goes to the previous step; on the first step it behaves as
  // it would on any root screen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (step > 0 && !submitting) {
          goToStep(step - 1);
          return true;
        }
        return false;
      }
    );

    return () => subscription.remove();
    // goToStep only depends on `step`, which is listed.
  }, [step, submitting]);

  // ---- Validation -------------------------------------------------------

  const trimmedName = name.trim();
  const nameValid = trimmedName.length >= 1 && trimmedName.length <= NAME_MAX;

  const rowChecks: RowCheck[] = useMemo(() => {
    const seen = new Set<string>();
    const filledCount = vehicleRows.filter(
      (row) => normalizeVehicleNumber(row.value).length > 0
    ).length;

    return vehicleRows.map((row, index) => {
      const normalized = normalizeVehicleNumber(row.value);
      const showError = vehiclesAttempted || touchedRows.has(row.key);

      if (normalized.length === 0) {
        // Empty extra rows are ignored; one vehicle is required overall.
        const required = filledCount === 0 && index === 0;
        return {
          normalized,
          valid: false,
          error:
            required && showError ? 'Enter your vehicle number' : null,
        };
      }

      const plateCheck = checkVehicleNumber(normalized);
      if (!plateCheck.valid) {
        return {
          normalized,
          valid: false,
          error: showError ? vehicleNumberMessage(plateCheck.reason) : null,
        };
      }

      if (seen.has(normalized)) {
        return { normalized, valid: false, error: 'Already added' };
      }

      seen.add(normalized);
      return { normalized, valid: true, error: null };
    });
  }, [vehicleRows, touchedRows, vehiclesAttempted]);

  const vehicleNumbers = rowChecks
    .filter((check) => check.valid)
    .map((check) => check.normalized);

  const vehiclesValid =
    vehicleNumbers.length > 0 &&
    rowChecks.every((check) => check.valid || check.normalized.length === 0);

  const trimmedAddress = address.trim();

  // ---- Actions ----------------------------------------------------------

  const updateRow = (key: number, value: string) => {
    setVehicleRows((rows) =>
      rows.map((row) => (row.key === key ? { ...row, value } : row))
    );
  };

  const markRowTouched = (key: number) => {
    setTouchedRows((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const addRow = () => {
    if (vehicleRows.length >= ONBOARDING_MAX_VEHICLES) return;
    const key = nextRowKey.current;
    nextRowKey.current += 1;
    setVehicleRows((rows) => [...rows, { key, value: '' }]);
  };

  const removeRow = (key: number) => {
    setVehicleRows((rows) => rows.filter((row) => row.key !== key));
  };

  const handleContinue = () => {
    if (step === 0) {
      setNameTouched(true);
      if (!nameValid) {
        haptics.error();
        return;
      }
      goToStep(1);
      return;
    }

    if (step === 1) {
      setVehiclesAttempted(true);
      if (!vehiclesValid) {
        haptics.error();
        return;
      }
      goToStep(2);
      return;
    }

    void handleSubmit();
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (!nameValid) {
      goToStep(0);
      return;
    }
    if (!vehiclesValid) {
      goToStep(1);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;

      const accessToken = data.session?.access_token;
      if (!accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const updatedProfile = await completeOnboarding(accessToken, {
        name: trimmedName,
        address: trimmedAddress.length > 0 ? trimmedAddress : null,
        vehicles: vehicleNumbers,
      });

      // The app switches to the next screen once the profile is complete.
      haptics.success();
      setProfile(updatedProfile);
    } catch (error) {
      console.error('Onboarding failed:', error);
      showDialog({
        type: 'error',
        title: "Couldn't finish setup",
        message:
          getErrorMessage(error, 'Please try again.'),
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSignOut = () => {
    showDialog({
      type: 'confirmation',
      title: 'Sign out?',
      message: 'Your details on this screen will not be saved.',
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        {
          label: 'Sign out',
          variant: 'destructive',
          onPress: async () => {
            setSigningOut(true);
            try {
              const { error } = await supabase.auth.signOut();
              if (error) throw error;
            } catch {
              setSigningOut(false);
              showDialog({
                type: 'error',
                title: 'Sign out failed',
                message: 'Could not sign out. Please try again.',
              });
            }
          },
        },
      ],
    });
  };

  // ---- Render -----------------------------------------------------------

  const initial = (trimmedName || user?.email || '?').charAt(0).toUpperCase();

  const titles = [
    {
      title: 'What should we call you?',
      subtitle: 'This is the name shown on your ParkCity profile.',
    },
    {
      title: 'Add your vehicle',
      subtitle: `Add up to ${ONBOARDING_MAX_VEHICLES} now. You can manage vehicles later from your profile.`,
    },
    {
      title: 'Your address',
      subtitle: 'Optional. You can add or change it later from your profile.',
    },
  ][step];

  const buttonTitle =
    step < 2 ? 'Continue' : trimmedAddress.length > 0 ? 'Finish' : 'Skip & finish';

  const renderNameStep = () => (
    <>
      <View style={styles.identityRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarInitial}>{initial}</Text>
        </View>
        {!!user?.email && (
          <View style={styles.identityText}>
            <Text style={styles.identityLabel}>Signed in as</Text>
            <Text style={styles.identityEmail} numberOfLines={1}>
              {user.email}
            </Text>
          </View>
        )}
      </View>

      <Text style={styles.fieldLabel}>Full name</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        onBlur={() => setNameTouched(true)}
        onFocus={keyboard.revealOnFocus}
        maxLength={NAME_MAX}
        placeholder="Your name"
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={handleContinue}
        selectionColor={colors.primary}
        accessibilityLabel="Full name"
        style={[
          styles.input,
          nameTouched && !nameValid && styles.inputError,
        ]}
      />
      {nameTouched && !nameValid && (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          Enter your name
        </Text>
      )}
    </>
  );

  const renderVehicleStep = () => (
    <>
      {vehicleRows.map((row, index) => {
        const check = rowChecks[index];

        return (
          <View key={row.key} style={styles.vehicleRow}>
            <View style={styles.vehicleRowHeader}>
              <Text style={styles.fieldLabel}>
                Vehicle {index + 1}
                {index === 0 ? (
                  <Text style={styles.fieldHint}> · Primary</Text>
                ) : null}
              </Text>

              {index > 0 && (
                <Pressable
                  onPress={() => removeRow(row.key)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove vehicle ${index + 1}`}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={styles.removeText}>Remove</Text>
                </Pressable>
              )}
            </View>

            <NumberPlateInput
              value={row.value}
              onChangeText={(value) => updateRow(row.key, value)}
              onFocus={keyboard.revealOnFocus}
              onBlur={() => markRowTouched(row.key)}
              accessibilityLabel={`Vehicle number ${index + 1}`}
              error={check?.error}
              valid={check?.valid}
              autoFocus={index > 0}
            />
          </View>
        );
      })}

      {vehicleRows.length < ONBOARDING_MAX_VEHICLES && (
        <Pressable
          onPress={addRow}
          accessibilityRole="button"
          accessibilityLabel="Add another vehicle"
          style={({ pressed }) => [
            styles.addVehicle,
            pressed && styles.addVehiclePressed,
          ]}
        >
          <Ionicons name="add" size={18} color={colors.primaryDeep} />
          <Text style={styles.addVehicleText}>Add another vehicle</Text>
        </Pressable>
      )}
    </>
  );

  const renderAddressStep = () => (
    <>
      <View style={styles.vehicleRowHeader}>
        <Text style={styles.fieldLabel}>
          Address <Text style={styles.fieldHint}>(optional)</Text>
        </Text>
        <Text style={styles.counter}>
          {address.length}/{ADDRESS_MAX}
        </Text>
      </View>
      <TextInput
        value={address}
        onChangeText={setAddress}
        onFocus={keyboard.revealOnFocus}
        maxLength={ADDRESS_MAX}
        multiline
        placeholder="Flat, street, area, city"
        placeholderTextColor={colors.textSecondary}
        autoComplete="street-address"
        textContentType="fullStreetAddress"
        selectionColor={colors.primary}
        accessibilityLabel="Address, optional"
        style={[styles.input, styles.inputMultiline]}
      />
    </>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Top bar: back, progress, sign out */}
      <View style={styles.topBar}>
        {step > 0 ? (
          <Pressable
            onPress={() => goToStep(step - 1)}
            disabled={submitting}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Previous step"
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </Pressable>
        ) : (
          <View style={styles.backPlaceholder} />
        )}

        <View
          style={styles.progress}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Step ${step + 1} of ${STEP_COUNT}`}
          accessibilityValue={{ min: 1, max: STEP_COUNT, now: step + 1 }}
        >
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <View
              key={index}
              style={[
                styles.progressSegment,
                index <= step && styles.progressSegmentActive,
              ]}
            />
          ))}
        </View>

        <Pressable
          onPress={handleSignOut}
          disabled={signingOut || submitting}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>

      <ScrollView
        ref={keyboard.scrollRef}
        onScroll={keyboard.handleScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom:
              Math.max(insets.bottom, spacing.md) + keyboard.keyboardHeight,
          },
        ]}
      >
        <Animated.View style={stepStyle}>
          <Text style={styles.overline}>
            STEP {step + 1} OF {STEP_COUNT}
          </Text>
          <Text style={styles.title} accessibilityRole="header">
            {titles.title}
          </Text>
          <Text style={styles.subtitle}>{titles.subtitle}</Text>

          <View style={styles.body}>
            {step === 0 && renderNameStep()}
            {step === 1 && renderVehicleStep()}
            {step === 2 && renderAddressStep()}
          </View>
        </Animated.View>

        <View style={styles.footer}>
          <PrimaryButton
            title={buttonTitle}
            onPress={handleContinue}
            loading={submitting}
            disabled={submitting || signingOut}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    pressed: {
      opacity: 0.7,
    },

    // Top bar
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
    },
    backButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.sm,
    },
    backPlaceholder: {
      width: 40,
      height: 40,
    },
    progress: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
    },
    progressSegment: {
      flex: 1,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.borderStrong,
    },
    progressSegmentActive: {
      backgroundColor: colors.primary,
    },
    signOutText: {
      color: colors.textSecondary,
      fontSize: 13.5,
      fontWeight: fontWeight.semibold,
    },

    // Content
    content: {
      flexGrow: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
    },
    overline: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
    },
    title: {
      marginTop: spacing.sm,
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },
    subtitle: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    body: {
      marginTop: spacing.lg + 4,
    },
    footer: {
      marginTop: 'auto',
      paddingTop: spacing.xl,
    },

    // Name step
    identityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: spacing.lg,
    },
    avatar: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.champagneSoft,
      borderWidth: 2,
      borderColor: colors.champagne,
    },
    avatarInitial: {
      color: colors.goldDeep,
      fontSize: 22,
      fontWeight: fontWeight.bold,
    },
    identityText: {
      flex: 1,
      minWidth: 0,
    },
    identityLabel: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
    },
    identityEmail: {
      marginTop: 2,
      color: colors.text,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: fontWeight.semibold,
    },

    // Fields
    fieldLabel: {
      marginBottom: spacing.sm,
      color: colors.text,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: fontWeight.semibold,
    },
    fieldHint: {
      color: colors.textSecondary,
      fontWeight: fontWeight.regular,
    },
    input: {
      minHeight: 52,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.textSecondary,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 16,
    },
    inputMultiline: {
      minHeight: 120,
      textAlignVertical: 'top',
    },
    inputError: {
      borderColor: colors.errorText,
    },
    errorText: {
      marginTop: 6,
      marginLeft: 4,
      color: colors.errorText,
      fontSize: typography.caption + 1,
      lineHeight: 17,
      fontWeight: fontWeight.medium,
    },
    counter: {
      marginBottom: spacing.sm,
      color: colors.textSecondary,
      fontSize: typography.caption,
    },

    // Vehicle step
    vehicleRow: {
      marginBottom: spacing.lg,
    },
    vehicleRowHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    removeText: {
      marginBottom: spacing.sm,
      color: colors.errorText,
      fontSize: 13.5,
      fontWeight: fontWeight.semibold,
    },
    addVehicle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      height: 52,
      borderRadius: radius.md,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    addVehiclePressed: {
      opacity: 0.8,
    },
    addVehicleText: {
      color: colors.primaryDeep,
      fontSize: 15,
      fontWeight: fontWeight.semibold,
    },
  });
