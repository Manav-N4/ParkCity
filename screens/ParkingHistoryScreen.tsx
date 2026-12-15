
import { haptics } from '../lib/haptics';
import { getErrorMessage } from '../lib/errorMessage';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  type DimensionValue,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { MainTabParamList } from '../navigation/MainTabNavigator';
import type { RootStackParamList } from '../App';

import {
  getParkingHistory,
  getSpendSummary,
  type ParkingHistoryItem,
  type SpendSummary,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { useTheme } from '../contexts/ThemeContext';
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
import PrimaryButton from '../components/ui/PrimaryButton';

type Props = BottomTabNavigationProp<MainTabParamList>;

type HistoryStyles = ReturnType<typeof createStyles>;

// Width of the date block at the start of each session row; the row
// dividers are inset by it so they start under the text.
const DATE_BLOCK = 44;
const ROW_PAD = spacing.md;

// Loading placeholder shaped like the real screen (hero card, then a
// grouped session list) so nothing jumps when the history arrives.
function HistorySkeleton({
  styles,
  skeletonColor,
}: {
  styles: HistoryStyles;
  skeletonColor: string;
}) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;
    let cancelled = false;

    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduceMotion) => {
        if (cancelled || reduceMotion) return;

        animation = Animated.loop(
          Animated.sequence([
            Animated.timing(pulse, {
              toValue: 1,
              duration: 850,
              useNativeDriver: true,
            }),
            Animated.timing(pulse, {
              toValue: 0,
              duration: 850,
              useNativeDriver: true,
            }),
          ])
        );
        animation.start();
      });

    return () => {
      cancelled = true;
      animation?.stop();
    };
  }, [pulse]);

  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.5, 1],
  });

  const bone = (
    width: DimensionValue,
    height: number,
    extra?: object
  ) => (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: Math.min(height / 2, 6),
          backgroundColor: skeletonColor,
          opacity,
        },
        extra,
      ]}
    />
  );

  return (
    <View
      style={styles.list}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading parking history"
    >
      {/* Hero */}
      <View style={styles.hero}>
        <View style={[styles.heroTop, { gap: 10 }]}>
          {bone(84, 10)}
          {bone(160, 34, { borderRadius: 8 })}
          {bone(140, 12)}
        </View>
        <View style={styles.statRow}>
          {[0, 1].map((stat) => (
            <View key={stat} style={[styles.stat, { gap: 8 }]}>
              {bone('55%', 10)}
              {bone('40%', 18)}
            </View>
          ))}
        </View>
      </View>

      {/* Recent activity */}
      {bone(130, 18, { marginTop: spacing.lg })}
      {bone(90, 10, { marginTop: spacing.md, marginBottom: spacing.sm + 2 })}

      <View style={styles.group}>
        {[0.72, 0.58, 0.66, 0.5].map((nameWidth, index) => (
          <View key={index}>
            {index > 0 && <View style={styles.rowDivider} />}
            <View style={styles.row}>
              {bone(DATE_BLOCK, 44, { borderRadius: 12 })}
              <View style={[styles.rowInfo, { gap: 8, paddingTop: 2 }]}>
                {bone(`${Math.round(nameWidth * 100)}%`, 14)}
                {bone('70%', 11)}
              </View>
              {bone(52, 15, { marginTop: 2 })}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function formatTime(dateString: string) {
  return new Date(dateString).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDuration(minutes: number | null, checkedInAt: string) {
  const duration =
    minutes ??
    Math.max(
      0,
      Math.floor((Date.now() - new Date(checkedInAt).getTime()) / 60000),
    );

  const hours = Math.floor(duration / 60);
  const remainingMinutes = duration % 60;

  if (hours === 0) return `${remainingMinutes} min`;

  return `${hours}h ${remainingMinutes}m`;
}

// Display-only month heading, e.g. "NOVEMBER 2026".
function formatMonthHeading(dateString: string) {
  return new Date(dateString)
    .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    .toUpperCase();
}

// Date block: day of month and short weekday, e.g. "15" / "TUE".
function dayOfMonth(dateString: string) {
  return String(new Date(dateString).getDate());
}

function weekdayShort(dateString: string) {
  return new Date(dateString)
    .toLocaleDateString('en-IN', { weekday: 'short' })
    .toUpperCase();
}

function formatFullDate(dateString: string) {
  return new Date(dateString).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function ParkingHistoryScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();

  const navigation = useNavigation<Props>();
  const [history, setHistory] = useState<ParkingHistoryItem[]>([]);
  const [spendSummary, setSpendSummary] = useState<SpendSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError(null);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!session?.access_token) {
        setIsSignedIn(false);
        setHistory([]);
        setSpendSummary(null);
        return;
      }

      setIsSignedIn(true);

      const result = await getParkingHistory(session.access_token);
      setHistory(result);

      try {
        const spendResult = await getSpendSummary(session.access_token);
        setSpendSummary(spendResult);
      } catch (spendError) {
        console.warn('Unable to load spend summary:', spendError);
        setSpendSummary(null);
      }
    } catch (err) {
      setError(
        getErrorMessage(err, 'Unable to load your parking history.'),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  const totalSpent = history.reduce(
    (total, item) => total + (item.estimated_cost ?? 0),
    0,
  );

  const activeSessions = history.filter(
    (item) => item.checked_out_at === null,
  ).length;

  // Sessions grouped by month, keeping the API's order.
  const monthGroups = useMemo(() => {
    const groups: { heading: string; items: ParkingHistoryItem[] }[] = [];

    for (const item of history) {
      const heading = formatMonthHeading(item.checked_in_at);
      const last = groups[groups.length - 1];

      if (last && last.heading === heading) {
        last.items.push(item);
      } else {
        groups.push({ heading, items: [item] });
      }
    }

    return groups;
  }, [history]);

  const openSignIn = () => {
    navigation
      .getParent<NativeStackNavigationProp<RootStackParamList>>()
      ?.navigate('EmailLogin', {});
  };

  const renderSession = (item: ParkingHistoryItem) => {
    const isActive = item.checked_out_at === null;

    const timeRange = item.checked_out_at
      ? `${formatTime(item.checked_in_at)} – ${formatTime(item.checked_out_at)}`
      : `Checked in ${formatTime(item.checked_in_at)}`;

    const costText =
      item.estimated_cost == null
        ? isActive
          ? 'Ongoing'
          : 'Unavailable'
        : `₹${item.estimated_cost.toFixed(2)}`;

    const name = item.parking_spots?.name ?? 'Parking location';
    const address = item.parking_spots?.address;
    const duration = formatDuration(item.duration_minutes, item.checked_in_at);

    return (
      <View
        style={styles.row}
        accessible
        accessibilityLabel={`${name}. ${formatFullDate(item.checked_in_at)}, ${timeRange}, ${duration}. ${costText}.${isActive ? ' Active.' : ''}`}
      >
        <View
          style={[styles.dateBlock, isActive && styles.dateBlockActive]}
        >
          <Text
            style={[styles.dateDay, isActive && styles.dateTextActive]}
          >
            {dayOfMonth(item.checked_in_at)}
          </Text>
          <Text
            style={[styles.dateWeekday, isActive && styles.dateTextActive]}
          >
            {weekdayShort(item.checked_in_at)}
          </Text>
        </View>

        <View style={styles.rowInfo}>
          <Text style={styles.spotName} numberOfLines={2}>
            {name}
          </Text>

          <Text style={styles.rowMeta} numberOfLines={1}>
            {timeRange} · {duration}
          </Text>

          {address ? (
            <Text style={styles.rowAddress} numberOfLines={1}>
              {address}
            </Text>
          ) : null}
        </View>

        <View style={styles.rowRight}>
          <Text
            style={
              item.estimated_cost == null
                ? styles.costMuted
                : styles.cost
            }
            numberOfLines={1}
          >
            {costText}
          </Text>

          {isActive && (
            <View style={styles.activeChip}>
              <View style={styles.activeChipDot} />
              <Text style={styles.activeChipText}>Active</Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  const renderHero = () => {
    const difference = spendSummary?.month_over_month_diff ?? 0;
    const trendIcon =
      difference > 0
        ? 'trending-up'
        : difference < 0
          ? 'trending-down'
          : 'remove';

    return (
      <View style={styles.hero}>
        {spendSummary && (
          <View style={styles.heroTop}>
            <View style={styles.heroHeadRow}>
              <Text style={styles.overline}>THIS MONTH</Text>

              <View style={styles.heroIcon}>
                <Ionicons
                  name="wallet-outline"
                  size={17}
                  color={colors.goldDeep}
                />
              </View>
            </View>

            <Text style={styles.heroTotal}>
              ₹{spendSummary.total_this_month.toFixed(2)}
            </Text>

            <View style={styles.heroSubRow}>
              <Text style={styles.heroSessions}>
                {spendSummary.sessions_this_month} sessions this month
              </Text>

              {spendSummary.total_last_month !== 0 && (
                <View style={styles.trendChip}>
                  <Ionicons
                    name={trendIcon}
                    size={13}
                    color={colors.textSecondary}
                  />
                  <Text style={styles.trendText}>
                    {difference > 0
                      ? `Up ₹${difference.toFixed(2)} from last month`
                      : difference < 0
                        ? `Down ₹${Math.abs(difference).toFixed(2)} from last month`
                        : 'No change from last month'}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* All-time stats */}
        <View style={[styles.statRow, !spendSummary && styles.statRowAlone]}>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Total sessions</Text>
            <Text style={styles.statValue}>{history.length}</Text>
          </View>

          <View style={styles.statDivider} />

          <View style={[styles.stat, styles.statRight]}>
            <Text style={styles.statLabel}>Total spent</Text>
            <Text style={styles.statValue}>₹{totalSpent.toFixed(2)}</Text>
          </View>
        </View>
      </View>
    );
  };

  const renderAreas = () => {
    if (!spendSummary || spendSummary.area_breakdown.length === 0) {
      return null;
    }

    const maxTotal = Math.max(
      ...spendSummary.area_breakdown.map((item) => item.total),
      0,
    );

    return (
      <View style={styles.areaCard}>
        <Text style={styles.areaTitle}>Spending by area</Text>

        {spendSummary.area_breakdown.map((item, index) => {
          const share = maxTotal > 0 ? item.total / maxTotal : 0;

          return (
            <View key={`${item.area}-${index}`} style={styles.areaItem}>
              <View style={styles.areaRow}>
                <Text style={styles.areaName} numberOfLines={1}>
                  {item.area}
                </Text>

                <Text style={styles.areaSessions}>
                  {item.sessions} sessions
                </Text>

                <Text style={styles.areaTotal}>
                  ₹{item.total.toFixed(2)}
                </Text>
              </View>

              <View style={styles.areaTrack}>
                <View
                  style={[
                    styles.areaBar,
                    { width: `${Math.max(share * 100, 3)}%` },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + spacing.md },
        ]}
      >
        <Text style={styles.title}>Parking History</Text>

        <Text style={styles.subtitle}>
          Your parking activity, all in one place.
        </Text>
      </View>

      {loading ? (
        <HistorySkeleton styles={styles} skeletonColor={colors.skeleton} />
      ) : !isSignedIn ? (
        <View style={styles.centerState}>
          <EmptyState
            icon="person-outline"
            heading="Sign in to view your history"
            subtext="Your parking sessions will appear here once you sign in."
          />

          <PrimaryButton
            title="Sign in"
            onPress={openSignIn}
            style={styles.stateButton}
          />
        </View>
      ) : error ? (
        <View style={styles.centerState}>
          <EmptyState
            icon="alert-circle-outline"
            heading="Couldn't load history"
            subtext={error}
          />

          <PrimaryButton
            title="Try again"
            onPress={() => void loadHistory()}
            style={styles.stateButton}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.list,
            { paddingBottom: spacing.xl + tabBarHeight },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                haptics.light();
                void loadHistory(true);
              }}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {renderHero()}

          {renderAreas()}

          {activeSessions > 0 && (
            <View style={styles.activeBanner}>
              <View style={styles.activeDot} />
              <Text style={styles.activeBannerText}>
                You have {activeSessions} active parking session
                {activeSessions > 1 ? 's' : ''}.
              </Text>
            </View>
          )}

          <Text style={styles.sectionTitle}>Recent activity</Text>

          {history.length === 0 ? (
            <EmptyState
              icon="car-outline"
              heading="No parking history yet"
              subtext="Your completed and active parking sessions will appear here."
            />
          ) : (
            monthGroups.map((group) => (
              <View key={group.heading}>
                <Text style={styles.monthHeading}>{group.heading}</Text>

                <View style={styles.group}>
                  {group.items.map((item, index) => (
                    <Fragment key={item.id}>
                      {index > 0 && <View style={styles.rowDivider} />}
                      {renderSession(item)}
                    </Fragment>
                  ))}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
    },
    title: {
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },
    subtitle: {
      marginTop: spacing.xs,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    list: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xl,
    },
    centerState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },
    stateButton: {
      alignSelf: 'center',
      minWidth: 180,
      paddingHorizontal: spacing.xl,
    },
    overline: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
    },

    // Hero: this month + all-time stats
    hero: {
      borderRadius: radius.xxl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      ...shadow.md,
    },
    heroTop: {
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: spacing.md,
    },
    heroHeadRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    heroIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.champagneSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTotal: {
      color: colors.text,
      fontSize: typography.display + 4,
      lineHeight: typography.displayLineHeight + 4,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    heroSubRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 6,
    },
    heroSessions: {
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    trendChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
    },
    trendText: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
      fontWeight: fontWeight.medium,
    },
    statRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingVertical: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    statRowAlone: {
      borderTopWidth: 0,
    },
    stat: {
      flex: 1,
      gap: 2,
    },
    statRight: {
      alignItems: 'flex-end',
    },
    statDivider: {
      width: StyleSheet.hairlineWidth,
      alignSelf: 'stretch',
      backgroundColor: colors.border,
      marginHorizontal: spacing.md,
    },
    statLabel: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
    },
    statValue: {
      color: colors.text,
      fontSize: typography.headline,
      lineHeight: typography.headlineLineHeight,
      fontWeight: fontWeight.bold,
      fontVariant: ['tabular-nums'],
    },

    // Spending by area
    areaCard: {
      marginTop: 12,
      paddingHorizontal: 20,
      paddingVertical: spacing.md,
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    areaTitle: {
      color: colors.text,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
      marginBottom: 4,
    },
    areaItem: {
      paddingVertical: 7,
      gap: 7,
    },
    areaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    areaName: {
      flex: 1,
      color: colors.text,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    areaSessions: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
    },
    areaTotal: {
      minWidth: 64,
      textAlign: 'right',
      color: colors.text,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
      fontVariant: ['tabular-nums'],
    },
    areaTrack: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
    },
    areaBar: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.gold,
    },

    // Active banner
    activeBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 12,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    activeDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    activeBannerText: {
      flex: 1,
      color: colors.primaryDeep,
      fontSize: typography.small - 1,
      fontWeight: fontWeight.semibold,
    },

    // Activity list
    sectionTitle: {
      color: colors.text,
      fontSize: typography.headline,
      lineHeight: typography.headlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.snug,
      marginTop: spacing.lg,
    },
    monthHeading: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    group: {
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 14,
      paddingHorizontal: ROW_PAD,
      paddingVertical: 14,
    },
    rowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: ROW_PAD + DATE_BLOCK + 14,
    },
    dateBlock: {
      width: DATE_BLOCK,
      paddingVertical: 6,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
    },
    dateBlockActive: {
      backgroundColor: colors.primarySoft,
    },
    dateDay: {
      color: colors.text,
      fontSize: typography.headline,
      lineHeight: 22,
      fontWeight: fontWeight.bold,
      fontVariant: ['tabular-nums'],
    },
    dateWeekday: {
      color: colors.textSecondary,
      fontSize: 10,
      lineHeight: 13,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
    },
    dateTextActive: {
      color: colors.primaryDeep,
    },
    rowInfo: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    spotName: {
      color: colors.text,
      fontSize: typography.body - 0.5,
      lineHeight: 21,
      fontWeight: fontWeight.semibold,
      letterSpacing: letterSpacing.snug,
    },
    rowMeta: {
      color: colors.textSecondary,
      fontSize: typography.caption + 0.5,
      lineHeight: 17,
      fontVariant: ['tabular-nums'],
    },
    rowAddress: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
      opacity: 0.85,
    },
    rowRight: {
      alignItems: 'flex-end',
      gap: 6,
      maxWidth: 110,
      paddingTop: 1,
    },
    cost: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: 20,
      fontWeight: fontWeight.bold,
      fontVariant: ['tabular-nums'],
    },
    costMuted: {
      color: colors.textSecondary,
      fontSize: typography.small - 1,
      lineHeight: 20,
      fontWeight: fontWeight.medium,
    },
    activeChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    activeChipDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.primary,
    },
    activeChipText: {
      color: colors.primaryDeep,
      fontSize: 11,
      fontWeight: fontWeight.semibold,
    },
  });
