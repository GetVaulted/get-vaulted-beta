import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addVaultCard,
  fetchVaultSegments,
  scanCardPhoto,
  type ScanDetection,
  type VaultSegment,
} from '../../api/vaultRepository';
import { useAuth } from '../../auth/AuthContext';
import { PlatformFlowHeader } from '../../components/platform/PlatformFlowHeader';
import type { RootStackParamList } from '../../navigation/types';
import { colors, radii, spacing } from '../../theme';
import { money } from './vaultFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'VaultScan'>;

// Remembered for the life of the app so a run of scans stays in one category.
let lastSegmentKey: string | null = null;

function segKey(s: VaultSegment): string {
  return s.shortname ?? s.name;
}

async function shrink(uri: string): Promise<string> {
  try {
    const out = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1400 } }], {
      compress: 0.8,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return out.uri;
  } catch {
    return uri;
  }
}

export function VaultScanScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const token = session?.access_token ?? '';

  const [segments, setSegments] = useState<VaultSegment[]>([]);
  const [segment, setSegment] = useState<string | null>(lastSegmentKey);
  const [busy, setBusy] = useState<'scan' | 'add' | null>(null);
  const [detections, setDetections] = useState<ScanDetection[] | null>(null);
  const [picked, setPicked] = useState(0);
  const [parallelId, setParallelId] = useState<string | null>(null);
  const [gradeCompany, setGradeCompany] = useState('');
  const [gradeValue, setGradeValue] = useState('');
  const [qty, setQty] = useState(1);
  const [paid, setPaid] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [scansLeft, setScansLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!token) return;
    void fetchVaultSegments(token)
      .then((r) => {
        setSegments(r.segments);
        setSegment((cur) => {
          if (cur && r.segments.some((s) => segKey(s) === cur)) return cur;
          const base = r.segments.find((s) => /baseball/i.test(s.name));
          return base ? segKey(base) : r.segments[0] ? segKey(r.segments[0]) : null;
        });
      })
      .catch(() => {});
  }, [token]);

  const current = detections?.[picked] ?? null;

  const loadDetection = (d: ScanDetection) => {
    setParallelId(null);
    setGradeCompany(d.grading?.company ?? '');
    setGradeValue(d.grading?.grade ?? '');
    setQty(1);
    setPaid('');
  };

  const runScan = async (source: 'camera' | 'library') => {
    if (!token || busy) return;
    if (!segment) {
      Alert.alert('Pick a category', 'Choose what kind of card you are scanning first.');
      return;
    }
    const perm =
      source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', source === 'camera' ? 'Allow camera access to scan cards.' : 'Allow photo access to pick a card photo.');
      return;
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (result.canceled || !result.assets?.[0]?.uri) return;

    setBusy('scan');
    setBanner(null);
    try {
      lastSegmentKey = segment;
      const uri = await shrink(result.assets[0].uri);
      const res = await scanCardPhoto(token, uri, segment);
      setScansLeft(res.scansLeftToday);
      if (res.detections.length === 0) {
        setDetections(null);
        Alert.alert('No match', 'We could not recognise that card. Try a flat, well-lit photo with the whole card in frame, or check the category.');
        return;
      }
      setDetections(res.detections);
      setPicked(0);
      loadDetection(res.detections[0]);
    } catch (e) {
      Alert.alert('Scan failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (!current?.cardsightCardId || !current.name || busy) return;
    const price = paid.trim() ? Number(paid.replace(/[$,]/g, '')) : null;
    if (price != null && (!Number.isFinite(price) || price < 0)) {
      Alert.alert('Check the price', 'Enter what you paid as a number, or leave it blank.');
      return;
    }
    const parallel = current.parallels.find((p) => p.id === parallelId) ?? null;
    setBusy('add');
    try {
      const res = await addVaultCard(token, {
        cardsightCardId: current.cardsightCardId,
        name: current.name,
        setName: current.setName,
        releaseName: current.releaseName,
        year: current.year,
        manufacturer: current.manufacturer,
        cardNumber: current.number,
        parallelId: parallel?.id ?? null,
        parallelName: parallel?.name ?? null,
        gradeCompany: gradeCompany.trim() || null,
        gradeValue: gradeCompany.trim() ? gradeValue.trim() || null : null,
        quantity: qty,
        purchasePriceUsd: price,
        confidence: current.confidence,
      });
      const v = res.card.valueUsd;
      setBanner(`${res.merged ? 'Updated' : 'Added'} ${res.card.name}${v != null ? ` · ${money(v, v < 100 ? 2 : 0)}` : ''}`);
      setDetections(null);
    } catch (e) {
      Alert.alert('Could not add', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <PlatformFlowHeader title="Scan a card" subtitle="Photo in, price out" onBack={() => navigation.goBack()} />

        <Text style={styles.label}>Category</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {segments.map((s) => {
            const on = segKey(s) === segment;
            return (
              <Pressable key={s.id} onPress={() => setSegment(segKey(s))} style={[styles.chip, on && styles.chipOn]}>
                <Text style={[styles.chipTxt, on && styles.chipTxtOn]}>{s.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {banner ? (
          <View style={styles.banner}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Text style={styles.bannerTxt}>{banner}</Text>
          </View>
        ) : null}

        {!detections ? (
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
              onPress={() => void runScan('camera')}
              disabled={busy != null}
            >
              {busy === 'scan' ? <ActivityIndicator color="#0a0a0a" /> : <Ionicons name="camera" size={20} color="#0a0a0a" />}
              <Text style={styles.primaryTxt}>{busy === 'scan' ? 'Reading card…' : 'Take a photo'}</Text>
            </Pressable>
            <Pressable style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} onPress={() => void runScan('library')} disabled={busy != null}>
              <Ionicons name="images-outline" size={18} color={colors.gold} />
              <Text style={styles.secondaryTxt}>Choose from photos</Text>
            </Pressable>
            <Text style={styles.tip}>Lay the card flat in good light with all four corners in frame. Graded slabs work too.</Text>
            {scansLeft != null ? <Text style={styles.tip}>{scansLeft} scans left today.</Text> : null}
          </View>
        ) : (
          <View>
            {detections.length > 1 ? (
              <>
                <Text style={styles.label}>Best matches</Text>
                {detections.map((d, i) => (
                  <Pressable
                    key={`${d.cardsightCardId}-${i}`}
                    style={[styles.match, i === picked && styles.matchOn]}
                    onPress={() => {
                      setPicked(i);
                      loadDetection(d);
                    }}
                  >
                    <Text style={styles.matchName} numberOfLines={2}>
                      {d.name}
                    </Text>
                    <Text style={styles.matchSub} numberOfLines={1}>
                      {[d.year, d.releaseName ?? d.setName, d.number ? `#${d.number}` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </Pressable>
                ))}
              </>
            ) : null}

            {current ? (
              <View style={styles.confirm}>
                <Text style={styles.confirmName}>{current.name}</Text>
                <Text style={styles.matchSub}>
                  {[current.year, current.manufacturer, current.releaseName ?? current.setName, current.number ? `#${current.number}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text style={[styles.conf, current.confidence === 'Low' && styles.confLow]}>
                  {current.confidence} confidence{current.confidence === 'Low' ? ' — double-check this is your card' : ''}
                </Text>

                {current.parallels.length > 0 ? (
                  <>
                    <Text style={styles.label}>Parallel / variant</Text>
                    <View style={styles.wrapRow}>
                      <Pressable onPress={() => setParallelId(null)} style={[styles.chip, parallelId == null && styles.chipOn]}>
                        <Text style={[styles.chipTxt, parallelId == null && styles.chipTxtOn]}>Base</Text>
                      </Pressable>
                      {current.parallels.map((p) => (
                        <Pressable key={p.id} onPress={() => setParallelId(p.id)} style={[styles.chip, parallelId === p.id && styles.chipOn]}>
                          <Text style={[styles.chipTxt, parallelId === p.id && styles.chipTxtOn]}>
                            {p.name}
                            {p.numberedTo ? ` /${p.numberedTo}` : ''}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : null}

                <Text style={styles.label}>Graded? (leave blank for raw)</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    id="vault-grade-company"
                    style={[styles.input, styles.flex]}
                    value={gradeCompany}
                    onChangeText={setGradeCompany}
                    placeholder="PSA, BGS, SGC…"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="characters"
                  />
                  <TextInput
                    id="vault-grade-value"
                    style={[styles.input, styles.gradeInput]}
                    value={gradeValue}
                    onChangeText={setGradeValue}
                    placeholder="10"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <Text style={styles.label}>What you paid each (optional)</Text>
                <TextInput
                  id="vault-paid"
                  style={styles.input}
                  value={paid}
                  onChangeText={setPaid}
                  placeholder="$0.00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />

                <Text style={styles.label}>Quantity</Text>
                <View style={styles.qtyRow}>
                  <Pressable style={styles.qtyBtn} onPress={() => setQty((q) => Math.max(1, q - 1))}>
                    <Ionicons name="remove" size={18} color={colors.textPrimary} />
                  </Pressable>
                  <Text style={styles.qty}>{qty}</Text>
                  <Pressable style={styles.qtyBtn} onPress={() => setQty((q) => Math.min(999, q + 1))}>
                    <Ionicons name="add" size={18} color={colors.textPrimary} />
                  </Pressable>
                </View>

                <Pressable style={({ pressed }) => [styles.primary, pressed && styles.pressed]} onPress={() => void add()} disabled={busy != null}>
                  {busy === 'add' ? <ActivityIndicator color="#0a0a0a" /> : <Ionicons name="add-circle" size={20} color="#0a0a0a" />}
                  <Text style={styles.primaryTxt}>{busy === 'add' ? 'Adding & pricing…' : 'Add to My Vault'}</Text>
                </Pressable>
                <Pressable style={styles.link} onPress={() => setDetections(null)} disabled={busy != null}>
                  <Text style={styles.linkTxt}>Not it — scan again</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}

        {banner && !detections ? (
          <Pressable style={styles.link} onPress={() => navigation.goBack()}>
            <Text style={styles.linkTxt}>Done — back to My Vault</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: spacing.md, marginBottom: spacing.sm },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipTxt: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTxtOn: { color: '#0a0a0a' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, padding: spacing.md, borderRadius: radii.md, backgroundColor: 'rgba(52,199,89,0.12)' },
  bannerTxt: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', flex: 1 },
  actions: { marginTop: spacing.lg, gap: spacing.md },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.gold, borderRadius: radii.pill, paddingVertical: 15, marginTop: spacing.lg },
  primaryTxt: { color: '#0a0a0a', fontWeight: '900', fontSize: 15 },
  secondary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radii.pill, paddingVertical: 13, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  secondaryTxt: { color: colors.gold, fontWeight: '800', fontSize: 14 },
  tip: { color: colors.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  match: { padding: spacing.md, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: spacing.sm },
  matchOn: { borderColor: colors.gold },
  matchName: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  matchSub: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  confirm: { marginTop: spacing.md, padding: spacing.lg, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  confirmName: { color: colors.textPrimary, fontSize: 18, fontWeight: '900' },
  conf: { color: colors.success, fontSize: 12, fontWeight: '700', marginTop: spacing.sm },
  confLow: { color: colors.live },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  input: { color: colors.textPrimary, backgroundColor: colors.surfaceElevated, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: 15, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  gradeInput: { width: 84 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  qtyBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceElevated, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  qty: { color: colors.textPrimary, fontSize: 18, fontWeight: '800', minWidth: 28, textAlign: 'center' },
  link: { alignItems: 'center', paddingVertical: spacing.md },
  linkTxt: { color: colors.gold, fontSize: 14, fontWeight: '700' },
});
