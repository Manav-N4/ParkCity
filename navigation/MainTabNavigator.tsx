
import {
  BottomTabBar,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import HomeScreen from '../screens/HomeScreen';
import SavedScreen from '../screens/SavedScreen';
import ParkingHistoryScreen from '../screens/ParkingHistoryScreen';
import ProfileScreen from '../screens/ProfileScreen';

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
          <View style={{ width: pillWidth }}>
            <BottomTabBar {...props} />
          </View>
        </View>
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primaryDeep,
        tabBarInactiveTintColor: colors.textSecondary,
        // The pill itself (positioned by the dock above). Screens add bottom
        // clearance so their scrolling lists are never hidden under it.
        tabBarStyle: {
          height: size.tabBarHeight + 10,
          paddingTop: spacing.sm,
          paddingBottom: spacing.sm,
          // Keep the outer labels clear of the rounded ends.
          paddingHorizontal: spacing.md,
          borderRadius: radius.pill,
          borderTopWidth: 0,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          backgroundColor: colors.surface,
          ...shadow.md,
          shadowOffset: { width: 0, height: 6 },
          elevation: 12,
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
  tabAvatar: {
    width: 29,
    height: 29,
    borderRadius: 14.5,
    borderWidth: 2,
  },
});
