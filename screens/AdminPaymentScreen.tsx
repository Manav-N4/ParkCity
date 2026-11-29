import { useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'

import type { RootStackParamList } from '../App'
import { useTheme } from '../contexts/ThemeContext'
import { useDialog } from '../contexts/DialogContext'
import { useKeyboardAwareScroll } from '../hooks/useKeyboardAwareScroll'
import { API_BASE_URL } from '../lib/api'
import { supabase } from '../lib/supabase'
import { isAdminEmail } from '../lib/adminAccess'
import { getErrorMessage } from '../lib/errorMessage'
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
import EmptyState from '../components/ui/EmptyState'

type Props = NativeStackScreenProps<RootStackParamList, 'AdminPayments'>

type Field = 'merchant' | 'spot' | 'amount'

// amount > 0 with at most 2 decimals.
function isValidAmount(value: string) {
  return /^\d+(\.\d{1,2})?$/.test(value) && Number(value) > 0
}

export default function AdminPaymentScreen({ navigation }: Props) {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardAwareScroll()
  const { showDialog } = useDialog()

  // Re-check admin when the screen opens; the Profile row is the primary gate,
  // but this makes the screen itself refuse non-admins too.
  const [access, setAccess] = useState<'checking' | 'allowed' | 'denied'>(
    'checking',
  )

  useEffect(() => {
    let active = true

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return
      setAccess(isAdminEmail(session?.user?.email) ? 'allowed' : 'denied')
    })

    return () => {
      active = false
    }
  }, [])

  const [merchantId, setMerchantId] = useState('')
  const [spotId, setSpotId] = useState('')
  const [amount, setAmount] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [paymentLink, setPaymentLink] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const errors = {
    merchant: merchantId.trim() ? null : 'Enter the merchant user ID.',
    spot: spotId.trim() ? null : 'Enter the spot ID.',
    amount: isValidAmount(amount.trim())
      ? null
      : 'Enter an amount greater than ₹0 (up to 2 decimals).',
  }
  const errorFor = (field: Field) => (attempted ? errors[field] : null)
  const isValid = Object.values(errors).every((value) => value === null)

  const generateLink = async () => {
    if (!isValid) {
      setAttempted(true)
      return
    }

    setLoading(true)
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()

      const res = await fetch(`${API_BASE_URL}/payments/create-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          merchant_id: merchantId.trim(),
          spot_id: spotId.trim(),
          amount: Number(amount.trim()),
        }),
      })

      const data = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(data?.error || 'Could not create the payment link.')
      }

      setPaymentLink(data.payment_link)
    } catch (error) {
      showDialog({
        type: 'error',
        title: "Couldn't create link",
        message: getErrorMessage(error, 'Please try again.'),
      })
    } finally {
      setLoading(false)
    }
  }

  const copyLink = async () => {
    if (!paymentLink) return
    await Clipboard.setStringAsync(paymentLink)
    showDialog({
      type: 'success',
      title: 'Copied',
      message: 'Payment link copied to your clipboard.',
    })
  }

  const shareLink = async () => {
    if (!paymentLink) return
    try {
      await Share.share({ message: paymentLink })
    } catch {
      // Dismissed.
    }
  }

  const openLink = () => {
    if (paymentLink) Linking.openURL(paymentLink).catch(() => {})
  }

  const newLink = () => {
    setPaymentLink(null)
    setMerchantId('')
    setSpotId('')
    setAmount('')
    setAttempted(false)
  }

  const renderField = (
    field: Field,
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    extra: {
      placeholder: string
      keyboardType?: 'default' | 'decimal-pad'
      prefix?: string
    },
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputWrap,
          !!errorFor(field) && styles.inputError,
        ]}
      >
        {extra.prefix && <Text style={styles.prefix}>{extra.prefix}</Text>}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={keyboard.revealOnFocus}
          placeholder={extra.placeholder}
          placeholderTextColor={colors.textSecondary}
          keyboardType={extra.keyboardType ?? 'default'}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel={label}
        />
      </View>
      {errorFor(field) ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={15} color={colors.errorText} />
          <Text style={styles.errorText}>{errorFor(field)}</Text>
        </View>
      ) : null}
    </View>
  )

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </Pressable>

        <View style={styles.adminBadge}>
          <Ionicons name="shield-checkmark" size={12} color={colors.goldDeep} />
          <Text style={styles.adminBadgeText}>Admin</Text>
        </View>
      </View>

      {access === 'checking' ? (
        <View style={styles.centre}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : access === 'denied' ? (
        <View style={styles.centre}>
          <EmptyState
            icon="lock-closed-outline"
            heading="Admins only"
            subtext="You don't have access to this screen."
          />
        </View>
      ) : (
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
          <Text style={styles.title} accessibilityRole="header">
            Merchant payment link
          </Text>
          <Text style={styles.subtitle}>
            Generate a Razorpay payment link for a sponsored slot.
          </Text>

          {paymentLink ? (
            <View style={styles.resultCard}>
              <View style={styles.resultIcon}>
                <Ionicons name="link" size={20} color={colors.primaryDeep} />
              </View>
              <Text style={styles.resultLabel}>Payment link ready</Text>
              <Text style={styles.resultLink} selectable>
                {paymentLink}
              </Text>

              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => void copyLink()}
                  accessibilityRole="button"
                  accessibilityLabel="Copy link"
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <Ionicons name="copy-outline" size={18} color={colors.primaryDeep} />
                  <Text style={styles.actionText}>Copy</Text>
                </Pressable>

                <Pressable
                  onPress={() => void shareLink()}
                  accessibilityRole="button"
                  accessibilityLabel="Share link"
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <Ionicons name="share-social-outline" size={18} color={colors.primaryDeep} />
                  <Text style={styles.actionText}>Share</Text>
                </Pressable>

                <Pressable
                  onPress={openLink}
                  accessibilityRole="button"
                  accessibilityLabel="Open link"
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <Ionicons name="open-outline" size={18} color={colors.primaryDeep} />
                  <Text style={styles.actionText}>Open</Text>
                </Pressable>
              </View>

              <PrimaryButton
                title="Create another link"
                variant="outline"
                onPress={newLink}
                style={styles.newButton}
              />
            </View>
          ) : (
            <View style={styles.form}>
              {renderField('merchant', 'Merchant user ID', merchantId, setMerchantId, {
                placeholder: 'e.g. 3f9c…',
              })}
              {renderField('spot', 'Spot ID', spotId, setSpotId, {
                placeholder: 'e.g. 7a2b…',
              })}
              {renderField('amount', 'Amount', amount, setAmount, {
                placeholder: 'e.g. 499',
                keyboardType: 'decimal-pad',
                prefix: '₹',
              })}

              <PrimaryButton
                title="Generate link"
                loading={loading}
                onPress={() => void generateLink()}
                style={styles.submit}
              />
            </View>
          )}
        </ScrollView>
      )}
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
    centre: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },

    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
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
    adminBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.champagneSoft,
    },
    adminBadgeText: {
      color: colors.goldDeep,
      fontSize: typography.caption,
      fontWeight: fontWeight.semibold,
    },

    content: {
      flexGrow: 1,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
    },
    title: {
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

    form: {
      marginTop: spacing.xl,
    },
    field: {
      marginBottom: spacing.lg,
    },
    label: {
      marginBottom: spacing.sm,
      color: colors.text,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: fontWeight.semibold,
    },
    inputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 52,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.textSecondary,
      backgroundColor: colors.surface,
    },
    inputError: {
      borderColor: colors.errorText,
      borderWidth: 1.5,
    },
    prefix: {
      color: colors.textSecondary,
      fontSize: 16,
      fontWeight: fontWeight.medium,
    },
    input: {
      flex: 1,
      color: colors.text,
      fontSize: 16,
      paddingVertical: 12,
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
    submit: {
      marginTop: spacing.sm,
    },

    resultCard: {
      marginTop: spacing.xl,
      padding: spacing.lg,
      borderRadius: radius.xxl,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      ...shadow.sm,
    },
    resultIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primarySoft,
      marginBottom: spacing.md,
    },
    resultLabel: {
      color: colors.textSecondary,
      fontSize: typography.caption,
      fontWeight: fontWeight.semibold,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    resultLink: {
      marginTop: 6,
      color: colors.text,
      fontSize: 15,
      lineHeight: 22,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    action: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
      borderRadius: radius.md,
      backgroundColor: colors.primarySoft,
    },
    actionText: {
      color: colors.primaryDeep,
      fontSize: 14,
      fontWeight: fontWeight.semibold,
    },
    newButton: {
      marginTop: spacing.lg,
    },
  })
