import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { fontWeight, spacing, typography } from '../../constants/tokens';

// A compact empty state for a section inside a screen: a small icon, one
// line of copy and one clear action, centred. (EmptyState is the full-screen
// version.)

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  message: string;
  actionLabel: string;
  onAction: () => void;
  disabled?: boolean;
};

export default function InlineEmptyState({
  icon,
  message,
  actionLabel,
  onAction,
  disabled = false,
}: Props) {
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      <View style={[styles.iconCircle, { backgroundColor: colors.surfaceMuted }]}>
        <Ionicons name={icon} size={20} color={colors.textSecondary} />
      </View>

      <Text style={[styles.message, { color: colors.textSecondary }]}>
        {message}
      </Text>

      <Pressable
        onPress={onAction}
        disabled={disabled}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        accessibilityState={{ disabled }}
        // Buttons press in.
        style={({ pressed }) => [
          styles.action,
          { borderColor: colors.primary },
          pressed && styles.pressedIn,
          disabled && styles.disabled,
        ]}
      >
        <Ionicons name="add" size={18} color={colors.primaryDeep} />
        <Text style={[styles.actionText, { color: colors.primaryDeep }]}>
          {actionLabel}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    marginTop: spacing.sm + 2,
    fontSize: typography.small,
    lineHeight: typography.smallLineHeight,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: 20,
    borderWidth: 1.5,
  },
  actionText: {
    fontSize: typography.small,
    lineHeight: typography.smallLineHeight,
    fontWeight: fontWeight.semibold,
  },
  pressedIn: {
    transform: [{ scale: 0.96 }],
  },
  disabled: {
    opacity: 0.5,
  },
});
