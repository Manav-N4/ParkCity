
// Central references to the app's existing image assets.

// Shown on parking spot cards until spots have their own photos.
export const PARKING_PLACEHOLDER_URI =
  'https://images.unsplash.com/photo-1590674899484-d5640e854abe?auto=format&fit=crop&w=1200&q=85';

export const destinationImages = {
  lalbagh: require('../assets/destinations/lalbagh-fixed.jpg'),
  airport: require('../assets/destinations/airport.jpg'),
  vidhanaSoudha: require('../assets/destinations/Vidhana-Soudha.jpg'),
};

// Welcome and sign-in artwork.
export const onboardingImages = {
  welcomeBackground: require('../assets/onboarding/welcome-bg.png'),
  // Edges fade into ONBOARDING_LOGIN_BACKGROUND.
  loginIllustration: require('../assets/onboarding/login-illustration.png'),
  // Transparent version of the full logo (mark, wordmark and tagline).
  logo: require('../assets/onboarding/parkcity-logo.png'),
};

export const ONBOARDING_LOGO_ASPECT_RATIO = 1548 / 928;
export const ONBOARDING_ILLUSTRATION_ASPECT_RATIO = 1354 / 1161;
export const ONBOARDING_WELCOME_ASPECT_RATIO = 852 / 1846;

// Matches the edge colour of the sign-in illustration so it blends in.
export const ONBOARDING_LOGIN_BACKGROUND = '#F9EFE2';
