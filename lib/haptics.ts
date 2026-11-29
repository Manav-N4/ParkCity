// Small vibrations at key moments. One place to tune or turn them off.
// Failures are ignored: haptics are a nice-to-have, never a blocker (for
// example on a build made before expo-haptics was added).

import * as Haptics from 'expo-haptics';

function run(effect: () => Promise<void>) {
  try {
    effect().catch(() => {});
  } catch {
    // Native module missing in this build.
  }
}

export const haptics = {
  // A light tap, e.g. saving a spot.
  light: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  // A firmer tap, e.g. completing the welcome slider.
  medium: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  // A tick while picking from a set, e.g. star ratings.
  selection: () => run(() => Haptics.selectionAsync()),
  // Something finished successfully, e.g. check-in.
  success: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  // Something needs fixing, e.g. a form step with errors.
  error: () =>
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
