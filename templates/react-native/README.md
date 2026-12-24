# React Native (web)

`import ... from 'react-native'` is served by **react-native-web**, so View, Text, Pressable, TextInput, FlatList, StyleSheet, Platform and most of the core components run live in Preview.

**Works:** layout (flexbox), styles, hooks, gestures through Pressable, accessibility props.
**Does not:** native modules (camera, Bluetooth, push), Expo SDK modules that need a device, and anything that needs the iOS or Android runtime. To run the app on a real phone use Expo (`npx create-expo-app`) and paste the screens in here to design them first.

Needs network access to load react-native-web from a CDN (esm.sh, or jsDelivr inside a Claude artifact).
