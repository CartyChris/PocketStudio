import { useState } from 'react';
import { FlatList, Platform, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';

interface Note { id: number; text: string; done: boolean }

// Everything here is plain React Native. Change the styles, add a screen, or swap FlatList for ScrollView.
export function App() {
  const [notes, setNotes] = useState<Note[]>([
    { id: 1, text: 'Tap a note to cross it off', done: false },
    { id: 2, text: 'This runs as real React Native code', done: true }
  ]);
  const [draft, setDraft] = useState('');
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    setNotes((n) => [{ id: Date.now(), text, done: false }, ...n]);
    setDraft('');
  };
  const left = notes.filter((n) => !n.done).length;
  return (
    <SafeAreaView style={s.screen}>
      <Text style={s.title}>Native Notes</Text>
      <Text style={s.sub}>{left} to do · running on {Platform.OS}</Text>
      <View style={s.row}>
        <TextInput
          style={s.input}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder="Add a note"
          placeholderTextColor="#6b7280"
          accessibilityLabel="New note"
        />
        <Pressable style={({ pressed }) => [s.add, pressed && s.pressed]} onPress={add} accessibilityRole="button">
          <Text style={s.addText}>Add</Text>
        </Pressable>
      </View>
      <FlatList
        data={notes}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={{ gap: 8, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <Pressable
            style={s.note}
            onPress={() => setNotes((all) => all.map((n) => (n.id === item.id ? { ...n, done: !n.done } : n)))}
            accessibilityRole="checkbox"
            aria-checked={item.done}
          >
            <View style={[s.box, item.done && s.boxOn]}>{item.done ? <Text style={s.tick}>✓</Text> : null}</View>
            <Text style={[s.noteText, item.done && s.noteDone]}>{item.text}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, padding: 18, backgroundColor: '#0f172a', maxWidth: 560, width: '100%', alignSelf: 'center' },
  title: { color: '#f8fafc', fontSize: 28, fontWeight: '800' },
  sub: { color: '#cbd5e1', fontSize: 14, marginTop: 2, marginBottom: 14 },
  row: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  input: { flex: 1, minHeight: 48, color: '#f8fafc', backgroundColor: '#1e293b', borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  add: { minHeight: 48, paddingHorizontal: 20, borderRadius: 12, backgroundColor: '#38bdf8', alignItems: 'center', justifyContent: 'center' },
  addText: { color: '#04202e', fontWeight: '800', fontSize: 16 },
  pressed: { opacity: 0.8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 12, backgroundColor: '#1e293b', borderRadius: 12 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: '#38bdf8', borderColor: '#38bdf8' },
  tick: { color: '#04202e', fontWeight: '900', fontSize: 14 },
  noteText: { color: '#f1f5f9', fontSize: 16, flex: 1 },
  noteDone: { color: '#94a3b8', textDecorationLine: 'line-through' }
});
