
import { createContext, useContext, useEffect, useRef } from 'react';
import {
  BottomTabBar,
  createBottomTabNavigator,
  type BottomTabBarButtonProps,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type PressableProps,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import HomeScreen from '../screens/HomeScreen';
import SavedScreen from '../screens/SavedScreen';
import ParkingHistoryScreen from '../screens/ParkingHistoryScreen';
import ProfileScreen from '../screens/ProfileScreen';

import { haptics } from '../lib/haptics';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  size,
  spacing,
} from '../constants/tokens';

export type MainTabParamList = {
  Home: undefined;
  Saved: undefined;
  History: undefined;
  Profile: undefined;
};

type IoniconName = keyof typeof Ionicons.glyphMap;

// [focused, unfocused] icon for each tab.
const TAB_ICONS: Record<
  keyof MainTabParamList,
  [IoniconName, IoniconName]
> = {
  Home: ['home', 'home-outline'],
  Saved: ['heart', 'heart-outline'],
  History: ['time', 'time-outline'],
  Profile: ['person', 'person-outline'],
};

const Tab = createBottomTabNavigator<MainTabParamList>();

// Widest the floating tab pill gets; fits four labelled tabs comfortably.
const PILL_MAX_WIDTH = size.tabPillMaxWidth;

// Fixed for the life of the app process; used to refresh the profile photo
// once per launch.
const APP_LAUNCH = Date.now();

// Pill geometry. The tab items sit inside the pill's horizontal padding,
// each an equal share of the remaining width.
const BAR_HEIGHT = size.tabBarHeight + 10;
const BAR_PADDING_X = spacing.md;
const HIGHLIGHT_INSET_X = 3;
const HIGHLIGHT_INSET_Y = 6;

// Press-in / press-out from any tab button, so the highlight can squish
// under the finger like a soft drop instead of a ripple.
const TabPressContext = createContext<{
  pressIn: () => void;
  pressOut: () => void;
} | null>(null);

/**
 * Tab button without the default Android ripple (it fought the sliding
 * highlight). Press feedback comes from the highlight instead.
 */
function TabButton({
  children,
  style,
  onPressIn,
  onPressOut,
  // Not used by a plain Pressable.
  href: _href,
  hoverEffect: _hoverEffect,
  pressColor: _pressColor,
  pressOpacity: _pressOpacity,
  android_ripple: _androidRipple,
  ...rest
}: BottomTabBarButtonProps) {
  const press = useContext(TabPressContext);

  return (
    <Pressable
      {...(rest as PressableProps)}
      style={style}
      onPressIn={(event) => {
        press?.pressIn();
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        press?.pressOut();
        onPressOut?.(event);
      }}
    >
      {children}
    </Pressable>
  );
}

/**
 * The floating pill: draws the pill itself, a soft highlight that glides to
 * the active tab, and the standard tab bar (transparent) on top.
 *
 * Motion, loosely like iOS's fluid tab bars: the highlight stretches along
 * its path while it travels, settles with a gentle overshoot, and squishes
 * a little under the finger. A faint top sheen gives it a glassy edge.
 */
function FloatingTabBar({
  pillWidth,
  ...props
}: BottomTabBarProps & { pillWidth: number }) {
  const { colors, isDark } = useTheme();
  const index = props.state.index;
  const tabCount = props.state.routes.length;
  const itemWidth = (pillWidth - BAR_PADDING_X * 2) / tabCount;
  const lastIndex = Math.max(tabCount - 1, 1);

  const position = useRef(new Animated.Value(index)).current;
  const stretch = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const previousIndex = useRef(index);

  useEffect(() => {
    const distance = Math.abs(index - previousIndex.current);
    previousIndex.current = index;
    if (distance === 0) return;

    // Longer jumps stretch a little more, capped so it stays subtle.
    const amount = Math.min(0.18 + distance * 0.1, 0.42);

    Animated.parallel([
      Animated.spring(position, {
        toValue: index,
        stiffness: 170,
        damping: 17,
        mass: 0.9,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(stretch, {
          toValue: amount,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(stretch, {
          toValue: 0,
          stiffness: 220,
          damping: 12,
          mass: 0.8,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [index, position, stretch]);

  const pressHandlers = useRef({
    pressIn: () => {
      Animated.spring(press, {
        toValue: 0.92,
        stiffness: 400,
        damping: 22,
        useNativeDriver: true,
      }).start();
    },
    pressOut: () => {
      Animated.spring(press, {
        toValue: 1,
        stiffness: 260,
        damping: 11,
        useNativeDriver: true,
      }).start();
    },
  }).current;

  const translateX = position.interpolate({
    inputRange: [0, lastIndex],
    outputRange: [0, lastIndex * itemWidth],
  });

  // Stretch wide and a touch flatter while moving, then press on top.
  const scaleX = Animated.multiply(
    stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }),
    press,
  );
  const scaleY = Animated.multiply(
    stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 0.8] }),
    press,
  );

  return (
    <TabPressContext.Provider value={pressHandlers}>
      <View
        style={[
          styles.pill,
          {
            width: pillWidth,
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.highlight,
            {
              left: BAR_PADDING_X + HIGHLIGHT_INSET_X,
              width: itemWidth - HIGHLIGHT_INSET_X * 2,
              backgroundColor: colors.primarySoft,
              borderColor: isDark
                ? 'rgba(255,255,255,0.08)'
                : 'rgba(22,134,83,0.14)',
              transform: [{ translateX }, { scaleX }, { scaleY }],
            },
          ]}
        >
          {/* Glassy sheen along the top edge */}
          <LinearGradient
            colors={
              isDark
                ? ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']
                : ['rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']
            }
            locations={[0, 0.55]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <BottomTabBar {...props} />
      </View>
    </TabPressContext.Provider>
  );
}

export default function MainTabNavigator() {
  const { colors } = useTheme();
  const { profile } = useAuth();
  const insets = useSafeAreaInsets();
  // The photo always lives at the same storage path, so its plain URL never
  // changes. Bust the cache once per launch; after an in-app upload the
  // profile already carries a fresh "?t=" URL, which is used as-is.
  const storedAvatar = profile?.avatar_url ?? null;
  const avatarUrl = !storedAvatar
    ? null
    : storedAvatar.includes('?')
      ? storedAvatar
      : `${storedAvatar}?v=${APP_LAUNCH}`;
  const { width: windowWidth } = useWindowDimensions();

  // Compact centered pill: never wider than PILL_MAX_WIDTH, and always a
  // clear gap from both side edges.
  const pillWidth = Math.min(
    PILL_MAX_WIDTH,
    windowWidth - spacing.lg * 2,
  );

  // Keep labels clear of the Android gesture bar / iOS home indicator.
  const bottomPadding = Math.max(insets.bottom, spacing.sm);

  return (
    <Tab.Navigator
      initialRouteName="Home"
      // The pill handles its own spacing, so don't add the bottom inset.
      safeAreaInsets={{ bottom: 0 }}
      // Dock the tab bar in a centered, fixed-width container that floats
      // above the content. The tab bar itself is the pill inside it.
      tabBar={(props) => (
        <View
          pointerEvents="box-none"
          style={[styles.tabBarDock, { bottom: bottomPadding }]}
        >
          <FloatingTabBar {...props} pillWidth={pillWidth} />
        </View>
      )}
      // A light tick when switching tabs (not when re-tapping the current one).
      screenListeners={({ navigation }) => ({
        tabPress: () => {
          if (!navigation.isFocused()) haptics.selection();
        },
      })}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarButton: (buttonProps) => <TabButton {...buttonProps} />,
        tabBarActiveTintColor: colors.primaryDeep,
        tabBarInactiveTintColor: colors.textSecondary,
        // Transparent: FloatingTabBar draws the pill and the active
        // highlight underneath. Screens add bottom clearance so their
        // scrolling lists are never hidden under it.
        tabBarStyle: {
          height: BAR_HEIGHT,
          paddingTop: spacing.sm,
          paddingBottom: spacing.sm,
          // Keep the outer labels clear of the rounded ends.
          paddingHorizontal: BAR_PADDING_X,
          borderTopWidth: 0,
          backgroundColor: 'transparent',
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
        tabBarLabelStyle: {
          fontSize: 12.5,
          fontWeight: fontWeight.semibold,
          letterSpacing: letterSpacing.wide,
          marginTop: 2,
        },
        tabBarIcon: ({ color, focused }) => {
          // Profile tab shows the user's photo once they've set one.
          if (route.name === 'Profile' && avatarUrl) {
            return (
              <Image
                source={{ uri: avatarUrl }}
                style={[
                  styles.tabAvatar,
                  { borderColor: focused ? color : 'transparent' },
                ]}
                contentFit="cover"
                // Memory only: the URL is refreshed each launch, so a disk
                // copy would never be reused.
                cachePolicy="memory"
                accessible={false}
              />
            );
          }

          const [focusedIcon, unfocusedIcon] = TAB_ICONS[route.name];

          return (
            <Ionicons
              name={focused ? focusedIcon : unfocusedIcon}
              size={size.iconLarge + 3}
              color={color}
            />
          );
        },
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarLabel: 'Explore' }}
      />

      <Tab.Screen
        name="Saved"
        component={SavedScreen}
        options={{ tabBarLabel: 'Saved' }}
      />

      <Tab.Screen
        name="History"
        component={ParkingHistoryScreen}
        options={{ tabBarLabel: 'History' }}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarLabel: 'Profile' }}
      />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  // Full-width, touch-transparent strip that centers the pill.
  tabBarDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    height: BAR_HEIGHT,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    ...shadow.md,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  highlight: {
    position: 'absolute',
    top: HIGHLIGHT_INSET_Y,
    bottom: HIGHLIGHT_INSET_Y,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  tabAvatar: {
    width: 29,
    height: 29,
    borderRadius: 14.5,
    borderWidth: 2,
  },
});
