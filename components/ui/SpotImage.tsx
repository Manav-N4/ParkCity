
import { useState, type ReactNode } from 'react';
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';

import { PARKING_PLACEHOLDER_URI } from '../../constants/images';
import { useSpotPhoto } from '../../hooks/useSpotPhoto';
import type { SpotPhotoAttribution } from '../../lib/api';

type Props = {
  lookupUrl?: string | null;
  // thumbnail and card: "Google Maps" credit only (tapping opens Parking
  // Details, which shows the full credits). hero: full credits.
  variant: 'thumbnail' | 'card' | 'hero';
  // Only fetch while the image is on screen.
  visible?: boolean;
  style?: StyleProp<ViewStyle>;
  // Hero only: distance of the credits from the bottom edge, so content that
  // overlaps the image (the details sheet) never covers them.
  creditsBottom?: number;
  // Overlays drawn above the image and below the credits.
  children?: ReactNode;
};

// White on this scrim keeps at least 4.5:1 contrast even over a white photo.
const SCRIM = 'rgba(0,0,0,0.6)';

function openLink(uri: string | null) {
  if (!uri || !uri.startsWith('https://')) return;
  Linking.openURL(uri).catch(() => {});
}

function authorName(author: SpotPhotoAttribution) {
  return author.display_name ?? 'Google Maps user';
}

export default function SpotImage({
  lookupUrl,
  variant,
  visible = true,
  style,
  creditsBottom = 8,
  children,
}: Props) {
  const { photo } = useSpotPhoto(
    lookupUrl,
    visible,
    variant === 'hero' ? 800 : 400
  );
  // The Google image failed to render; fall back to the placeholder.
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const showPhoto = !!photo && photo.uri !== failedUri;
  const isHero = variant === 'hero';

  return (
    <View style={[styles.container, style]}>
      <Image
        source={{ uri: PARKING_PLACEHOLDER_URI }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={200}
        cachePolicy="memory-disk"
        accessible={false}
      />

      {showPhoto && (
        // Google photos must not be cached.
        <Image
          source={{ uri: photo.uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={250}
          cachePolicy="none"
          onError={() => setFailedUri(photo.uri)}
          accessible={false}
        />
      )}

      {children}

      {showPhoto && !isHero && (
        <View
          style={[
            styles.mapsCredit,
            variant === 'thumbnail' && styles.mapsCreditSmall,
          ]}
          pointerEvents="none"
        >
          <Text style={styles.creditText} numberOfLines={1}>
            Google Maps
          </Text>
        </View>
      )}

      {showPhoto && isHero && (
        <View style={[styles.heroCredits, { bottom: creditsBottom }]}>
          <Text style={styles.creditText} numberOfLines={1}>
            Google Maps
          </Text>

          {photo.attributions.length > 0 && (
            <Text style={styles.creditText}>
              {'Photo: '}
              {photo.attributions.map((author, index) => (
                <Text
                  key={`${author.display_name ?? 'author'}-${index}`}
                  style={author.uri ? styles.creditLink : undefined}
                  onPress={author.uri ? () => openLink(author.uri) : undefined}
                  accessibilityRole={author.uri ? 'link' : undefined}
                >
                  {index > 0 ? ', ' : ''}
                  {authorName(author)}
                </Text>
              ))}
            </Text>
          )}

          {!!photo.google_maps_uri && (
            <Pressable
              onPress={() => openLink(photo.google_maps_uri)}
              hitSlop={6}
              accessibilityRole="link"
              accessibilityLabel="View on Google Maps"
            >
              <Text style={[styles.creditText, styles.creditLink]}>
                View on Google Maps
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  mapsCredit: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: SCRIM,
  },
  mapsCreditSmall: {
    left: 6,
    bottom: 6,
  },
  heroCredits: {
    position: 'absolute',
    left: 12,
    maxWidth: '80%',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: SCRIM,
  },
  // Google's attribution rules: 12–16sp, normal weight, one line, untranslated.
  creditText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
  },
  creditLink: {
    textDecorationLine: 'underline',
  },
});
