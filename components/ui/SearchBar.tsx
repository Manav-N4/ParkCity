
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import {
  radius,
  shadow,
  size,
  spacing,
  typography,
  fontWeight,
} from '../../constants/tokens';
import { API_BASE_URL } from '../../lib/api';

export type Suggestion = {
  google_place_id: string;
  description: string;
};

type SearchBarProps = {
  onSelectSuggestion: (
    suggestion: Suggestion,
    sessionToken: string
  ) => void;
  placeholder?: string;
  // Example searches cycled in the empty field, e.g. ["MG Road", "Airport"],
  // shown as: Search "MG Road". Without hints the static placeholder shows.
  hints?: string[];
};

const HINT_INTERVAL_MS = 2600;
const HINT_SLIDE = 18;

/**
 * Placeholder that cycles through example searches with a short slide,
 * like the search fields in Blinkit or Zepto. Display only.
 */
function RotatingHint({ hints, color }: { hints: string[]; color: string }) {
  const [index, setIndex] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (hints.length < 2) return;

    const timer = setInterval(() => {
      if (reduceMotion) {
        setIndex((i) => (i + 1) % hints.length);
        return;
      }

      // Slide the current word up and out, swap, slide the next one in.
      Animated.timing(slide, {
        toValue: -1,
        duration: 220,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(() => {
        setIndex((i) => (i + 1) % hints.length);
        slide.setValue(1);
        Animated.timing(slide, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      });
    }, HINT_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [hints.length, reduceMotion, slide]);

  const wordStyle = {
    opacity: slide.interpolate({
      inputRange: [-1, 0, 1],
      outputRange: [0, 1, 0],
    }),
    transform: [
      {
        translateY: slide.interpolate({
          inputRange: [-1, 1],
          outputRange: [-HINT_SLIDE, HINT_SLIDE],
        }),
      },
    ],
  };

  return (
    <View style={styles.hint} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Text style={[styles.hintText, { color }]} numberOfLines={1}>
        Search{' '}
      </Text>
      <View style={styles.hintWordClip}>
        <Animated.Text
          style={[styles.hintText, { color }, wordStyle]}
          numberOfLines={1}
        >
          “{hints[index]}”
        </Animated.Text>
      </View>
    </View>
  );
}

export default function SearchBar({
  onSelectSuggestion,
  placeholder = 'Search a destination or area',
  hints,
}: SearchBarProps) {
  const { colors } = useTheme();
  const [searchText, setSearchText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  // Visual focus ring only; suggestion visibility still uses isFocused.
  const [hasFocus, setHasFocus] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [sessionToken, setSessionToken] = useState(
    () => `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

  useEffect(() => {
    const query = searchText.trim();

    if (!query) {
      setSuggestions([]);
      return;
    }

    const timeout = setTimeout(async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/autocomplete`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            input: query,
            sessiontoken: sessionToken,
          }),
        });

        if (!response.ok) {
          throw new Error(
            `Autocomplete request failed: ${response.status}`
          );
        }

        const data: Suggestion[] = await response.json();
        setSuggestions(data);
      } catch (error) {
        console.error('Autocomplete error:', error);
        setSuggestions([]);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [searchText, sessionToken]);

  const handleSelectSuggestion = (suggestion: Suggestion) => {
    setSearchText(suggestion.description);
    setSuggestions([]);
    setIsFocused(false);

    onSelectSuggestion(suggestion, sessionToken);

    setSessionToken(
      `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
  };

  const handleClear = () => {
    setSearchText('');
    setSuggestions([]);
  };

  const showHints = !!hints && hints.length > 0 && searchText.length === 0;

  const showSuggestions =
    isFocused &&
    searchText.trim().length > 0 &&
    suggestions.length > 0;

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.inputContainer,
          {
            backgroundColor: colors.surface,
            borderColor: hasFocus ? colors.primary : colors.border,
          },
          hasFocus && styles.inputContainerFocused,
        ]}
      >
        <Ionicons
          name="search"
          size={size.iconMedium}
          color={colors.text}
        />

        <View style={styles.inputWrap}>
          {showHints && (
            <RotatingHint hints={hints} color={colors.textSecondary} />
          )}
          <TextInput
            style={[styles.input, { color: colors.text }]}
            placeholder={showHints ? '' : placeholder}
            placeholderTextColor={colors.textSecondary}
            value={searchText}
            onChangeText={setSearchText}
            onFocus={() => {
              setIsFocused(true);
              setHasFocus(true);
            }}
            onBlur={() => setHasFocus(false)}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search a destination"
          />
        </View>

        {searchText.length > 0 && (
          <Pressable
            onPress={handleClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={styles.clearButton}
          >
            <Ionicons
              name="close-circle"
              size={size.iconMedium}
              color={colors.textSecondary}
            />
          </Pressable>
        )}
      </View>

      {showSuggestions && (
        <View
          style={[
            styles.dropdown,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <FlatList
            data={suggestions}
            keyExtractor={(item) => item.google_place_id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => (
              <Pressable
                style={({ pressed }) => [
                  styles.suggestionItem,
                  {
                    borderBottomColor: colors.border,
                    borderBottomWidth:
                      index === suggestions.length - 1
                        ? 0
                        : StyleSheet.hairlineWidth,
                    backgroundColor: pressed
                      ? colors.surfaceMuted
                      : colors.surface,
                  },
                ]}
                onPress={() => handleSelectSuggestion(item)}
                accessibilityRole="button"
                accessibilityLabel={`Select ${item.description}`}
              >
                <Ionicons
                  name="location-outline"
                  size={size.iconSmall + 2}
                  color={colors.textSecondary}
                />
                <Text
                  style={[
                    styles.suggestionName,
                    { color: colors.text },
                  ]}
                  numberOfLines={2}
                >
                  {item.description}
                </Text>
              </Pressable>
            )}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    zIndex: 10,
  },
  inputContainer: {
    minHeight: 52,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    ...shadow.sm,
  },
  inputContainerFocused: {
    borderWidth: 1.5,
  },
  inputWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  input: {
    minWidth: 0,
    paddingVertical: spacing.sm,
    // Android adds side padding by default; zero it so typed text lines
    // up with the rotating hint.
    paddingHorizontal: 0,
    fontSize: typography.body,
  },
  hint: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
  },
  hintWordClip: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
  },
  hintText: {
    fontSize: typography.body,
    lineHeight: 22,
  },
  clearButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdown: {
    marginTop: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    maxHeight: 240,
    overflow: 'hidden',
    ...shadow.md,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  suggestionName: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: fontWeight.medium,
  },
});
