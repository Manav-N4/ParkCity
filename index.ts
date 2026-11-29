import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';

import App from './App';

// Development builds only: show console errors and warnings in the Metro
// terminal, not as pop-ups over the app. Release builds never show them.
LogBox.ignoreAllLogs();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
