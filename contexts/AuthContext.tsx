
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getUserProfile, type UserProfile } from '../lib/api';

export type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error';

type AuthContextType = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  // Server profile (GET /user/profile) for the signed-in user.
  profile: UserProfile | null;
  profileStatus: ProfileStatus;
  refreshProfile: () => Promise<void>;
  setProfile: (profile: UserProfile) => void;
};

type ProfileState = {
  userId: string | null;
  profile: UserProfile | null;
  status: ProfileStatus;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

type AuthProviderProps = {
  children: ReactNode;
};

export function AuthProvider({ children }: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const initializeAuth = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) {
          throw error;
        }

        if (mounted) {
          setSession(data.session);
        }
      } catch (error) {
        console.error('Error checking authentication session:', error);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void initializeAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (mounted) {
        setSession(newSession);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // ---- Profile -----------------------------------------------------------

  // Keyed on the user id, so token refreshes do not refetch the profile.
  const userId = session?.user.id ?? null;

  // The user the latest response must belong to; older responses are ignored.
  const currentUserId = useRef<string | null>(userId);
  currentUserId.current = userId;

  const [profileState, setProfileState] = useState<ProfileState>({
    userId: null,
    profile: null,
    status: 'idle',
  });

  // A refresh keeps the current profile on screen; only a first load (or a
  // retry after an error) shows the loading state.
  const fetchProfile = useCallback(async (forUserId: string) => {
    setProfileState((current) =>
      current.userId === forUserId && current.profile
        ? current
        : { userId: forUserId, profile: null, status: 'loading' }
    );

    try {
      const { data, error } = await supabase.auth.getSession();

      if (error) throw error;

      const accessToken = data.session?.access_token;

      if (!accessToken || data.session?.user.id !== forUserId) {
        throw new Error('No active session for this user.');
      }

      const profile = await getUserProfile(accessToken);

      if (currentUserId.current !== forUserId) return;

      setProfileState({ userId: forUserId, profile, status: 'ready' });
    } catch (error) {
      if (currentUserId.current !== forUserId) return;

      console.error('Could not load user profile:', error);
      setProfileState((current) =>
        current.userId === forUserId && current.profile
          ? current
          : { userId: forUserId, profile: null, status: 'error' }
      );
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      setProfileState({ userId: null, profile: null, status: 'idle' });
      return;
    }

    void fetchProfile(userId);
  }, [userId, fetchProfile]);

  const refreshProfile = useCallback(async () => {
    const forUserId = currentUserId.current;
    if (!forUserId) return;
    await fetchProfile(forUserId);
  }, [fetchProfile]);

  const setProfile = useCallback((profile: UserProfile) => {
    if (profile.id !== currentUserId.current) return;
    setProfileState({ userId: profile.id, profile, status: 'ready' });
  }, []);

  // Until the effect runs for a newly signed-in user, report "loading" rather
  // than the previous user's state, so the app never routes on stale data.
  const isCurrent = profileState.userId === userId;
  const profile = isCurrent ? profileState.profile : null;
  const profileStatus: ProfileStatus = isCurrent
    ? profileState.status
    : userId
      ? 'loading'
      : 'idle';

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        profile,
        profileStatus,
        refreshProfile,
        setProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
