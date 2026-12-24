import { AppRegistry } from 'react-native';
import { App } from './App';

// The same two lines a phone app uses; on the web, runApplication mounts into #root.
AppRegistry.registerComponent('NativeNotes', () => App);
AppRegistry.runApplication('NativeNotes', { rootTag: document.getElementById('root') });
