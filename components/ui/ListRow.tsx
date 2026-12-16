
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { fontWeight, spacing, typography } from '../../constants/tokens';

type IoniconName = keyof typeof Ionicons.glyphMap;

type Props = {
  icon: IoniconName;
  label: string;
  subtitle?: string;
  onPress: () => void;
  destructive?: boolean;
  // 'neutral' (default): a plain outlined icon in one tone, for ordinary
  // navigation rows. 'accent': the green icon chip, reserved for the one row
  // on a screen that needs attention.
  tone?: 'neutral' | 'accent';
  // Hide the chevron for rows that act in place (e.g. sign out).
  showChevron?: boolean;
  showDivider?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
};

const ICON_BOX = 36;
const ICON_GAP = 14;

export default function ListRow({
  icon,
  label,
  subtitle,
  onPress,
  destructive = false,
  tone = 'neutral',
  showChevron = true,
  showDivider = false,
  disabled = false,
  accessibilityLabel,
}: Props) {
  const { colors } = useTheme();

  const isAccent = tone === 'accent' && !destructive;

  const iconColor = destructive
    ? colors.errorText
    : isAccent
      ? colors.primaryDeep
      : colors.text;
  const labelColor = destructive ? colors.errorText : colors.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      // Rows press with a soft highlight (buttons and tiles press in).
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.surfaceMuted },
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.iconBox,
          isAccent && [styles.iconChip, { backgroundColor: colors.primarySoft }],
        ]}
      >
        <Ionicons
          name={icon}
          size={isAccent ? 18 : 21}
          color={iconColor}
        />
      </View>

      <View style={styles.text}>
        <Text style={[styles.label, { color: labelColor }]}>{label}</Text>

        {subtitle ? (
          <Text
            style={[styles.subtitle, { color: colors.textSecondary }]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {showChevron && (
        <Ionicons
          name="chevron-forward"
          size={18}
          color={colors.textSecondary}
        />
      )}

      {showDivider && (
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: ICON_GAP,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  disabled: {
    opacity: 0.5,
  },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconChip: {
    borderRadius: ICON_BOX / 2,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  label: {
    fontSize: typography.body,
    lineHeight: typography.bodyLineHeight,
    fontWeight: fontWeight.medium,
  },
  subtitle: {
    fontSize: typography.caption,
    lineHeight: typography.captionLineHeight,
  },
  // Starts under the label, like native grouped lists.
  divider: {
    position: 'absolute',
    left: spacing.md + ICON_BOX + ICON_GAP,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
});
