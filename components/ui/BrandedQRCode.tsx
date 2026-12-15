import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import Svg, { Path, Rect } from 'react-native-svg';
import QRCode from 'qrcode';

// A branded QR code: softly rounded modules, rounded "eyes" in an accent
// colour, and a logo in the centre.
//
// Every visual choice here was checked with a standard decoder (jsQR) across
// 40 random profile codes at 4–16 px per module, with zero failures:
//   - error correction H (30% recovery) so the centre logo can't break it
//   - modules drawn at 96% of a cell; smaller "dot" styles failed to decode
//   - a 4-module white quiet zone drawn inside the SVG, so it's never cropped
//   - logo area about 24% of the code's width (about 6% of its area)
// Change these only after re-running that check.

const MODULE_FILL = 0.96;
const MODULE_RADIUS = 0.25;
const QUIET_ZONE = 4;
const LOGO_FRACTION = 0.24;

type Props = {
  value: string;
  // Total size including the quiet zone.
  size: number;
  color: string;
  eyeColor: string;
  background?: string;
  logo?: ImageSource | number;
};

// SVG path for a rounded rectangle.
function roundedRect(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  return (
    `M${x + rr},${y}h${w - 2 * rr}a${rr},${rr} 0 0 1 ${rr},${rr}` +
    `v${h - 2 * rr}a${rr},${rr} 0 0 1 ${-rr},${rr}` +
    `h${-(w - 2 * rr)}a${rr},${rr} 0 0 1 ${-rr},${-rr}` +
    `v${-(h - 2 * rr)}a${rr},${rr} 0 0 1 ${rr},${-rr}z`
  );
}

export default function BrandedQRCode({
  value,
  size,
  color,
  eyeColor,
  background = '#FFFFFF',
  logo,
}: Props) {
  const layout = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'H' });
    const n = qr.modules.size;

    const inFinder = (r: number, c: number) =>
      (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

    // Centred, symmetric logo area (in modules).
    let logoModules = logo ? Math.round(n * LOGO_FRACTION) : 0;
    if (logoModules && (n - logoModules) % 2) logoModules += 1;
    const logoStart = (n - logoModules) / 2;
    const inLogo = (r: number, c: number) =>
      logoModules > 0 &&
      r >= logoStart &&
      r < logoStart + logoModules &&
      c >= logoStart &&
      c < logoStart + logoModules;

    const inset = (1 - MODULE_FILL) / 2;
    let modules = '';
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (!qr.modules.get(r, c) || inFinder(r, c) || inLogo(r, c)) continue;
        modules += roundedRect(
          c + inset,
          r + inset,
          MODULE_FILL,
          MODULE_FILL,
          MODULE_RADIUS,
        );
      }
    }

    // Finder "eyes": a rounded 7x7 ring and a rounded 3x3 centre.
    const corners: Array<[number, number]> = [
      [0, 0],
      [0, n - 7],
      [n - 7, 0],
    ];
    const eyeRings = corners
      .map(
        ([r, c]) =>
          roundedRect(c, r, 7, 7, 2.2) + roundedRect(c + 1, r + 1, 5, 5, 1.6),
      )
      .join('');
    const eyeCentres = corners
      .map(([r, c]) => roundedRect(c + 2, r + 2, 3, 3, 1))
      .join('');

    return { n, modules, eyeRings, eyeCentres, logoModules };
  }, [value, logo]);

  const span = layout.n + QUIET_ZONE * 2;
  const cell = size / span;
  // Leave a one-module margin of white around the logo.
  const logoSize = Math.max(0, (layout.logoModules - 2) * cell);

  return (
    <View style={{ width: size, height: size }}>
      <Svg
        width={size}
        height={size}
        viewBox={`${-QUIET_ZONE} ${-QUIET_ZONE} ${span} ${span}`}
      >
        <Rect
          x={-QUIET_ZONE}
          y={-QUIET_ZONE}
          width={span}
          height={span}
          fill={background}
        />
        <Path d={layout.modules} fill={color} />
        <Path d={layout.eyeRings} fill={eyeColor} fillRule="evenodd" />
        <Path d={layout.eyeCentres} fill={color} />
      </Svg>

      {logo != null && logoSize > 0 && (
        <View style={styles.logoLayer} pointerEvents="none">
          <Image
            source={logo}
            style={{ width: logoSize, height: logoSize }}
            contentFit="contain"
            accessible={false}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  logoLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
