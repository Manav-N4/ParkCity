
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import EmptyState from '../components/ui/EmptyState';
import PrimaryButton from '../components/ui/PrimaryButton';
import { colors as lightColors, spacing } from '../constants/tokens';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { supabase } from '../lib/supabase';

// Shown instead of the app when the signed-in user's profile could not be
// loaded. It never routes to onboarding or Home on its own.
export default function ProfileErrorScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { refreshProfile } = useAuth();
  const { showDialog } = useDialog();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;

    setSigningOut(true);

    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      showDialog({
        type: 'error',
        title: 'Sign out failed',
        message: 'Could not sign out. Please try again.',
      });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <View style={styles.container}>
      <EmptyState
        icon="cloud-offline-outline"
        heading="Couldn't load your profile"
        subtext="Check your connection and try again."
      />

      <View style={styles.actions}>
        <PrimaryButton
          title="Retry"
          onPress={() => void refreshProfile()}
          disabled={signingOut}
        />
        <PrimaryButton
          title="Sign out"
          variant="outline"
          loading={signingOut}
          onPress={() => void handleSignOut()}
        />
      </View>
    </View>
  );
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      backgroundColor: colors.background,
    },
    actions: {
      gap: spacing.sm,
      marginTop: spacing.md,
    },
  });
