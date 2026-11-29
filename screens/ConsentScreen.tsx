
import { getErrorMessage } from '../lib/errorMessage';
import { useMemo, useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../App';
import type { ParkingSpot } from '../types/parking';

import { useTheme } from '../contexts/ThemeContext';
import { useDialog } from '../contexts/DialogContext';
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens';
import {
  ONBOARDING_WELCOME_ASPECT_RATIO,
  onboardingImages,
} from '../constants/images';
import PrimaryButton from '../components/ui/PrimaryButton';

const TERMS_URL = 'https://park-city.in/terms';
const PRIVACY_URL = 'https://park-city.in/privacy';

type Reason = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
};

const REASONS: Reason[] = [
  {
    icon: 'navigate-outline',
    title: 'Find parking near you',
    detail: 'See the closest spots first.',
  },
  {
    icon: 'checkmark-circle-outline',
    title: 'Confirm your arrival',
    detail: 'Check in only when you are at the spot.',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Private by design',
    detail:
      "Used only while you use ParkCity. It isn't saved to your account and we never sell it. Nearby search uses Google Maps.",
  },
];

function openExternal(url: string) {
  Linking.openURL(url).catch(() => {});
}

type Nav = NativeStackNavigationProp<RootStackParamList>;

type PostLoginDestination =
  | {
      screen: 'ClaimSpot';
      spot: ParkingSpot;
    }
  | {
      screen: 'ParkingDetails';
      spot: ParkingSpot;
    };

const PENDING_DESTINATION_KEY = 'pending_post_login_destination';

function isPostLoginDestination(
  value: unknown,
): value is PostLoginDestination {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const destination = value as {
    screen?: unknown;
    spot?: unknown;
  };

  return (
    (destination.screen === 'ClaimSpot' ||
      destination.screen === 'ParkingDetails') &&
    typeof destination.spot === 'object' &&
    destination.spot !== null
  );
}

export default function ConsentScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { showDialog } = useDialog();
  const navigation = useNavigation<Nav>();

  const [loading, setLoading] = useState(false);

  const accept = async () => {
    if (loading) return;

    setLoading(true);

    try {
      await AsyncStorage.setItem('consent_given', 'true');

      const storedDestination = await AsyncStorage.getItem(
        PENDING_DESTINATION_KEY,
      );

      if (storedDestination) {
        let destination: unknown;

        try {
          destination = JSON.parse(storedDestination);
        } catch {
          console.warn('Invalid pending post-login destination.');
          destination = null;
        }

        if (isPostLoginDestination(destination)) {
          await AsyncStorage.removeItem(PENDING_DESTINATION_KEY);

          if (destination.screen === 'ClaimSpot') {
            navigation.replace('ClaimSpot', {
              spot: destination.spot,
            });
          } else {
            navigation.replace('ParkingDetails', {
              spot: destination.spot,
            });
          }

          return;
        }

        // Remove invalid or outdated destinations.
        await AsyncStorage.removeItem(PENDING_DESTINATION_KEY);
      }

      navigation.replace('MainTabs');
    } catch (error) {
      showDialog({
        type: 'error',
        title: 'Something went wrong',
        message:
          getErrorMessage(error, 'Could not save your consent. Please try again.'),
      });

      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Silk waves from the welcome artwork (light theme only: the artwork
          is light), faded into the screen background. */}
      {!isDark && (
        <View style={styles.silk} pointerEvents="none">
          <Image
            source={onboardingImages.welcomeBackground}
            style={{
              width: windowWidth,
              height: windowWidth / ONBOARDING_WELCOME_ASPECT_RATIO,
            }}
            contentFit="cover"
            accessible={false}
          />
          <LinearGradient
            colors={['rgba(250,246,238,0)', colors.background]}
            locations={[0.2, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.xl,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.main}>
          <View style={styles.iconHalo}>
            <View style={styles.iconCircle}>
              <Ionicons
                name="location"
                size={40}
                color={colors.goldDeep}
              />
            </View>
          </View>

          <Text style={styles.title} accessibilityRole="header">
            Before you start
          </Text>

          <Text style={styles.subtitle}>
            ParkCity needs your location for a few things.
          </Text>

          <View style={styles.card}>
            {REASONS.map((reason, index) => (
              <View
                key={reason.title}
                style={[
                  styles.reason,
                  index > 0 && styles.reasonDivider,
                ]}
                accessible
                accessibilityLabel={`${reason.title}. ${reason.detail}`}
              >
                <View style={styles.reasonIcon}>
                  <Ionicons
                    name={reason.icon}
                    size={20}
                    color={colors.primaryDeep}
                  />
                </View>

                <View style={styles.reasonText}>
                  <Text style={styles.reasonTitle}>{reason.title}</Text>
                  <Text style={styles.reasonDetail}>{reason.detail}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.footer}>
          <PrimaryButton
            title="Continue"
            loading={loading}
            onPress={() => void accept()}
          />

          <Text style={styles.note}>
            By continuing, you agree to our{' '}
            <Text
              style={styles.noteLink}
              onPress={() => openExternal(TERMS_URL)}
              accessibilityRole="link"
            >
              Terms of Use
            </Text>
            {' and '}
            <Text
              style={styles.noteLink}
              onPress={() => openExternal(PRIVACY_URL)}
              accessibilityRole="link"
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    silk: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: '42%',
      overflow: 'hidden',
    },
    scroll: {
      flex: 1,
    },
    content: {
      flexGrow: 1,
      paddingHorizontal: spacing.lg,
      justifyContent: 'space-between',
      gap: spacing.xl,
    },
    main: {
      alignItems: 'center',
    },
    iconHalo: {
      width: 112,
      height: 112,
      borderRadius: 56,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.champagneSoft,
      marginTop: spacing.lg,
      marginBottom: spacing.lg,
    },
    iconCircle: {
      width: 80,
      height: 80,
      borderRadius: 40,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      ...shadow.sm,
    },
    title: {
      color: colors.text,
      fontSize: typography.display,
      lineHeight: typography.displayLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
      textAlign: 'center',
    },
    subtitle: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      textAlign: 'center',
      maxWidth: 300,
    },
    card: {
      alignSelf: 'stretch',
      marginTop: spacing.xl,
      paddingHorizontal: spacing.md,
      borderRadius: radius.xxl,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.sm,
    },
    reason: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 14,
      paddingVertical: spacing.md,
    },
    reasonDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    reasonIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    reasonText: {
      flex: 1,
      minWidth: 0,
      paddingTop: 1,
    },
    reasonTitle: {
      color: colors.text,
      fontSize: 16,
      lineHeight: 22,
      fontWeight: fontWeight.semibold,
    },
    reasonDetail: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    footer: {
      gap: spacing.md,
    },
    note: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    noteLink: {
      color: colors.text,
      fontWeight: fontWeight.medium,
      textDecorationLine: 'underline',
    },
  });
