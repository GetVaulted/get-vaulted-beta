import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchSurpriseSetForHost, saveSurpriseSetItems } from '../../../api/liveRoomControlRepository';
import { colors, radii, spacing, vaultColors } from '../../../theme';
import { useKeyboardInset } from '../../wallet/walletSheetKeyboard';
import {
  SURPRISE_SET_MAX_UNITS,
  formatOddsPercent,
  validateSurpriseSetItems,
} from '../../../../../shared/surprise-set';

type Row = { id: string; name: string; quantity: string; msrp: string; weight: string; drawn: number };

const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * Edit what is still in a live Surprise Set. Units already drawn are locked: an item's quantity can't go
 * below what was drawn, and a drawn item can't be removed or renamed. Buyers see updated odds right away.
 */
export function EditSurpriseSetModal({
  item,
  accessToken,
  roomId,
  onClose,
  onSaved,
}: {
  item: { id: string; title: string } | null;
  accessToken: string;
  roomId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unitPrice, setUnitPrice] = useState<number | null>(null);
  const [payingNow, setPayingNow] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const itemId = item?.id ?? null;

  useEffect(() => {
    if (!itemId) {
      setRows(null);
      return;
    }
    let cancelled = false;
    setRows(null);
    setLoadError(null);
    setSaveError(null);
    fetchSurpriseSetForHost({ accessToken, roomId, itemId })
      .then((set) => {
        if (cancelled) return;
        setUnitPrice(set.unitPriceUsd);
        setPayingNow(set.payingNow);
        setRows(
          set.items.map((i) => ({
            id: newId(),
            name: i.name,
            quantity: String(i.quantity),
            msrp: String(i.msrpUsd),
            weight: i.weightOz != null ? String(i.weightOz) : '',
            drawn: i.drawn,
          })),
        );
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Could not load the set.');
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, accessToken, roomId]);

  const items = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => r.name.trim())
        .map((r) => ({
          name: r.name,
          quantity: r.quantity.trim() === '' ? Number.NaN : Number(r.quantity),
          msrpUsd: r.msrp.trim() === '' ? Number.NaN : Number(r.msrp),
          ...(r.weight.trim() === '' ? {} : { weightOz: Number(r.weight) }),
        })),
    [rows],
  );
  const check = useMemo(() => validateSurpriseSetItems(items, item?.title, unitPrice), [items, item?.title, unitPrice]);
  const belowDrawn = (rows ?? []).find((r) => r.name.trim() && Number(r.quantity) < r.drawn);
  const problem = belowDrawn
    ? `“${belowDrawn.name}” has already been drawn ${belowDrawn.drawn} time${belowDrawn.drawn === 1 ? '' : 's'}. Its quantity can’t go below ${belowDrawn.drawn}.`
    : !check.ok
      ? check.message
      : null;

  const update = (id: string, patch: Partial<Row>) =>
    setRows((cur) => (cur ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const save = async () => {
    if (!itemId || problem || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveSurpriseSetItems({ accessToken, roomId, itemId, items });
      onSaved();
      onClose();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not update the set.');
    } finally {
      setSaving(false);
    }
  };

  const totalDrawn = (rows ?? []).reduce((n, r) => n + r.drawn, 0);
  const totalUnits = (rows ?? []).reduce(
    (n, r) => (r.name.trim() && Number(r.quantity) > 0 ? n + Math.floor(Number(r.quantity)) : n),
    0,
  );

  return (
    <Modal visible={item != null} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={() => Keyboard.dismiss()} accessibilityLabel="Dismiss keyboard" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + keyboardInset }]}>
          <View style={styles.sheetHeader}>
            <View style={styles.handle} />
            <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent}>
            <Text style={styles.title}>Edit items in this set</Text>
            <Text style={styles.sub}>
              Change what’s still in the set. Items already drawn are locked, and buyers see the new odds right away.
            </Text>

            {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
            {!rows && !loadError ? <ActivityIndicator color={vaultColors.gold} style={{ marginVertical: spacing.md }} /> : null}

            {rows ? (
              <>
                <View style={styles.counts}>
                  <Text style={styles.countTxt}>
                    {totalDrawn} drawn · {Math.max(0, totalUnits - totalDrawn)} left
                  </Text>
                  <Text style={styles.countTxt}>
                    {totalUnits} / {SURPRISE_SET_MAX_UNITS} units
                  </Text>
                </View>
                {rows.map((r, i) => (
                  <View key={r.id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <TextInput
                        style={[styles.input, styles.nameInput, r.drawn > 0 && styles.locked]}
                        value={r.name}
                        onChangeText={(v) => update(r.id, { name: v })}
                        editable={r.drawn === 0}
                        placeholder="Item name"
                        placeholderTextColor="rgba(255,255,255,0.35)"
                        maxLength={48}
                        accessibilityLabel={`Item ${i + 1} name`}
                      />
                      <Pressable
                        onPress={() => setRows((cur) => (cur ?? []).filter((x) => x.id !== r.id))}
                        disabled={r.drawn > 0 || rows.length <= 2}
                        hitSlop={8}
                        style={(r.drawn > 0 || rows.length <= 2) && styles.disabled}
                        accessibilityLabel={`Remove item ${i + 1}`}
                      >
                        <Ionicons name="trash-outline" size={20} color="#FF6B6B" />
                      </Pressable>
                    </View>
                    <View style={styles.fieldRow}>
                      <View style={styles.field}>
                        <Text style={styles.fieldLbl}>Qty</Text>
                        <TextInput
                          style={styles.input}
                          value={r.quantity}
                          onChangeText={(v) => update(r.id, { quantity: v.replace(/[^\d]/g, '') })}
                          keyboardType="number-pad"
                          accessibilityLabel={`Item ${i + 1} quantity`}
                        />
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLbl}>Retail $</Text>
                        <TextInput
                          style={styles.input}
                          value={r.msrp}
                          onChangeText={(v) => update(r.id, { msrp: v.replace(/[^\d.]/g, '') })}
                          keyboardType="decimal-pad"
                          accessibilityLabel={`Item ${i + 1} retail price`}
                        />
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLbl}>Oz each</Text>
                        <TextInput
                          style={styles.input}
                          value={r.weight}
                          onChangeText={(v) => update(r.id, { weight: v.replace(/[^\d.]/g, '') })}
                          keyboardType="decimal-pad"
                          placeholder="oz"
                          placeholderTextColor="rgba(255,255,255,0.35)"
                          accessibilityLabel={`Item ${i + 1} shipping weight in ounces`}
                        />
                      </View>
                    </View>
                    {r.drawn > 0 ? (
                      <Text style={styles.drawnNote}>
                        {r.drawn} already drawn · quantity can’t go below {r.drawn}
                      </Text>
                    ) : null}
                  </View>
                ))}
                <Pressable
                  style={styles.addBtn}
                  onPress={() =>
                    setRows((cur) => [...(cur ?? []), { id: newId(), name: '', quantity: '1', msrp: '', weight: '', drawn: 0 }])
                  }
                >
                  <Text style={styles.addBtnTxt}>+ Add item</Text>
                </Pressable>

                {payingNow > 0 ? (
                  <Text style={styles.warn}>
                    {payingNow} buyer{payingNow === 1 ? ' is' : 's are'} paying for a spin right now. Keep at least that many units in the set.
                  </Text>
                ) : null}
                {problem ? (
                  <Text style={styles.error}>{problem}</Text>
                ) : check.ok ? (
                  <Text style={styles.ok}>
                    Looks good — {check.totalUnits} units, and the top item has a {formatOddsPercent(check.topItemOdds)} chance to be drawn.
                  </Text>
                ) : null}
                {saveError ? <Text style={styles.error}>{saveError}</Text> : null}

                <Pressable
                  style={[styles.primary, (Boolean(problem) || saving) && styles.primaryOff]}
                  onPress={() => void save()}
                  disabled={Boolean(problem) || saving}
                >
                  <Text style={styles.primaryTxt}>{saving ? 'Saving…' : 'Save changes'}</Text>
                </Pressable>
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.65)' },
  sheet: {
    backgroundColor: '#0c0c0e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(203,163,92,0.3)',
    maxHeight: Platform.OS === 'ios' ? '90%' : '94%',
  },
  sheetHeader: { alignItems: 'center', paddingTop: spacing.sm },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: spacing.xs },
  closeBtn: { position: 'absolute', right: spacing.md, top: spacing.sm, padding: 4 },
  scrollContent: { padding: spacing.md, paddingTop: spacing.xs, gap: spacing.sm },
  title: { fontSize: 18, fontWeight: '900', color: colors.textPrimary },
  sub: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  counts: { flexDirection: 'row', justifyContent: 'space-between' },
  countTxt: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  card: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fieldRow: { flexDirection: 'row', gap: spacing.sm },
  field: { flex: 1, gap: 2 },
  fieldLbl: { fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    color: colors.textPrimary,
    fontSize: 15,
    backgroundColor: '#0a0a0c',
  },
  nameInput: { flex: 1 },
  locked: { opacity: 0.6 },
  disabled: { opacity: 0.3 },
  drawnNote: { fontSize: 11, color: colors.textMuted },
  addBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  addBtnTxt: { color: colors.textPrimary, fontWeight: '800', fontSize: 13 },
  warn: { fontSize: 12, color: '#fcd34d', lineHeight: 17 },
  error: { fontSize: 12, color: '#fca5a5', lineHeight: 17 },
  ok: { fontSize: 12, color: '#6ee7b7', lineHeight: 17 },
  primary: {
    marginTop: spacing.sm,
    paddingVertical: 14,
    borderRadius: 10,
    backgroundColor: vaultColors.gold,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  primaryOff: { opacity: 0.5 },
  primaryTxt: { fontWeight: '900', color: '#0a0a0a', fontSize: 15 },
});
