import { haptics } from '../lib/haptics'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  BackHandler,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Image } from 'expo-image'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import * as Location from 'expo-location'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type { RootStackParamList } from '../App'
import { useTheme } from '../contexts/ThemeContext'
import { useDialog } from '../contexts/DialogContext'
import { useKeyboardAwareScroll } from '../hooks/useKeyboardAwareScroll'
import { API_BASE_URL, getPlaceDetails } from '../lib/api'
import { supabase } from '../lib/supabase'
import { getErrorMessage } from '../lib/errorMessage'
import {
  CAPACITY_MAX,
  NAME_LIMITS,
  isValidBusinessName,
  isValidCapacity,
  isValidPrice,
  normalizePrice,
  sanitizeCapacity,
  sanitizePrice,
} from '../lib/formValidation'
import {
  colors as lightColors,
  fontWeight,
  letterSpacing,
  radius,
  shadow,
  spacing,
  typography,
} from '../constants/tokens'
import PrimaryButton from '../components/ui/PrimaryButton'
import SearchBar, { type Suggestion } from '../components/ui/SearchBar'
import TimeSelect from '../components/ui/TimeSelect'

type Nav = NativeStackNavigationProp<RootStackParamList>

const STEP_COUNT = 3
const MAX_PHOTOS = 3
const ADDRESS_MAX = 300

const STEP_TITLES = [
  {
    title: 'Where is your parking?',
    subtitle: 'Use your current location or search for the address.',
  },
  {
    title: 'Tell drivers about it',
    subtitle: 'Drivers use these details to choose where to park.',
  },
  {
    title: 'Add photos',
    subtitle: 'Add up to 3 photos. Show the entrance and the parking area.',
  },
]

type Coordinates = { lat: number; lng: number }
type LocationSource = 'current' | 'search'
type ListingPhoto = { uri: string; mimeType: string }

const PHOTO_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
}

// "Sharma Complex, MG Road, Bengaluru" -> "Sharma Complex"
function firstPart(description: string) {
  return description.split(',')[0]?.trim() ?? ''
}

function formatGeocodedAddress(place: Location.LocationGeocodedAddress) {
  const parts = [
    place.name,
    place.street,
    place.district,
    place.city,
    place.region,
    place.postalCode,
  ]
  const seen = new Set<string>()

  return parts
    .filter((part): part is string => {
      const value = part?.trim()
      if (!value || seen.has(value)) return false
      seen.add(value)
      return true
    })
    .join(', ')
}

function formatOperatingHours(
  open24: boolean,
  openTime: string | null,
  closeTime: string | null,
) {
  if (open24) return 'Open 24 hours'
  if (openTime && closeTime) return `${openTime} – ${closeTime}`
  return ''
}

export default function CreateListingScreen() {
  const { colors, isDark } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardAwareScroll()
  const { showDialog } = useDialog()
  const navigation = useNavigation<Nav>()

  const [step, setStep] = useState(0)
  const [attempted, setAttempted] = useState<boolean[]>([false, false, false])

  // Step 1: location and name
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null)
  const [locationSource, setLocationSource] = useState<LocationSource | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationProblem, setLocationProblem] = useState<string | null>(null)
  const [locationBlocked, setLocationBlocked] = useState(false)
  const [address, setAddress] = useState('')
  const [name, setName] = useState('')

  // Step 2: details
  const [price, setPrice] = useState('')
  const [open24, setOpen24] = useState(false)
  const [openTime, setOpenTime] = useState<string | null>(null)
  const [closeTime, setCloseTime] = useState<string | null>(null)
  const [capacity, setCapacity] = useState('')

  // Step 3: photos
  const [photos, setPhotos] = useState<ListingPhoto[]>([])

  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  // ---- Step transition (same motion as onboarding) ----------------------

  const transition = useRef(new Animated.Value(1)).current
  const direction = useRef(1)
  const reduceMotion = useRef(false)

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotion.current = enabled
      })
      .catch(() => {})
  }, [])

  const goToStep = (next: number) => {
    direction.current = next > step ? 1 : -1
    setStep(next)
    keyboard.scrollRef.current?.scrollTo({ y: 0, animated: false })

    if (reduceMotion.current) {
      transition.setValue(1)
      return
    }

    transition.setValue(0)
    Animated.timing(transition, {
      toValue: 1,
      duration: 260,
      useNativeDriver: true,
    }).start()
  }

  const stepStyle = {
    opacity: transition,
    transform: [
      {
        translateX: transition.interpolate({
          inputRange: [0, 1],
          outputRange: [24 * direction.current, 0],
        }),
      },
    ],
  }

  // ---- Leaving -----------------------------------------------------------

  const isDirty =
    !!coordinates ||
    name.trim().length > 0 ||
    price.length > 0 ||
    capacity.length > 0 ||
    open24 ||
    !!openTime ||
    !!closeTime ||
    photos.length > 0

  const close = () => {
    if (!isDirty || submitted) {
      navigation.goBack()
      return
    }

    showDialog({
      type: 'confirmation',
      title: 'Discard this listing?',
      message: "What you've entered so far will be lost.",
      actions: [
        { label: 'Keep editing', variant: 'secondary' },
        {
          label: 'Discard',
          variant: 'destructive',
          onPress: () => navigation.goBack(),
        },
      ],
    })
  }

  const goBack = () => {
    if (submitting) return
    if (step > 0 && !submitted) {
      goToStep(step - 1)
      return
    }
    close()
  }

  // Android Back: previous step, then confirm before discarding.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack()
      return true
    })

    return () => subscription.remove()
    // goBack reads the state listed here.
  }, [step, submitting, submitted, isDirty])

  // ---- Step 1: location ------------------------------------------------------

  const pickCurrentLocation = async () => {
    if (locating) return

    setLocating(true)
    setLocationProblem(null)
    setLocationBlocked(false)

    try {
      const servicesOn = await Location.hasServicesEnabledAsync()
      if (!servicesOn) {
        setLocationProblem(
          'Location is turned off. Turn it on, or search for the address instead.',
        )
        return
      }

      const permission = await Location.requestForegroundPermissionsAsync()
      if (permission.status !== 'granted') {
        setLocationBlocked(!permission.canAskAgain)
        setLocationProblem(
          'Allow location access to use your current location, or search for the address instead.',
        )
        return
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      })
      const next = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      }

      setCoordinates(next)
      setLocationSource('current')

      // Fill in the address; if it can't be found, the owner types it.
      try {
        const [place] = await Location.reverseGeocodeAsync({
          latitude: next.lat,
          longitude: next.lng,
        })
        if (place) {
          setAddress(formatGeocodedAddress(place).slice(0, ADDRESS_MAX))
        }
      } catch {
        // Address stays editable.
      }
    } catch (error) {
      setLocationProblem(
        getErrorMessage(error, "We couldn't get your location. Try again or search instead."),
      )
    } finally {
      setLocating(false)
    }
  }

  const handleSelectSuggestion = async (
    suggestion: Suggestion,
    sessionToken: string,
  ) => {
    setLocating(true)
    setLocationProblem(null)
    setLocationBlocked(false)

    try {
      const { lat, lng } = await getPlaceDetails(
        suggestion.google_place_id,
        sessionToken,
      )

      setCoordinates({ lat, lng })
      setLocationSource('search')
      setAddress(suggestion.description.slice(0, ADDRESS_MAX))

      if (!name.trim()) {
        setName(firstPart(suggestion.description).slice(0, NAME_LIMITS.business.max))
      }
    } catch (error) {
      setLocationProblem(
        getErrorMessage(error, "We couldn't find that place. Try another search."),
      )
    } finally {
      setLocating(false)
    }
  }

  const changeLocation = () => {
    setCoordinates(null)
    setLocationSource(null)
    setAddress('')
    setLocationProblem(null)
  }

  // ---- Step 3: photos ------------------------------------------------------

  const addPhotoFrom = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) {
          showDialog({
            type: 'warning',
            title: 'Camera access needed',
            message: 'Allow camera access in your device settings, or choose a photo from your gallery.',
          })
          return
        }
      }

      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options)

      if (result.canceled || !result.assets?.length) return

      const asset = result.assets[0]
      setPhotos((previous) =>
        previous.length >= MAX_PHOTOS
          ? previous
          : [
              ...previous,
              { uri: asset.uri, mimeType: asset.mimeType ?? 'image/jpeg' },
            ],
      )
    } catch (error) {
      showDialog({
        type: 'error',
        title: "Couldn't add photo",
        message: getErrorMessage(error, 'Please try again.'),
      })
    }
  }

  const choosePhotoSource = () => {
    if (photos.length >= MAX_PHOTOS) return

    showDialog({
      type: 'info',
      title: 'Add a photo',
      message: 'Take a new photo or choose one from your gallery.',
      actions: [
        {
          label: 'Take photo',
          variant: 'primary',
          onPress: () => void addPhotoFrom('camera'),
        },
        {
          label: 'Choose from gallery',
          variant: 'secondary',
          onPress: () => void addPhotoFrom('library'),
        },
      ],
    })
  }

  const removePhoto = (index: number) => {
    setPhotos((previous) => previous.filter((_, i) => i !== index))
  }

  // ---- Validation -------------------------------------------------------

  const trimmedName = name.trim()
  const nameValid = isValidBusinessName(trimmedName)
  // Step 2 details are all required.
  const priceValid = isValidPrice(price)
  const hoursValid =
    open24 || (!!openTime && !!closeTime && openTime !== closeTime)
  const capacityValid = isValidCapacity(capacity)

  const stepErrors = [
    {
      location: !coordinates ? 'Choose where your parking is.' : null,
      name: !nameValid
        ? `Enter a name between ${NAME_LIMITS.business.min} and ${NAME_LIMITS.business.max} characters.`
        : null,
    },
    {
      price: !priceValid
        ? price === ''
          ? 'Enter the price per hour (0 if parking is free).'
          : 'Enter a price from ₹0 to ₹9,999 (up to 2 decimals).'
        : null,
      hours: !hoursValid
        ? openTime && closeTime
          ? 'Opening and closing times must be different.'
          : 'Choose both opening and closing times, or turn on Open 24 hours.'
        : null,
      capacity: !capacityValid
        ? capacity === ''
          ? 'Enter how many cars can park here.'
          : `Enter a number from 1 to ${CAPACITY_MAX}.`
        : null,
    },
    {
      photos: photos.length === 0 ? 'Add at least one photo.' : null,
    },
  ] as const

  const showErrors = attempted[step]
  const errorFor = <K extends string>(errors: Record<K, string | null>, key: K) =>
    showErrors ? errors[key] : null

  const stepIsValid = (index: number) =>
    Object.values(stepErrors[index]).every((value) => value === null)

  // ---- Submit -----------------------------------------------------------

  const uploadPhoto = async (
    photo: ListingPhoto,
    userId: string,
    stamp: number,
    index: number,
  ) => {
    // Upload the raw bytes: a Blob upload can arrive empty on React Native.
    const response = await fetch(photo.uri)
    if (!response.ok) throw new Error('Could not read one of your photos.')

    const fileData = await response.arrayBuffer()
    const extension = PHOTO_EXTENSIONS[photo.mimeType] ?? 'jpg'
    const path = `${userId}/${stamp}_${index}.${extension}`

    const { error } = await supabase.storage
      .from('listing-photos')
      .upload(path, fileData, { contentType: photo.mimeType, upsert: false })

    if (error) throw new Error(`Photo upload failed: ${error.message}`)
    return supabase.storage.from('listing-photos').getPublicUrl(path).data.publicUrl
  }

  const submit = async () => {
    if (submitting || !coordinates) return
    setSubmitting(true)

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session) throw new Error('Your session has expired. Please sign in again.')

      const stamp = Date.now()
      const photoUrls = await Promise.all(
        photos.map((photo, index) =>
          uploadPhoto(photo, session.user.id, stamp, index),
        ),
      )

      const res = await fetch(`${API_BASE_URL}/listing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          name: trimmedName,
          address: address.trim() || null,
          lat: coordinates.lat,
          lng: coordinates.lng,
          price_per_hour: Number(normalizePrice(price)),
          operating_hours: formatOperatingHours(open24, openTime, closeTime),
          capacity: parseInt(capacity, 10),
          photo_urls: photoUrls,
        }),
      })

      const data = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(data?.error || 'Could not submit your listing. Please try again.')
      }

      haptics.success()
      setSubmitted(true)
      keyboard.scrollRef.current?.scrollTo({ y: 0, animated: false })
    } catch (error) {
      showDialog({
        type: 'error',
        title: "Couldn't submit listing",
        message: getErrorMessage(error, 'Please try again.'),
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleContinue = () => {
    if (!stepIsValid(step)) {
      haptics.error()
      setAttempted((previous) => previous.map((value, i) => (i === step ? true : value)))
      return
    }

    if (step < STEP_COUNT - 1) {
      goToStep(step + 1)
      return
    }

    void submit()
  }

  // ---- Renderers --------------------------------------------------------

  const renderError = (message: string | null) =>
    message ? (
      <View style={styles.errorRow} accessibilityLiveRegion="polite">
        <Ionicons name="alert-circle" size={15} color={colors.errorText} />
        <Text style={styles.errorText}>{message}</Text>
      </View>
    ) : null

  const renderLocationStep = () => {
    const errors = stepErrors[0]

    return (
      <>
        {coordinates ? (
          <View style={styles.pinnedCard}>
            <View style={styles.pinnedHeader}>
              <View style={styles.pinnedIcon}>
                <Ionicons name="location" size={20} color={colors.primaryDeep} />
              </View>
              <View style={styles.pinnedText}>
                <Text style={styles.pinnedTitle}>Location set</Text>
                <Text style={styles.pinnedDetail}>
                  {locationSource === 'current'
                    ? 'From your current location'
                    : 'From your search'}
                </Text>
              </View>
              <Pressable
                onPress={changeLocation}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Change location"
                style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
              >
                <Text style={styles.linkButtonText}>Change</Text>
              </Pressable>
            </View>

            <Text style={[styles.fieldLabel, styles.pinnedLabel]}>
              Address <Text style={styles.fieldHint}>(shown to drivers)</Text>
            </Text>
            <TextInput
              value={address}
              onChangeText={(text) => setAddress(text.slice(0, ADDRESS_MAX))}
              onFocus={keyboard.revealOnFocus}
              placeholder="Building, street, area"
              placeholderTextColor={colors.textSecondary}
              multiline
              style={[styles.input, styles.inputMultiline]}
              accessibilityLabel="Address"
            />
          </View>
        ) : (
          <>
            <Pressable
              onPress={() => void pickCurrentLocation()}
              disabled={locating}
              accessibilityRole="button"
              accessibilityLabel="Use my current location"
              accessibilityState={{ busy: locating, disabled: locating }}
              style={({ pressed }) => [
                styles.currentLocationCard,
                pressed && styles.cardPressed,
              ]}
            >
              <View style={styles.currentLocationIcon}>
                {locating ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons name="navigate" size={22} color={colors.white} />
                )}
              </View>
              <View style={styles.currentLocationText}>
                <Text style={styles.currentLocationTitle}>
                  {locating ? 'Finding you…' : 'Use my current location'}
                </Text>
                <Text style={styles.currentLocationDetail}>
                  Best if you're at the parking spot right now.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </Pressable>

            <View style={styles.orRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>or search for the address</Text>
              <View style={styles.orLine} />
            </View>

            <SearchBar
              onSelectSuggestion={(suggestion, token) =>
                void handleSelectSuggestion(suggestion, token)
              }
              placeholder="Search your parking address"
            />

            {locationProblem ? (
              <View style={styles.problemBox}>
                <Text style={styles.problemText}>{locationProblem}</Text>
                {locationBlocked && (
                  <Pressable
                    onPress={() => Linking.openSettings().catch(() => {})}
                    accessibilityRole="button"
                    hitSlop={6}
                  >
                    <Text style={styles.problemLink}>Open settings</Text>
                  </Pressable>
                )}
              </View>
            ) : null}

            {renderError(errorFor(errors, 'location'))}
          </>
        )}

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Spot name</Text>
          <TextInput
            value={name}
            onChangeText={(text) => setName(text.slice(0, NAME_LIMITS.business.max))}
            onFocus={keyboard.revealOnFocus}
            placeholder="e.g. Sharma Complex Parking"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="words"
            returnKeyType="done"
            style={[styles.input, errorFor(errors, 'name') && styles.inputError]}
            accessibilityLabel="Spot name"
          />
          {renderError(errorFor(errors, 'name'))}
        </View>
      </>
    )
  }

  const stepCapacity = (delta: number) => {
    const current = capacity ? parseInt(capacity, 10) : 0
    const next = Math.min(CAPACITY_MAX, Math.max(0, current + delta))
    setCapacity(next === 0 ? '' : String(next))
  }

  const renderDetailsStep = () => {
    const errors = stepErrors[1]

    return (
      <>
        <View style={styles.fieldFirst}>
          <Text style={styles.fieldLabel}>
            Price per hour
          </Text>
          <View style={[styles.input, styles.affixInput, errorFor(errors, 'price') && styles.inputError]}>
            <Text style={styles.affix}>₹</Text>
            <TextInput
              value={price}
              onChangeText={(text) => setPrice(sanitizePrice(text))}
              onFocus={keyboard.revealOnFocus}
              placeholder="e.g. 40"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              style={styles.affixField}
              accessibilityLabel="Price per hour in rupees"
            />
            <Text style={styles.affix}>/hr</Text>
          </View>
          {errorFor(errors, 'price') ? (
            renderError(errorFor(errors, 'price'))
          ) : (
            <Text style={styles.helper}>Enter 0 if parking is free.</Text>
          )}
        </View>

        <View style={styles.field}>
          <View style={styles.hoursHeader}>
            <Text style={styles.fieldLabel}>
              Opening hours
            </Text>
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Open 24 hours</Text>
            <Switch
              value={open24}
              onValueChange={(next) => {
                haptics.light()
                setOpen24(next)
              }}
              trackColor={{
                false: isDark ? colors.borderStrong : colors.textSecondary,
                true: colors.primary,
              }}
              thumbColor={colors.white}
              accessibilityLabel="Open 24 hours"
            />
          </View>

          {!open24 && (
            <View style={styles.hoursRow}>
              <View style={styles.hoursCol}>
                <TimeSelect
                  label="Opens at"
                  value={openTime}
                  onChange={setOpenTime}
                  error={!!errorFor(errors, 'hours')}
                />
              </View>
              <View style={styles.hoursCol}>
                <TimeSelect
                  label="Closes at"
                  value={closeTime}
                  onChange={setCloseTime}
                  error={!!errorFor(errors, 'hours')}
                />
              </View>
            </View>
          )}
          {renderError(errorFor(errors, 'hours'))}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>
            Total spaces
          </Text>
          <View style={styles.stepper}>
            <Pressable
              onPress={() => stepCapacity(-1)}
              disabled={!capacity}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="One fewer space"
              style={({ pressed }) => [
                styles.stepperButton,
                !capacity && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="remove" size={22} color={colors.text} />
            </Pressable>

            <TextInput
              value={capacity}
              onChangeText={(text) => setCapacity(sanitizeCapacity(text).slice(0, 4))}
              onFocus={keyboard.revealOnFocus}
              placeholder="–"
              placeholderTextColor={colors.textSecondary}
              keyboardType="number-pad"
              style={[styles.stepperValue, errorFor(errors, 'capacity') && styles.inputError]}
              accessibilityLabel="Total spaces"
            />

            <Pressable
              onPress={() => stepCapacity(1)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="One more space"
              style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
            >
              <Ionicons name="add" size={22} color={colors.text} />
            </Pressable>
          </View>
          {renderError(errorFor(errors, 'capacity'))}
        </View>
      </>
    )
  }

  const renderPhotosStep = () => {
    const errors = stepErrors[2]

    return (
      <>
        <View style={styles.photoGrid}>
          {Array.from({ length: MAX_PHOTOS }, (_, index) => {
            const photo = photos[index]

            if (photo) {
              return (
                <View key={photo.uri} style={styles.photoSlot}>
                  <Image
                    source={{ uri: photo.uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    accessibilityLabel={`Photo ${index + 1}`}
                  />
                  {index === 0 && (
                    <View style={styles.coverBadge}>
                      <Text style={styles.coverBadgeText}>Cover</Text>
                    </View>
                  )}
                  <Pressable
                    onPress={() => removePhoto(index)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove photo ${index + 1}`}
                    style={({ pressed }) => [styles.removePhoto, pressed && styles.pressed]}
                  >
                    <Ionicons name="close" size={16} color={colors.white} />
                  </Pressable>
                </View>
              )
            }

            const isNext = index === photos.length

            return (
              <Pressable
                key={`empty-${index}`}
                onPress={choosePhotoSource}
                disabled={!isNext}
                accessibilityRole="button"
                accessibilityLabel="Add a photo"
                accessibilityState={{ disabled: !isNext }}
                style={({ pressed }) => [
                  styles.photoSlot,
                  styles.photoSlotEmpty,
                  errorFor(errors, 'photos') && isNext && styles.photoSlotError,
                  !isNext && styles.photoSlotIdle,
                  pressed && styles.cardPressed,
                ]}
              >
                {isNext && (
                  <>
                    <Ionicons name="camera-outline" size={24} color={colors.primaryDeep} />
                    <Text style={styles.photoSlotText}>Add photo</Text>
                  </>
                )}
              </Pressable>
            )
          })}
        </View>

        <Text style={styles.helper}>
          {photos.length}/{MAX_PHOTOS} added · The first photo is the cover.
        </Text>
        {renderError(errorFor(errors, 'photos'))}

        <View style={styles.reviewNote}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.goldDeep} />
          <Text style={styles.reviewNoteText}>
            Our team reviews every new spot before drivers can see it.
          </Text>
        </View>
      </>
    )
  }

  const renderSubmitted = () => (
    <View style={styles.successWrap}>
      <View style={styles.successHalo}>
        <View style={styles.successCircle}>
          <Ionicons name="checkmark" size={40} color={colors.white} />
        </View>
      </View>
      <Text style={styles.successTitle} accessibilityRole="header">
        Submitted for review
      </Text>
      <Text style={styles.successText}>
        Thanks for listing {trimmedName}. We'll review it soon. Once it's
        approved, drivers will see it on ParkCity.
      </Text>
    </View>
  )

  const titles = STEP_TITLES[step]
  const buttonTitle = submitted
    ? 'Done'
    : step < STEP_COUNT - 1
      ? 'Continue'
      : 'Submit for review'

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        {submitted ? (
          <View style={styles.backPlaceholder} />
        ) : (
          <Pressable
            onPress={goBack}
            disabled={submitting}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={step > 0 ? 'Previous step' : 'Close'}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <Ionicons
              name={step > 0 ? 'arrow-back' : 'close'}
              size={20}
              color={colors.text}
            />
          </Pressable>
        )}

        <View
          style={styles.progress}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={
            submitted ? 'Submitted' : `Step ${step + 1} of ${STEP_COUNT}`
          }
          accessibilityValue={{
            min: 1,
            max: STEP_COUNT,
            now: submitted ? STEP_COUNT : step + 1,
          }}
        >
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <View
              key={index}
              style={[
                styles.progressSegment,
                (submitted || index <= step) && styles.progressSegmentActive,
              ]}
            />
          ))}
        </View>

        <View style={styles.backPlaceholder} />
      </View>

      <ScrollView
        ref={keyboard.scrollRef}
        onScroll={keyboard.handleScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom:
              Math.max(insets.bottom, spacing.md) + keyboard.keyboardHeight,
          },
        ]}
      >
        {submitted ? (
          renderSubmitted()
        ) : (
          <Animated.View style={stepStyle}>
            <Text style={styles.overline}>
              LIST YOUR PARKING · STEP {step + 1} OF {STEP_COUNT}
            </Text>
            <Text style={styles.title} accessibilityRole="header">
              {titles.title}
            </Text>
            <Text style={styles.subtitle}>{titles.subtitle}</Text>

            <View style={styles.body}>
              {step === 0 && renderLocationStep()}
              {step === 1 && renderDetailsStep()}
              {step === 2 && renderPhotosStep()}
            </View>
          </Animated.View>
        )}

        <View style={styles.footer}>
          <PrimaryButton
            title={buttonTitle}
            onPress={submitted ? () => navigation.goBack() : handleContinue}
            loading={submitting}
            disabled={submitting || locating}
          />
        </View>
      </ScrollView>
    </View>
  )
}

const createStyles = (colors: typeof lightColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    pressed: {
      opacity: 0.7,
    },
    disabled: {
      opacity: 0.4,
    },
    cardPressed: {
      backgroundColor: colors.surfaceMuted,
    },

    // Top bar
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
    },
    backButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.sm,
    },
    backPlaceholder: {
      width: 40,
      height: 40,
    },
    progress: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
    },
    progressSegment: {
      flex: 1,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.borderStrong,
    },
    progressSegmentActive: {
      backgroundColor: colors.primary,
    },

    // Content
    content: {
      flexGrow: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
    },
    overline: {
      color: colors.goldDeep,
      fontSize: typography.overline,
      lineHeight: typography.overlineLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.overline,
    },
    title: {
      marginTop: spacing.sm,
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
    },
    subtitle: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
      fontSize: typography.small,
      lineHeight: typography.smallLineHeight,
    },
    body: {
      marginTop: spacing.lg + 4,
    },
    footer: {
      marginTop: 'auto',
      paddingTop: spacing.xl,
    },

    // Fields
    field: {
      marginTop: spacing.lg,
    },
    fieldFirst: {},
    fieldLabel: {
      marginBottom: spacing.sm,
      color: colors.text,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: fontWeight.semibold,
    },
    fieldHint: {
      color: colors.textSecondary,
      fontWeight: fontWeight.regular,
    },
    input: {
      minHeight: 52,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.textSecondary,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 16,
    },
    inputMultiline: {
      minHeight: 76,
      textAlignVertical: 'top',
    },
    inputError: {
      borderColor: colors.errorText,
      borderWidth: 1.5,
    },
    affixInput: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 0,
      gap: 6,
    },
    affix: {
      color: colors.textSecondary,
      fontSize: 16,
      fontWeight: fontWeight.medium,
    },
    affixField: {
      flex: 1,
      minHeight: 50,
      color: colors.text,
      fontSize: 16,
      paddingVertical: 0,
    },
    helper: {
      marginTop: 6,
      marginLeft: 4,
      color: colors.textSecondary,
      fontSize: typography.caption + 1,
      lineHeight: 17,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: 6,
      marginLeft: 4,
    },
    errorText: {
      flex: 1,
      color: colors.errorText,
      fontSize: typography.caption + 1,
      lineHeight: 17,
      fontWeight: fontWeight.medium,
    },

    // Location
    currentLocationCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: spacing.md,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primary,
      ...shadow.sm,
    },
    currentLocationIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    currentLocationText: {
      flex: 1,
      minWidth: 0,
    },
    currentLocationTitle: {
      color: colors.text,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: fontWeight.semibold,
    },
    currentLocationDetail: {
      marginTop: 2,
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    orRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginVertical: spacing.lg,
    },
    orLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderStrong,
    },
    orText: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      fontWeight: fontWeight.medium,
    },
    problemBox: {
      marginTop: spacing.md,
      padding: 12,
      borderRadius: radius.md,
      backgroundColor: colors.champagneSoft,
      gap: 6,
    },
    problemText: {
      color: colors.text,
      fontSize: 13.5,
      lineHeight: 19,
    },
    problemLink: {
      color: colors.primaryDeep,
      fontSize: 13.5,
      fontWeight: fontWeight.semibold,
      textDecorationLine: 'underline',
    },
    pinnedCard: {
      padding: spacing.md,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.sm,
    },
    pinnedHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    pinnedIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
    },
    pinnedText: {
      flex: 1,
      minWidth: 0,
    },
    pinnedTitle: {
      color: colors.text,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: fontWeight.semibold,
    },
    pinnedDetail: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    pinnedLabel: {
      marginTop: spacing.md,
    },
    linkButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    linkButtonText: {
      color: colors.primaryDeep,
      fontSize: 13,
      fontWeight: fontWeight.semibold,
    },

    // Details
    hoursHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 52,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    switchLabel: {
      color: colors.text,
      fontSize: 15,
      fontWeight: fontWeight.medium,
    },
    hoursRow: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 12,
    },
    hoursCol: {
      flex: 1,
      minWidth: 0,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    stepperButton: {
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    stepperValue: {
      flex: 1,
      height: 52,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.textSecondary,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 18,
      fontWeight: fontWeight.semibold,
      textAlign: 'center',
    },

    // Photos
    photoGrid: {
      flexDirection: 'row',
      gap: 10,
    },
    photoSlot: {
      flex: 1,
      aspectRatio: 3 / 4,
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.skeleton,
    },
    photoSlotEmpty: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.primary,
    },
    photoSlotIdle: {
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceMuted,
    },
    photoSlotError: {
      borderColor: colors.errorText,
    },
    photoSlotText: {
      color: colors.primaryDeep,
      fontSize: 13,
      fontWeight: fontWeight.semibold,
    },
    coverBadge: {
      position: 'absolute',
      left: 6,
      bottom: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    coverBadgeText: {
      color: colors.white,
      fontSize: 11,
      fontWeight: fontWeight.semibold,
    },
    removePhoto: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    reviewNote: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: spacing.lg,
      padding: 12,
      borderRadius: radius.md,
      backgroundColor: colors.champagneSoft,
    },
    reviewNoteText: {
      flex: 1,
      color: colors.text,
      fontSize: 13.5,
      lineHeight: 19,
    },

    // Submitted
    successWrap: {
      alignItems: 'center',
      paddingTop: spacing.xl,
    },
    successHalo: {
      width: 112,
      height: 112,
      borderRadius: 56,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
      marginBottom: spacing.lg,
    },
    successCircle: {
      width: 76,
      height: 76,
      borderRadius: 38,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    successTitle: {
      color: colors.text,
      fontSize: typography.title,
      lineHeight: typography.titleLineHeight,
      fontWeight: fontWeight.bold,
      letterSpacing: letterSpacing.tight,
      textAlign: 'center',
    },
    successText: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
      maxWidth: 320,
    },
  })
