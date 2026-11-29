
import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type TargetedEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';

import { useTheme } from '../../contexts/ThemeContext';
import { haptics } from '../../lib/haptics';
import {
  colors as lightColors,
  fontWeight,
  spacing,
  typography,
} from '../../constants/tokens';
import {
  formatVehicleNumber,
  sanitizeVehicleInput,
} from '../../lib/vehicleNumber';

const PLATE_FONT = 'BarlowCondensed-SemiBold';

// A real plate is the same in light and dark mode: white with black text.
const PLATE = {
  surface: '#FFFFFF',
  edge: '#BDBDBD',
  border: '#151515',
  text: '#111111',
  placeholder: '#8A8A8A',
  ind: '#1F4FA0',
  hologram: '#D3DEEE',
  hologramRing: '#4C70AD',
  hologramCore: '#9DB3D8',
};

// White margin between the plate edge and the raised black border, and the
// border's width (a real plate's border sits a few mm inside its edge).
const PLATE_EDGE = 3;
const PLATE_BORDER = 2;

// A typical number, used as the placeholder and to size the characters.
const PLATE_SAMPLE = 'KA 01 AB 1234';

type Props = {
  // Raw value: uppercase letters and digits only, no spaces.
  value: string;
  onChangeText?: (raw: string) => void;
  // Read-only plates are used for previews.
  editable?: boolean;
  accessibilityLabel: string;
  error?: string | null;
  valid?: boolean;
  onFocus?: (event: NativeSyntheticEvent<TargetedEvent>) => void;
  onBlur?: () => void;
  onSubmitEditing?: () => void;
  returnKeyType?: 'next' | 'done';
  autoFocus?: boolean;
  // 'compact' is used for lists such as the Profile vehicles section.
  size?: 'regular' | 'compact';
};

const NumberPlateInput = forwardRef<TextInput, Props>(function NumberPlateInput(
  {
    value,
    onChangeText,
    editable = true,
    accessibilityLabel,
    error,
    valid,
    onFocus,
    onBlur,
    onSubmitEditing,
    returnKeyType = 'done',
    autoFocus,
    size = 'regular',
  },
  ref
) {
  const compact = size === 'compact';
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [focused, setFocused] = useState(false);

  // A light tap the moment a typed plate becomes valid ("Looks good").
  const wasValid = useRef(!!valid);
  useEffect(() => {
    const isValid = editable && !error && !!valid;
    if (isValid && !wasValid.current) haptics.light();
    wasValid.current = isValid;
  }, [editable, error, valid]);

  const [fontLoaded] = useFonts({
    [PLATE_FONT]: require('../../assets/fonts/BarlowCondensed-SemiBold.ttf'),
  });

  const plateFont = fontLoaded
    ? { fontFamily: PLATE_FONT }
    : { fontWeight: fontWeight.bold };

  const formatted = formatVehicleNumber(value);

  // Everything on the plate scales with its measured size, so it keeps the
  // proportions of a real plate at any width.
  const [plateSize, setPlateSize] = useState({
    width: compact ? 324 : 336,
    height: compact ? 72 : 80,
  });
  const metrics = useMemo(() => {
    const { width, height: h } = plateSize;
    const stripWidth = Math.round(h * 0.38);

    // Room for the characters: plate width minus the white edge, both
    // borders, the IND strip and the right padding.
    const textWidth =
      width - 2 * (PLATE_EDGE + 1 + PLATE_BORDER) - stripWidth - spacing.sm;

    // Size for at least a typical number, so short and long plates look
    // alike and only unusually long ones shrink. Advance widths are
    // approximate for Barlow Condensed SemiBold (in em).
    const sample =
      formatted.length > PLATE_SAMPLE.length ? formatted : PLATE_SAMPLE;
    const spaces = (sample.match(/ /g) ?? []).length;
    const glyphs = sample.length - spaces;
    const LETTER_SPACING_EM = 0.08;
    const widthInEm =
      glyphs * 0.52 + spaces * 0.24 + sample.length * LETTER_SPACING_EM;

    const fontSize = Math.max(
      12,
      Math.floor(Math.min(h * 0.56, textWidth / widthInEm))
    );

    return {
      text: {
        fontSize,
        letterSpacing: Math.round(fontSize * LETTER_SPACING_EM * 10) / 10,
      },
      strip: {
        width: stripWidth,
        paddingVertical: Math.round(h * 0.09),
      },
      hologram: {
        width: Math.round(h * 0.22),
        height: Math.round(h * 0.22),
        borderRadius: Math.round(h * 0.11),
      },
      hologramCore: {
        width: Math.round(h * 0.1),
        height: Math.round(h * 0.1),
        borderRadius: Math.round(h * 0.05),
      },
      ind: {
        fontSize: Math.max(9, Math.round(h * 0.15)),
        lineHeight: Math.max(11, Math.round(h * 0.18)),
      },
    };
  }, [plateSize, formatted]);

  return (
    <View>
      <View
        style={[
          styles.ring,
          focused && editable && styles.ringFocused,
          !!error && styles.ringError,
        ]}
      >
        {/* White edge, then the raised black border inset from it. */}
        <View
          style={[styles.plate, { aspectRatio: compact ? 4.5 : 4.2 }]}
          onLayout={(event) => {
            const width = Math.round(event.nativeEvent.layout.width);
            const height = Math.round(event.nativeEvent.layout.height);
            if (
              width > 0 &&
              height > 0 &&
              (width !== plateSize.width || height !== plateSize.height)
            ) {
              setPlateSize({ width, height });
            }
          }}
        >
          <View style={styles.plateInner}>
          <View style={[styles.strip, metrics.strip]} accessible={false}>
            <View style={[styles.hologram, metrics.hologram]}>
              <View style={[styles.hologramCore, metrics.hologramCore]} />
            </View>
            <Text style={[styles.ind, metrics.ind]}>IND</Text>
          </View>

          {editable ? (
            <TextInput
              ref={ref}
              value={formatted}
              onChangeText={(text) => onChangeText?.(sanitizeVehicleInput(text))}
              placeholder={PLATE_SAMPLE}
              placeholderTextColor={PLATE.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              // Android: a keyboard without word suggestions.
              keyboardType={
                Platform.OS === 'android' ? 'visible-password' : 'default'
              }
              returnKeyType={returnKeyType}
              onSubmitEditing={onSubmitEditing}
              autoFocus={autoFocus}
              onFocus={(event) => {
                setFocused(true);
                onFocus?.(event);
              }}
              onBlur={() => {
                setFocused(false);
                onBlur?.();
              }}
              selectionColor={colors.primary}
              accessibilityLabel={accessibilityLabel}
              accessibilityHint="Letters and numbers only"
              style={[styles.plateText, metrics.text, plateFont]}
            />
          ) : (
            // Centred by the wrapper; the size is already fitted above, so
            // no automatic shrinking (which collapses text on Android).
            <View style={styles.plateTextWrap}>
              <Text
                style={[styles.plateTextStatic, metrics.text, plateFont]}
                numberOfLines={1}
                accessibilityLabel={`${accessibilityLabel}: ${formatted}`}
              >
                {formatted}
              </Text>
            </View>
          )}
          </View>
        </View>
      </View>

      {editable && !!error && (
        <Text
          style={styles.errorText}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
        >
          {error}
        </Text>
      )}

      {editable && !error && valid && (
        <View style={styles.validRow}>
          <Ionicons name="checkmark-circle" size={14} color={colors.primary} />
          <Text style={styles.validText}>Looks good</Text>
        </View>
      )}
    </View>
  );
});

export default NumberPlateInput;

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    ring: {
      padding: 3,
      // Follows the plate's corner (7) plus the ring's padding and width.
      borderRadius: 12,
      borderWidth: 2,
      borderColor: 'transparent',
    },
    ringFocused: {
      borderColor: colors.primary,
    },
    ringError: {
      borderColor: colors.errorText,
    },
    // Sizes below that depend on the plate's height are set from `metrics`.
    plate: {
      width: '100%',
      padding: PLATE_EDGE,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: PLATE.edge,
      backgroundColor: PLATE.surface,
    },
    plateInner: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'stretch',
      borderRadius: 5,
      borderWidth: PLATE_BORDER,
      borderColor: PLATE.border,
      overflow: 'hidden',
    },
    strip: {
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    hologram: {
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: PLATE.hologramRing,
      backgroundColor: PLATE.hologram,
    },
    hologramCore: {
      backgroundColor: PLATE.hologramCore,
    },
    ind: {
      color: PLATE.ind,
      fontWeight: fontWeight.bold,
      letterSpacing: 0.8,
      includeFontPadding: false,
    },
    plateText: {
      flex: 1,
      paddingLeft: 0,
      paddingRight: spacing.sm,
      paddingVertical: 0,
      color: PLATE.text,
      textAlign: 'center',
      textAlignVertical: 'center',
      includeFontPadding: false,
      // Characters on a real plate are pressed into the metal.
      textShadowColor: 'rgba(0,0,0,0.22)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 0.5,
    },
    plateTextWrap: {
      flex: 1,
      justifyContent: 'center',
      paddingRight: spacing.sm,
    },
    plateTextStatic: {
      color: PLATE.text,
      textAlign: 'center',
      includeFontPadding: false,
      textShadowColor: 'rgba(0,0,0,0.22)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 0.5,
    },
    errorText: {
      marginTop: 6,
      marginLeft: 4,
      color: colors.errorText,
      fontSize: typography.caption + 1,
      lineHeight: 17,
      fontWeight: fontWeight.medium,
    },
    validRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 6,
      marginLeft: 4,
    },
    validText: {
      color: colors.primaryDeep,
      fontSize: typography.caption + 1,
      lineHeight: 17,
      fontWeight: fontWeight.medium,
    },
  });
