
import { getErrorMessage } from '../lib/errorMessage';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDialog } from '../contexts/DialogContext';
import {
  colors,
  fontWeight,
  radius,
  shadow,
  spacing,
} from '../constants/tokens';
import {
  ONBOARDING_ILLUSTRATION_ASPECT_RATIO,
  ONBOARDING_LOGIN_BACKGROUND,
  ONBOARDING_WELCOME_ASPECT_RATIO,
  onboardingImages,
} from '../constants/images';
import GoogleLogo from '../components/ui/GoogleLogo';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../App';

WebBrowser.maybeCompleteAuthSession();

type Props = NativeStackScreenProps<RootStackParamList, 'EmailLogin'>;

const PENDING_DESTINATION_KEY = 'pending_post_login_destination';

const TERMS_URL = 'https://park-city.in/terms';
const PRIVACY_URL = 'https://park-city.in/privacy';

// The artwork is light, so this screen keeps its light look in dark mode.
const BACKGROUND = ONBOARDING_LOGIN_BACKGROUND;
// Deep gold: the reference's gold, darkened to stay readable on the
// background (about 3.2:1, enough for text this large).
const BRAND_GOLD = '#B07D1E';

function openExternal(url: string) {
  Linking.openURL(url).catch(() => {});
}

export default function EmailLoginScreen({ route }: Props) {
  const { showDialog } = useDialog();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [loading, setLoading] = useState(false);

  async function signInWithGoogle() {
    if (loading) return;

    setLoading(true);

    try {
      const redirectTo = Linking.createURL('auth/callback');

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
        },
      });

      if (error) {
        showDialog({
          type: 'error',
          title: 'Google sign-in failed',
          message: error.message,
        });
        return;
      }

      if (!data.url) {
        showDialog({
          type: 'error',
          title: 'Something went wrong',
          message: 'Could not start Google sign-in.',
        });
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(
        data.url,
        redirectTo,
      );

      if (result.type !== 'success' || !result.url) {
        return;
      }

      const parsedUrl = Linking.parse(result.url);
      const code = parsedUrl.queryParams?.code;

      if (typeof code !== 'string') {
        showDialog({
          type: 'error',
          title: 'Sign-in incomplete',
          message:
            'Could not retrieve your Google authentication code. Please try again.',
        });
        return;
      }

      // Preserve the destination before authentication changes the navigator.
      const nextDestination = route.params?.next;

      if (nextDestination) {
        await AsyncStorage.setItem(
          PENDING_DESTINATION_KEY,
          JSON.stringify(nextDestination),
        );
      } else {
        await AsyncStorage.removeItem(PENDING_DESTINATION_KEY);
      }

      const { error: sessionError } =
        await supabase.auth.exchangeCodeForSession(code);

      if (sessionError) {
        await AsyncStorage.removeItem(PENDING_DESTINATION_KEY);

        showDialog({
          type: 'error',
          title: 'Sign-in failed',
          message: sessionError.message,
        });
        return;
      }

      // AuthContext detects the successful login.
      // App.tsx restores the saved destination after authentication and consent.
    } catch (error) {
      await AsyncStorage.removeItem(PENDING_DESTINATION_KEY).catch(
        (storageError) => {
          console.error('Could not clear pending destination:', storageError);
        },
      );

      showDialog({
        type: 'error',
        title: 'Something went wrong',
        message:
          getErrorMessage(error, 'Please try again.'),
      });
    } finally {
      setLoading(false);
    }
  }

  // The silk waves come from the top of the welcome artwork, scaled to the
  // screen width and faded out before the illustration.
  const silkHeight = windowWidth / ONBOARDING_WELCOME_ASPECT_RATIO;

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <View style={styles.silk} pointerEvents="none">
        <Image
          source={onboardingImages.welcomeBackground}
          style={{ width: windowWidth, height: silkHeight }}
          contentFit="cover"
          accessible={false}
        />
        <LinearGradient
          colors={['rgba(249,239,226,0)', BACKGROUND]}
          locations={[0.25, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View
        style={[
          styles.content,
          {
            paddingTop: insets.top + 56,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
      >
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header">
            Welcome to{'\n'}
            <Text style={styles.brand}>ParkCity</Text>
          </Text>

          <Text style={styles.subtitle}>
            Find parking, save your favourites,{'\n'}and manage your spots.
          </Text>
        </View>

        <View style={styles.illustrationArea}>
          <Image
            source={onboardingImages.loginIllustration}
            style={{
              width: windowWidth,
              maxHeight: '100%',
              aspectRatio: ONBOARDING_ILLUSTRATION_ASPECT_RATIO,
            }}
            contentFit="contain"
            transition={250}
            accessible={false}
          />
        </View>

        <Pressable
          onPress={signInWithGoogle}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          accessibilityState={{ disabled: loading, busy: loading }}
          style={({ pressed }) => [
            styles.googleButton,
            pressed && !loading && styles.googleButtonPressed,
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.text} />
          ) : (
            <GoogleLogo size={20} />
          )}

          <Text style={styles.googleButtonText}>
            {loading ? 'Connecting…' : 'Continue with Google'}
          </Text>
        </Pressable>

        <Text style={styles.note}>
          By continuing, you agree to ParkCity’s{'\n'}
          <Text
            style={styles.noteLink}
            onPress={() => openExternal(TERMS_URL)}
            accessibilityRole="link"
          >
            terms
          </Text>
          {' and '}
          <Text
            style={styles.noteLink}
            onPress={() => openExternal(PRIVACY_URL)}
            accessibilityRole="link"
          >
            privacy policy
          </Text>
          .
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
  silk: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '45%',
    overflow: 'hidden',
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
  },
  heading: {
    paddingHorizontal: spacing.xs,
  },
  title: {
    color: colors.text,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.6,
  },
  brand: {
    color: BRAND_GOLD,
    fontSize: 44,
    fontStyle: 'italic',
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  subtitle: {
    marginTop: spacing.md,
    color: colors.textSecondary,
    fontSize: 16,
    lineHeight: 24,
  },
  illustrationArea: {
    flex: 1,
    // Edge to edge, past the screen padding.
    marginHorizontal: -spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleButton: {
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(31,27,20,0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: spacing.lg,
    ...shadow.md,
  },
  googleButtonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  googleButtonText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: fontWeight.semibold,
  },
  note: {
    marginTop: spacing.lg,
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
