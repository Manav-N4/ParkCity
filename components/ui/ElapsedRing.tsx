
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line } from 'react-native-svg';

import { useTheme } from '../../contexts/ThemeContext';
import { fontWeight, letterSpacing } from '../../constants/tokens';
import {
  describeElapsed,
  formatElapsed,
  useElapsedSeconds,
} from '../../hooks/useElapsedSeconds';

type Props = {
  // ISO timestamp the session started at. Never modified here.
  startedAt: string | null | undefined;
  size?: number;
  strokeWidth?: number;
  label?: string;
};

const SECONDS_PER_HOUR = 3600;
const TICKS = Array.from({ length: 60 }, (_, i) => i);

/**
 * Elapsed-time display for an active parking session, drawn like a watch
 * dial: minute ticks inside an hourly progress arc with a knob at its tip.
 * The arc is a visual hourly lap; the centre time is the real duration.
 */
export default function ElapsedRing({
  startedAt,
  size = 200,
  strokeWidth = 10,
  label = 'PARKING DURATION',
}: Props) {
  const { colors } = useTheme();
  const elapsed = useElapsedSeconds(startedAt);

  const isValid = elapsed !== null;
  const elapsedSeconds = elapsed ?? 0;

  const lapProgress =
    (elapsedSeconds % SECONDS_PER_HOUR) / SECONDS_PER_HOUR;

  // After the first hour the track stays softly green, so the next lap
  // continues on a filled ring instead of appearing to reset.
  const hasCompletedHour = elapsedSeconds >= SECONDS_PER_HOUR;

  const center = size / 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - lapProgress);

  // Dial ticks sit just inside the arc.
  const tickOuter = radius - strokeWidth / 2 - 8;
  const minorLength = 4;
  const majorLength = 9;

  // Knob at the tip of the arc (0 rad = 12 o'clock).
  const tipAngle = lapProgress * 2 * Math.PI - Math.PI / 2;
  const knobX = center + radius * Math.cos(tipAngle);
  const knobY = center + radius * Math.sin(tipAngle);

  const timeFontSize = Math.round(size * 0.2);

  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityLabel={
        isValid
          ? `Parking duration ${describeElapsed(elapsedSeconds)}`
          : 'Parking duration unavailable'
      }
    >
      <Svg width={size} height={size}>
        {/* Soft inner face */}
        <Circle
          cx={center}
          cy={center}
          r={tickOuter + 2}
          fill={colors.background}
        />

        {/* Minute ticks; every fifth is a longer hour-mark */}
        <G>
          {TICKS.map((i) => {
            const major = i % 5 === 0;
            const angle = (i / 60) * 2 * Math.PI - Math.PI / 2;
            const inner = tickOuter - (major ? majorLength : minorLength);
            const passed = isValid && i / 60 < lapProgress;

            return (
              <Line
                key={i}
                x1={center + tickOuter * Math.cos(angle)}
                y1={center + tickOuter * Math.sin(angle)}
                x2={center + inner * Math.cos(angle)}
                y2={center + inner * Math.sin(angle)}
                stroke={
                  passed
                    ? colors.primary
                    : major
                      ? colors.borderStrong
                      : colors.border
                }
                strokeWidth={major ? 2 : 1.25}
                strokeLinecap="round"
              />
            );
          })}
        </G>

        {/* Track */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={hasCompletedHour ? colors.primarySoft : colors.surfaceMuted}
          strokeWidth={strokeWidth}
          fill="none"
        />

        {/* Hourly progress arc */}
        {isValid && lapProgress > 0 && (
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={colors.primary}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            fill="none"
            transform={`rotate(-90 ${center} ${center})`}
          />
        )}

        {/* Knob at the tip */}
        {isValid && (
          <Circle
            cx={knobX}
            cy={knobY}
            r={strokeWidth / 2 + 3}
            fill={colors.surface}
            stroke={colors.primary}
            strokeWidth={3}
          />
        )}
      </Svg>

      <View style={styles.centre} pointerEvents="none">
        <Text
          style={[
            styles.time,
            {
              color: colors.text,
              fontSize: timeFontSize,
              lineHeight: Math.round(timeFontSize * 1.15),
            },
          ]}
        >
          {isValid ? formatElapsed(elapsedSeconds) : '--:--'}
        </Text>

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {isValid ? label : 'Duration unavailable'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  time: {
    fontWeight: fontWeight.bold,
    letterSpacing: letterSpacing.tight,
    fontVariant: ['tabular-nums'],
  },
  label: {
    marginTop: 4,
    fontSize: 10.5,
    fontWeight: fontWeight.semibold,
    letterSpacing: letterSpacing.overline,
  },
});
