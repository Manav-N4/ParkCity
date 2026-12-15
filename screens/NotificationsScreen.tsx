import { useCallback, useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../App';
import { haptics } from '../lib/haptics';
import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import {
  useNotifications,
  markAllRead,
  clearNotifications,
  removeNotification,
  type AppNotification,
} from '../lib/notificationsStore';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';

import EmptyState from '../components/ui/EmptyState';

type Props = NativeStackScreenProps<RootStackParamList, 'Notifications'>;

function timeAgo(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';

  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;

  return new Date(then).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

export default function NotificationsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { showDialog } = useDialog();

  const { items } = useNotifications();

  // Opening the inbox marks everything read (clears the header badge).
  useFocusEffect(
    useCallback(() => {
      void markAllRead();
    }, []),
  );

  const handleClear = () => {
    if (items.length === 0) return;

    showDialog({
      type: 'confirmation',
      title: 'Clear notifications?',
      message: 'This removes all notifications from this list.',
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        {
          label: 'Clear all',
          variant: 'destructive',
          onPress: () => {
            haptics.light();
            void clearNotifications();
          },
        },
      ],
    });
  };

  const handleRemove = (id: string) => {
    haptics.light();
    void removeNotification(id);
  };

  const renderRightActions = (id: string) => (
    <View style={styles.removeSlot}>
      <Pressable
        onPress={() => handleRemove(id)}
        accessibilityRole="button"
        accessibilityLabel="Delete notification"
        style={({ pressed }) => [
          styles.removeAction,
          pressed && styles.removeActionPressed,
        ]}
      >
        <Ionicons name="trash-outline" size={20} color={colors.white} />
        <Text style={styles.removeActionText}>Delete</Text>
      </Pressable>
    </View>
  );

  const renderRow = (item: AppNotification) => (
    <Swipeable
      key={item.id}
      renderRightActions={() => renderRightActions(item.id)}
      overshootRight={false}
      rightThreshold={40}
    >
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Ionicons
            name="notifications"
            size={18}
            color={colors.primaryDeep}
          />
        </View>

        <View style={styles.rowBody}>
          <Text style={styles.rowTitle} numberOfLines={2}>
            {item.title}
          </Text>

          {!!item.body && (
            <Text style={styles.rowText} numberOfLines={4}>
              {item.body}
            </Text>
          )}

          <Text style={styles.rowTime}>{timeAgo(item.receivedAt)}</Text>
        </View>
      </View>
    </Swipeable>
  );

  return (
    <View style={styles.screen}>
      <View
        style={[styles.header, { paddingTop: insets.top + spacing.sm }]}
      >
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </Pressable>

        <Text style={styles.title}>Notifications</Text>

        {items.length > 0 ? (
          <Pressable
            onPress={handleClear}
            style={({ pressed }) => [
              styles.clearButton,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Clear all notifications"
            hitSlop={6}
          >
            <Ionicons
              name="trash-outline"
              size={18}
              color={colors.textSecondary}
            />
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {items.length === 0 ? (
        <View style={styles.empty}>
          <EmptyState
            icon="notifications-outline"
            heading="No notifications yet"
            subtext="Parking reminders and updates will show up here."
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        >
          {items.map(renderRow)}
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
      paddingBottom: spacing.md,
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

    clearButton: {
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

    // Invisible spacer to balance the back button and keep the title centered.
    headerSpacer: {
      width: 40,
      height: 40,
    },

    title: {
      flex: 1,
      textAlign: 'center',
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },

    empty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },

    list: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
    },

    row: {
      flexDirection: 'row',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },

    rowIcon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },

    rowBody: {
      flex: 1,
      minWidth: 0,
    },

    rowTitle: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      fontWeight: fontWeight.semibold,
    },

    rowText: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },

    rowTime: {
      marginTop: 6,
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
    },

    // Swipe-to-delete action (matches Saved Spots).
    removeSlot: {
      width: 92,
      paddingLeft: 10,
    },
    removeAction: {
      flex: 1,
      borderRadius: radius.lg,
      backgroundColor: colors.errorStrong,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    removeActionPressed: {
      opacity: 0.85,
    },
    removeActionText: {
      color: colors.white,
      fontSize: 13,
      fontWeight: fontWeight.semibold,
    },
  });
