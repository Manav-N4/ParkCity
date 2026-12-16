
import { haptics } from '../lib/haptics'
import { getErrorMessage } from '../lib/errorMessage'
import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  TextInput,
  ScrollView,
  Image,
  ActivityIndicator,
  RefreshControl,
} from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import Constants from 'expo-constants'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../App'
import { useTheme } from '../contexts/ThemeContext'
import { useDialog } from '../contexts/DialogContext'
import { useAuth } from '../contexts/AuthContext'
import {
  API_BASE_URL,
  deleteVehicle,
  setPrimaryVehicle,
  updateUserProfile,
  type Vehicle,
} from '../lib/api'
import { formatVehicleNumber } from '../lib/vehicleNumber'
import NumberPlateInput from '../components/ui/NumberPlateInput'
import AddVehicleSheet from '../components/AddVehicleSheet'
import { supabase } from '../lib/supabase'
import { isAdminEmail } from '../lib/adminAccess'
import { useKeyboardAwareScroll } from '../hooks/useKeyboardAwareScroll'
import VerificationBadge from '../components/VerificationBadge'
import SkeletonBlock from '../components/ui/SkeletonBlock'
import InlineEmptyState from '../components/ui/InlineEmptyState'
import ListRow from '../components/ui/ListRow'
import PrimaryButton from '../components/ui/PrimaryButton'
import type { VerificationTier } from '../types/parking'
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens'

type Nav = NativeStackNavigationProp<RootStackParamList>

type Spot = {
  id: string
  name: string
  address: string | null
  ownership_status: string
  verification_tier: VerificationTier
}

type Profile = {
  id: string
  name: string
  email: string
  avatar_url: string | null
  created_at: string
}

const AVATAR_SIZE = 88

// App version from app config (app.json "version"), never hardcoded.
const APP_VERSION =
  Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? null
// Limits mirror the server (backend/routes/user.js, migration 033).
const NAME_MAX = 100
const ADDRESS_MAX = 300
const MAX_VEHICLES = 5

async function getAccessToken() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Please sign in again.')
  return token
}

export default function ProfileScreen() {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()
  const tabBarHeight = useBottomTabBarHeight()
  const keyboard = useKeyboardAwareScroll()
  const { showDialog } = useDialog()
  const navigation = useNavigation<Nav>()

  const [profile, setProfile] = useState<Profile | null>(null)
  const [listings, setListings] = useState<Spot[]>([])
  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [avatarLoading, setAvatarLoading] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [listingsLoading, setListingsLoading] = useState(true)
  const [signingOut, setSigningOut] = useState(false)

  // Server profile (GET /user/profile), shared with the rest of the app.
  const {
    user,
    profile: userProfile,
    refreshProfile,
    setProfile: setUserProfile,
  } = useAuth()
  const [savingName, setSavingName] = useState(false)
  const [addVehicleOpen, setAddVehicleOpen] = useState(false)
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null)
  const [editingAddress, setEditingAddress] = useState(false)
  const [addressInput, setAddressInput] = useState('')
  const [savingAddress, setSavingAddress] = useState(false)

  const vehicles = userProfile?.vehicles ?? []
  const savedAddress = userProfile?.address ?? null

  // Keep the header in sync with the shared profile. The avatar keeps its
  // cache-busted display URL while the stored URL is unchanged.
  useEffect(() => {
    if (!userProfile) return

    setProfile((current) => {
      const storedAvatar = userProfile.avatar_url
      // The shared profile may hold a cache-busted URL right after an
      // upload, so compare and bust using the base URL only.
      const storedBase = storedAvatar?.split('?')[0] ?? null
      const avatarUrl = !storedAvatar
        ? null
        : current?.avatar_url?.split('?')[0] === storedBase
          ? current.avatar_url
          : storedAvatar.includes('?')
            ? storedAvatar
            : `${storedAvatar}?t=${Date.now()}`

      return {
        id: userProfile.id,
        name: userProfile.name ?? 'ParkCity User',
        email: user?.email ?? userProfile.email ?? '',
        avatar_url: avatarUrl,
        created_at: userProfile.created_at ?? '',
      }
    })
    setLoading(false)
  }, [userProfile, user?.email])

  // Fast admin check from local session on mount
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAdmin(isAdminEmail(session?.user?.email))
    }).catch(() => {})
  }, [])

  // Profile data comes from the shared profile (GET /user/profile). Opening
  // the tab refreshes it quietly; the header updates through the effect above.
  const loadProfile = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      setIsAdmin(isAdminEmail(session.user.email))

      await refreshProfile()
    } catch (e) {
      console.error('load profile error:', e)
    }
  }, [refreshProfile])

  // quiet: keep the current listings on screen (pull-to-refresh).
  const loadListings = useCallback(async (quiet = false) => {
    if (!quiet) setListingsLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      const res = await fetch(`${API_BASE_URL}/profile/listings`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json()
      setListings(Array.isArray(data) ? data : [])
    } catch (e) {
      console.error('load listings error:', e)
    } finally {
      setListingsLoading(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void loadProfile()
      void loadListings()
    }, [loadProfile, loadListings]),
  )

  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = useCallback(async () => {
    haptics.light()
    setRefreshing(true)
    try {
      await Promise.all([loadProfile(), loadListings(true)])
    } finally {
      setRefreshing(false)
    }
  }, [loadProfile, loadListings])

  const startEditingName = () => {
    setNameInput(userProfile?.name ?? profile?.name ?? '')
    setEditingName(true)
  }

  const saveName = async () => {
    const trimmedName = nameInput.trim()

    if (trimmedName.length < 1 || trimmedName.length > NAME_MAX) {
      showDialog({
        type: 'warning',
        title: 'Enter your name',
        message: `Your name must be 1 to ${NAME_MAX} characters.`,
      })
      return
    }

    if (savingName) return
    setSavingName(true)

    try {
      const accessToken = await getAccessToken()
      const updated = await updateUserProfile(accessToken, {
        name: trimmedName,
      })

      setUserProfile(updated)
      setEditingName(false)

      showDialog({
        type: 'success',
        title: 'Name updated',
        message: 'Your name has been updated successfully.',
      })
    } catch (e) {
      showDialog({
        type: 'error',
        title: 'Update failed',
        message: getErrorMessage(e, 'Could not save name.'),
      })
    } finally {
      setSavingName(false)
    }
  }

  // ---- Vehicles ------------------------------------------------------------

  // Every vehicle change returns the full, ordered list from the server.
  const applyVehicles = (nextVehicles: Vehicle[]) => {
    if (!userProfile) return
    setUserProfile({ ...userProfile, vehicles: nextVehicles })
  }

  const handleSetPrimary = async (vehicle: Vehicle) => {
    if (busyVehicleId) return
    setBusyVehicleId(vehicle.id)

    try {
      const accessToken = await getAccessToken()
      const result = await setPrimaryVehicle(accessToken, vehicle.id)
      haptics.light()
      applyVehicles(result.vehicles)
    } catch (e) {
      showDialog({
        type: 'error',
        title: 'Could not update vehicle',
        message: getErrorMessage(e, 'Please try again.'),
      })
    } finally {
      setBusyVehicleId(null)
    }
  }

  const handleDelete = async (vehicle: Vehicle) => {
    if (busyVehicleId) return
    setBusyVehicleId(vehicle.id)

    try {
      const accessToken = await getAccessToken()
      const result = await deleteVehicle(accessToken, vehicle.id)
      applyVehicles(result.vehicles)
    } catch (e) {
      showDialog({
        type: 'error',
        title: 'Could not delete vehicle',
        message: getErrorMessage(e, 'Please try again.'),
      })
    } finally {
      setBusyVehicleId(null)
    }
  }

  const confirmDelete = (vehicle: Vehicle) => {
    const others = vehicles.length > 1
    showDialog({
      type: 'confirmation',
      title: `Delete ${formatVehicleNumber(vehicle.vehicle_number)}?`,
      message:
        vehicle.is_primary && others
          ? 'Your oldest remaining vehicle will become your primary vehicle.'
          : 'This vehicle will be removed from your profile.',
      actions: [
        { label: 'Cancel', variant: 'secondary' },
        {
          label: 'Delete',
          variant: 'destructive',
          onPress: () => void handleDelete(vehicle),
        },
      ],
    })
  }

  // ---- Address -------------------------------------------------------------

  const startEditingAddress = () => {
    setAddressInput(savedAddress ?? '')
    setEditingAddress(true)
  }

  const saveAddress = async () => {
    if (savingAddress) return
    setSavingAddress(true)

    try {
      const accessToken = await getAccessToken()
      const trimmed = addressInput.trim()
      const updated = await updateUserProfile(accessToken, {
        address: trimmed.length > 0 ? trimmed : null,
      })

      setUserProfile(updated)
      setEditingAddress(false)
    } catch (e) {
      showDialog({
        type: 'error',
        title: 'Could not save address',
        message: getErrorMessage(e, 'Please try again.'),
      })
    } finally {
      setSavingAddress(false)
    }
  }

  const changeAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1] as [number, number],
      quality: 0.8,
    })

    if (result.canceled) return

    setAvatarLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      const uri = result.assets[0].uri

      // Fixed path so re-upload always replaces the same object in the bucket
      const path = `${session.user.id}/avatar.jpg`

      const response = await fetch(uri)
      const blob = await response.blob()

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true })

      if (uploadError) throw uploadError

      const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path)

      // Clean URL stored in DB, busted URL shown in UI
      const cleanUrl = urlData.publicUrl
      const displayUrl = `${cleanUrl}?t=${Date.now()}`

      await fetch(`${API_BASE_URL}/profile/update`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ avatar_url: cleanUrl }),
      })

      setProfile((p) => p ? { ...p, avatar_url: displayUrl } : p)
      // Keep the shared profile in sync so the tab bar shows the new photo.
      // The storage path never changes, so share the cache-busted URL;
      // the clean URL is what's saved to the server above.
      if (userProfile) setUserProfile({ ...userProfile, avatar_url: displayUrl })
    } catch (e) {
      showDialog({
        type: 'error',
        title: 'Avatar update failed',
        message: getErrorMessage(e, 'Could not update avatar.'),
      })
    } finally {
      setAvatarLoading(false)
    }
  }

  const signOut = () => {
    showDialog({
      type: 'confirmation',
      title: 'Sign out?',
      message: 'Are you sure you want to sign out of ParkCity?',
      actions: [
        {
          label: 'Cancel',
          variant: 'secondary',
        },
        {
          label: 'Sign out',
          variant: 'destructive',
          onPress: async () => {
            setSigningOut(true)
            try {
              const { error } = await supabase.auth.signOut()
              if (error) throw error

              navigation.reset({
                index: 0,
                routes: [{ name: 'MainTabs' }],
              })
            } catch {
              showDialog({
                type: 'error',
                title: 'Sign out failed',
                message: 'Could not sign out. Please try again.',
              })
            } finally {
              setSigningOut(false)
            }
          },
        },
      ],
    })
  }

  const initials = profile?.name
    ?.split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') ?? '?'

  return (
    <ScrollView
      ref={keyboard.scrollRef}
      onScroll={keyboard.handleScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={colors.primary}
          colors={[colors.primary]}
          progressBackgroundColor={colors.surface}
          progressViewOffset={insets.top}
        />
      }
      style={styles.screen}
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + spacing.md,
          paddingBottom: spacing.xl + keyboard.keyboardHeight + tabBarHeight,
        },
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.titleRow}>
        <Text style={styles.screenTitle}>Profile</Text>

        {/* ParkCity Pass: scan someone's code, or show my ticket */}
        <View style={styles.titleActions}>
          <Pressable
            onPress={() => navigation.navigate('ScanQR')}
            style={({ pressed }) => [styles.titleIcon, pressed && styles.pressIn]}
            accessibilityRole="button"
            accessibilityLabel="Scan a ParkCity QR code"
            hitSlop={6}
          >
            <Ionicons name="scan-outline" size={20} color={colors.text} />
          </Pressable>
          <Pressable
            onPress={() => navigation.navigate('ProfileTicket')}
            style={({ pressed }) => [styles.titleIcon, pressed && styles.pressIn]}
            accessibilityRole="button"
            accessibilityLabel="My ParkCity ticket"
            hitSlop={6}
          >
            <Ionicons name="qr-code-outline" size={20} color={colors.text} />
          </Pressable>
        </View>
      </View>

      {/* Avatar + Name */}
      <View style={styles.headerCard}>
        {loading ? (
          // Skeleton in the shape of the header while the profile loads.
          <View style={styles.headerSkeleton} accessibilityLabel="Loading profile">
            <SkeletonBlock width={AVATAR_SIZE} height={AVATAR_SIZE} />
            <SkeletonBlock width={160} height={20} style={styles.skeletonGapLg} />
            <SkeletonBlock width={190} height={12} style={styles.skeletonGap} />
            <SkeletonBlock width={110} height={10} style={styles.skeletonGap} />
          </View>
        ) : (
        <>
        <Pressable
          onPress={() => void changeAvatar()}
          disabled={avatarLoading}
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
          style={({ pressed }) => [styles.avatarWrap, pressed && styles.pressIn]}
        >
          {avatarLoading ? (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : profile?.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <Text style={styles.avatarInitial}>{initials}</Text>
            </View>
          )}

          <View style={styles.cameraBadge}>
            <Ionicons name="camera" size={14} color={colors.white} />
          </View>
        </Pressable>

        {editingName ? (
          <View style={styles.nameEditRow}>
            <TextInput
              style={styles.nameInput}
              value={nameInput}
              onChangeText={setNameInput}
              autoFocus
              maxLength={NAME_MAX}
              onFocus={keyboard.revealOnFocus}
              accessibilityLabel="Your name"
            />
            <Pressable
              onPress={() => void saveName()}
              disabled={savingName}
              style={({ pressed }) => [styles.saveButton, pressed && styles.pressIn]}
              accessibilityRole="button"
              accessibilityLabel="Save name"
              accessibilityState={{ busy: savingName, disabled: savingName }}
            >
              {savingName ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.saveButtonText}>Save</Text>
              )}
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={startEditingName}
            style={({ pressed }) => [styles.nameRow, pressed && styles.pressIn]}
            accessibilityRole="button"
            accessibilityLabel="Edit your name"
            hitSlop={6}
          >
            <Text style={styles.name} numberOfLines={2}>
              {profile?.name}
            </Text>
            <Ionicons
              name="create-outline"
              size={17}
              color={colors.textSecondary}
            />
          </Pressable>
        )}

        {!!profile?.email && (
          <Text style={styles.email}>{profile.email}</Text>
        )}

        {!!profile?.created_at && (
          <Text style={styles.joined}>
            Joined{' '}
            {new Date(profile.created_at).toLocaleDateString('en-IN', {
              month: 'long',
              year: 'numeric',
            })}
          </Text>
        )}
        </>
        )}
      </View>

      {/* My vehicles */}
      <Text style={styles.sectionLabel}>My vehicles</Text>

      <View style={styles.card}>
        {loading ? (
          // Skeleton in the shape of a plate and its actions.
          <View style={styles.vehicleSkeleton} accessibilityLabel="Loading vehicles">
            <SkeletonBlock width="100%" height={64} radius={radius.md} />
            <View style={styles.vehicleSkeletonFooter}>
              <SkeletonBlock width={110} height={12} />
              <SkeletonBlock width={60} height={12} />
            </View>
          </View>
        ) : vehicles.length === 0 ? (
          <InlineEmptyState
            icon="car-outline"
            message="You haven't added a vehicle yet."
            actionLabel="Add vehicle"
            onAction={() => setAddVehicleOpen(true)}
            disabled={busyVehicleId !== null}
          />
        ) : (
          vehicles.map((vehicle) => {
            const isBusy = busyVehicleId === vehicle.id

            const plateName = formatVehicleNumber(vehicle.vehicle_number)
            const actionsDisabled = busyVehicleId !== null

            return (
              <View key={vehicle.id} style={styles.vehicleRow}>
                {/* The plate spans the full card width; actions sit below. */}
                <NumberPlateInput
                  value={vehicle.vehicle_number}
                  editable={false}
                  size="compact"
                  accessibilityLabel={
                    vehicle.is_primary ? 'Primary vehicle' : 'Vehicle'
                  }
                />

                <View style={styles.vehicleFooter}>
                  {vehicle.is_primary ? (
                    <View style={styles.primaryRow}>
                      <Ionicons
                        name="checkmark-circle"
                        size={15}
                        color={colors.primary}
                      />
                      <Text style={styles.primaryText}>Primary vehicle</Text>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => void handleSetPrimary(vehicle)}
                      disabled={actionsDisabled}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Make ${plateName} your primary vehicle`}
                      style={({ pressed }) => [
                        styles.vehicleAction,
                        pressed && styles.pressIn,
                        actionsDisabled && !isBusy && styles.vehicleActionDisabled,
                      ]}
                    >
                      <Text style={styles.makePrimaryText}>Make primary</Text>
                    </Pressable>
                  )}

                  {isBusy ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Pressable
                      onPress={() => confirmDelete(vehicle)}
                      disabled={actionsDisabled}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${plateName}`}
                      style={({ pressed }) => [
                        styles.vehicleAction,
                        pressed && styles.pressIn,
                        actionsDisabled && styles.vehicleActionDisabled,
                      ]}
                    >
                      <Text style={styles.removeText}>Remove</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )
          })
        )}

        {/* The empty state has its own "Add vehicle" action. */}
        {!loading && vehicles.length > 0 && vehicles.length < MAX_VEHICLES && (
          <ListRow
            icon="add-circle-outline"
            label="Add vehicle"
            onPress={() => setAddVehicleOpen(true)}
            disabled={busyVehicleId !== null}
          />
        )}
      </View>

      {/* Address */}
      <Text style={styles.sectionLabel}>Address</Text>

      <View style={styles.card}>
        {loading ? (
          <View style={styles.rowSkeleton} accessibilityLabel="Loading address">
            <SkeletonBlock width={22} height={22} />
            <SkeletonBlock width="60%" height={14} />
          </View>
        ) : editingAddress ? (
          <View style={styles.addressEdit}>
            <View style={styles.addressEditHeader}>
              <Text style={styles.addressEditLabel}>
                Address <Text style={styles.addressOptional}>(optional)</Text>
              </Text>
              <Text style={styles.addressCounter}>
                {addressInput.length}/{ADDRESS_MAX}
              </Text>
            </View>

            <TextInput
              style={styles.addressInput}
              value={addressInput}
              onChangeText={setAddressInput}
              onFocus={keyboard.revealOnFocus}
              maxLength={ADDRESS_MAX}
              multiline
              autoFocus
              placeholder="Flat, street, area, city"
              placeholderTextColor={colors.textSecondary}
              autoComplete="street-address"
              textContentType="fullStreetAddress"
              selectionColor={colors.primary}
              accessibilityLabel="Address, optional"
            />

            {addressInput.trim().length === 0 && !!savedAddress && (
              <Text style={styles.addressHint}>
                Saving an empty address removes it.
              </Text>
            )}

            <View style={styles.addressActions}>
              <PrimaryButton
                title="Cancel"
                variant="outline"
                onPress={() => setEditingAddress(false)}
                disabled={savingAddress}
                style={styles.addressButton}
              />
              <PrimaryButton
                title="Save"
                onPress={() => void saveAddress()}
                loading={savingAddress}
                disabled={savingAddress}
                style={styles.addressButton}
              />
            </View>
          </View>
        ) : (
          <Pressable
            onPress={startEditingAddress}
            style={({ pressed }) => [
              styles.addressRow,
              pressed && { backgroundColor: colors.surfaceMuted },
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              savedAddress ? `Address: ${savedAddress}. Edit` : 'Add address'
            }
          >
            <View style={styles.addressIcon}>
              <Ionicons name="home-outline" size={21} color={colors.text} />
            </View>
            <View style={styles.addressText}>
              <Text
                style={savedAddress ? styles.addressValue : styles.addressAdd}
                numberOfLines={3}
              >
                {savedAddress ?? 'Add address'}
              </Text>
              {!savedAddress && (
                <Text style={styles.addressOptional}>Optional</Text>
              )}
            </View>
            <Ionicons
              name={savedAddress ? 'create-outline' : 'chevron-forward'}
              size={18}
              color={colors.textSecondary}
            />
          </Pressable>
        )}
      </View>

      {/* My listings */}
      <Text style={styles.sectionLabel}>My listings</Text>

      {listingsLoading ? (
        // Skeleton rows in the shape of listing rows.
        <View style={styles.card} accessibilityLabel="Loading your listings">
          {[0, 1].map((i) => (
            <View key={i}>
              {i > 0 && <View style={styles.listingDivider} />}
              <View style={styles.listingRow}>
                <View style={styles.listingText}>
                  <SkeletonBlock width="65%" height={14} />
                  <SkeletonBlock width="45%" height={10} style={styles.skeletonGap} />
                </View>
              </View>
            </View>
          ))}
        </View>
      ) : listings.length === 0 ? (
        <View style={styles.card}>
          <InlineEmptyState
            icon="business-outline"
            message="You haven't listed a parking spot yet."
            actionLabel="List a parking spot"
            onAction={() => navigation.navigate('CreateListing')}
          />
        </View>
      ) : (
        <View style={styles.card}>
          {listings.map((spot, index) => {
            const isPending = spot.ownership_status === 'pending'

            return (
              <View key={spot.id}>
                {index > 0 && <View style={styles.listingDivider} />}
                <Pressable
                  onPress={() =>
                    navigation.navigate('SpotDetail', { spotId: spot.id })
                  }
                  style={({ pressed }) => [
                    styles.listingRow,
                    pressed && { backgroundColor: colors.surfaceMuted },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${spot.name}${isPending ? ', pending review' : ''}`}
                >
                  <View style={styles.listingText}>
                    <Text style={styles.listingName} numberOfLines={1}>
                      {spot.name}
                    </Text>

                    {(isPending || !!spot.address) && (
                      <Text style={styles.listingMeta} numberOfLines={1}>
                        {isPending && (
                          <Text style={styles.pendingText}>Pending review</Text>
                        )}
                        {isPending && spot.address ? '  ·  ' : ''}
                        {spot.address ?? ''}
                      </Text>
                    )}
                  </View>

                  {!isPending && (
                    <VerificationBadge tier={spot.verification_tier} />
                  )}
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.textSecondary}
                  />
                </Pressable>
              </View>
            )
          })}

        </View>
      )}

      {/* Listing actions, in their own card */}
      {!listingsLoading && listings.length > 0 && (
        <View style={[styles.card, styles.listingActions]}>
          <ListRow
            icon="add-circle-outline"
            label="Add another spot"
            onPress={() => navigation.navigate('CreateListing')}
            showDivider
          />

          <ListRow
            icon="stats-chart-outline"
            label="Manage availability"
            subtitle="Views, navigations and available slots"
            onPress={() => navigation.navigate('MyListings')}
          />
        </View>
      )}

      {/* Account */}
      <Text style={styles.sectionLabel}>Account</Text>

      <View style={styles.card}>
        <ListRow
          icon="settings-outline"
          label="Settings"
          onPress={() => navigation.navigate('Settings')}
          showDivider
        />

        <ListRow
          icon="shield-checkmark-outline"
          label="Privacy & legal"
          onPress={() => navigation.navigate('Legal')}
        />
      </View>

      {/* Admin: shown only to admins. This only hides it in the app; the
          payments endpoint enforces admin access on the server
          (backend/middleware/requireAdmin.js). */}
      {isAdmin && (
        <>
          <Text style={styles.sectionLabel}>Admin</Text>

          <View style={styles.card}>
            <ListRow
              icon="card-outline"
              label="Merchant payments"
              subtitle="Create payment links"
              onPress={() => navigation.navigate('AdminPayments')}
            />
          </View>
        </>
      )}

      {/* Sign out: a quiet row at the bottom (confirmation dialog in signOut) */}
      <View style={[styles.card, styles.signOutCard]}>
        <ListRow
          icon="log-out-outline"
          label="Sign out"
          subtitle={signingOut ? 'Signing out…' : undefined}
          onPress={signOut}
          destructive
          showChevron={false}
          disabled={signingOut}
        />
      </View>

      {!!APP_VERSION && (
        <Text style={styles.versionFooter}>ParkCity v{APP_VERSION}</Text>
      )}

      <AddVehicleSheet
        visible={addVehicleOpen}
        vehicles={vehicles}
        onClose={() => setAddVehicleOpen(false)}
        onSaved={(nextVehicles) => {
          applyVehicles(nextVehicles)
          setAddVehicleOpen(false)
        }}
      />
    </ScrollView>
  )
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    container: {
      paddingHorizontal: spacing.lg,
    },
    // Buttons and tiles press in slightly; rows use a soft highlight.
    pressIn: {
      transform: [{ scale: 0.97 }],
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.md,
    },

    titleActions: {
      flexDirection: 'row',
      gap: spacing.sm,
    },

    titleIcon: {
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

    screenTitle: {
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },

    // Header card
    headerCard: {
      alignItems: 'center',
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.md,
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      ...shadow.sm,
    },
    avatarWrap: {
      marginBottom: 12,
    },
    avatar: {
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      borderRadius: AVATAR_SIZE / 2,
      borderWidth: 2,
      borderColor: colors.champagne,
    },
    avatarPlaceholder: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.champagneSoft,
    },
    avatarInitial: {
      color: colors.goldDeep,
      fontSize: typography.display,
      lineHeight: typography.displayLineHeight,
      fontWeight: fontWeight.bold,
    },
    cameraBadge: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.primary,
      borderWidth: 2,
      borderColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: '100%',
    },
    name: {
      flexShrink: 1,
      color: colors.text,
      fontSize: typography.headline,
      lineHeight: typography.headlineLineHeight,
      fontWeight: fontWeight.bold,
      textAlign: 'center',
    },
    nameEditRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'stretch',
      gap: spacing.sm,
    },
    nameInput: {
      flex: 1,
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: radius.lg,
      borderWidth: 1.5,
      borderColor: colors.primary,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: typography.body,
    },
    saveButton: {
      minHeight: 46,
      paddingHorizontal: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveButtonText: {
      color: colors.white,
      fontSize: typography.body,
      fontWeight: fontWeight.semibold,
    },
    email: {
      color: colors.textSecondary,
      fontSize: typography.small,
      marginTop: 6,
    },
    joined: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      marginTop: 3,
    },

    // Sections
    sectionLabel: {
      color: colors.goldDeep,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
      marginLeft: spacing.xs,
    },
    card: {
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    listingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: spacing.md,
      paddingVertical: 13,
    },
    listingDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginLeft: spacing.md,
    },
    listingMeta: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: typography.small - 1,
      lineHeight: 18,
    },
    pendingText: {
      color: colors.goldDeep,
      fontWeight: fontWeight.medium,
    },
    listingActions: {
      marginTop: 12,
    },
    listingText: {
      flex: 1,
      minWidth: 0,
    },
    listingName: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      fontWeight: fontWeight.semibold,
    },

    // Vehicles
    vehicleRow: {
      // The plate's focus ring adds 5px, so this lines the plate up with
      // the card's 16px content inset.
      paddingHorizontal: spacing.md - 5,
      paddingTop: 12,
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    vehicleFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 36,
      marginTop: 2,
      paddingHorizontal: 5,
    },
    primaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    primaryText: {
      color: colors.primaryDeep,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
    },
    vehicleAction: {
      minHeight: 36,
      justifyContent: 'center',
    },
    vehicleActionDisabled: {
      opacity: 0.45,
    },
    makePrimaryText: {
      color: colors.primaryDeep,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
    },
    removeText: {
      color: colors.errorText,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
      fontWeight: fontWeight.semibold,
    },

    // Address
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: spacing.md,
      paddingVertical: 14,
    },
    addressIcon: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addressText: {
      flex: 1,
      minWidth: 0,
    },
    addressValue: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
    },
    addressAdd: {
      color: colors.text,
      fontSize: typography.body,
      lineHeight: typography.bodyLineHeight,
      fontWeight: fontWeight.semibold,
    },
    addressOptional: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      fontWeight: fontWeight.regular,
    },
    addressEdit: {
      padding: spacing.md,
    },
    addressEditHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    addressEditLabel: {
      color: colors.text,
      fontSize: typography.small,
      fontWeight: fontWeight.semibold,
    },
    addressCounter: {
      color: colors.textSecondary,
      fontSize: typography.caption,
    },
    addressInput: {
      minHeight: 110,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.textSecondary,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: typography.body,
      textAlignVertical: 'top',
    },
    addressHint: {
      marginTop: 6,
      color: colors.textSecondary,
      fontSize: typography.caption,
    },
    addressActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    addressButton: {
      flex: 1,
    },

    // Skeletons
    headerSkeleton: {
      alignItems: 'center',
    },
    skeletonGap: {
      marginTop: spacing.sm,
    },
    skeletonGapLg: {
      marginTop: spacing.md,
    },
    vehicleSkeleton: {
      padding: spacing.md,
    },
    vehicleSkeletonFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: spacing.md,
    },
    rowSkeleton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: spacing.md,
      paddingVertical: 19,
    },
    // Sign out + version
    signOutCard: {
      marginTop: spacing.xl,
    },
    versionFooter: {
      marginTop: spacing.md,
      color: colors.textSecondary,
      fontSize: typography.caption,
      lineHeight: typography.captionLineHeight,
      textAlign: 'center',
    },
  })
