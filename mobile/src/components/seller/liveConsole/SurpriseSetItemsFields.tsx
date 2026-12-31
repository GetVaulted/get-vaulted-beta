import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  SURPRISE_SET_MAX_UNITS,
  formatOddsPercent,
  validateSurpriseSetItems,
} from '../../../../../shared/surprise-set';
import {
  newSurpriseSetDraftRow,
  surpriseSetDraftRowsToItems,
  type SurpriseSetDraftRow,
} from '../../../lib/surpriseSetDraft';
import { colors, radii, spacing } from '../../../theme';

/**
 * Item list for a new Surprise Set: name, how many, retail price (kept private from buyers) and optional
 * shipping weight per item. The server re-validates, this just shows problems as the seller types.
 */
export function SurpriseSetItemsFields({
  rows,
  onChange,
  maxLabelOz,
  onMaxLabelOzChange,
  title,
  disabled,
}: {
  rows: SurpriseSetDraftRow[];
  onChange: (rows: SurpriseSetDraftRow[]) => void;
  maxLabelOz: string;
  onMaxLabelOzChange: (value: string) => void;
  title: string;
  disabled?: boolean;
}) {
  const check = useMemo(() => validateSurpriseSetItems(surpriseSetDraftRowsToItems(rows), title), [rows, title]);
  const totalUnits = rows.reduce(
    (n, r) => (r.name.trim() && Number(r.quantity) > 0 ? n + Math.floor(Number(r.quantity)) : n),
    0,
  );
  const update = (id: string, patch: Partial<SurpriseSetDraftRow>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <View style={styles.wrap}>
      <View style={styles.headRow}>
        <Text style={styles.head}>Items in this set</Text>
        <Text style={styles.count}>
          {totalUnits} / {SURPRISE_SET_MAX_UNITS} units
        </Text>
      </View>
      <Text style={styles.hint}>
        Every spin costs the same. Buyers see each item and their odds, never the retail prices.
      </Text>

      {rows.map((r, i) => (
        <View key={r.id} style={styles.card}>
          <View style={styles.nameRow}>
            <TextInput
              style={[styles.input, styles.nameInput]}
              value={r.name}
              onChangeText={(v) => update(r.id, { name: v })}
              placeholder={i === 0 ? 'e.g. Charizard ex' : 'Item name'}
              placeholderTextColor="rgba(255,255,255,0.35)"
              maxLength={48}
              editable={!disabled}
              accessibilityLabel={`Item ${i + 1} name`}
            />
            <Pressable
              onPress={() => onChange(rows.length > 2 ? rows.filter((x) => x.id !== r.id) : rows)}
              disabled={disabled || rows.length <= 2}
              hitSlop={8}
              style={(disabled || rows.length <= 2) && styles.off}
              accessibilityLabel={`Remove item ${i + 1}`}
            >
              <Ionicons name="trash-outline" size={20} color="#FF6B6B" />
            </Pressable>
          </View>
          <View style={styles.fieldRow}>
            <View style={styles.field}>
              <Text style={styles.lbl}>Qty</Text>
              <TextInput
                style={styles.input}
                value={r.quantity}
                onChangeText={(v) => update(r.id, { quantity: v.replace(/[^\d]/g, '') })}
                keyboardType="number-pad"
                editable={!disabled}
                accessibilityLabel={`Item ${i + 1} quantity`}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.lbl}>Retail $</Text>
              <TextInput
                style={styles.input}
                value={r.msrp}
                onChangeText={(v) => update(r.id, { msrp: v.replace(/[^\d.]/g, '') })}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor="rgba(255,255,255,0.35)"
                editable={!disabled}
                accessibilityLabel={`Item ${i + 1} retail price`}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.lbl}>Oz each</Text>
              <TextInput
                style={styles.input}
                value={r.weight}
                onChangeText={(v) => update(r.id, { weight: v.replace(/[^\d.]/g, '') })}
                keyboardType="decimal-pad"
                placeholder="oz"
                placeholderTextColor="rgba(255,255,255,0.35)"
                editable={!disabled}
                accessibilityLabel={`Item ${i + 1} shipping weight in ounces`}
              />
            </View>
          </View>
        </View>
      ))}

      <Pressable
        style={[styles.addBtn, disabled && styles.off]}
        onPress={() => onChange([...rows, newSurpriseSetDraftRow()])}
        disabled={disabled}
      >
        <Text style={styles.addBtnTxt}>+ Add item</Text>
      </Pressable>

      <Text style={styles.lbl}>Max ounces per label</Text>
      <TextInput
        style={styles.input}
        value={maxLabelOz}
        onChangeText={(v) => onMaxLabelOzChange(v.replace(/[^\d.]/g, ''))}
        keyboardType="decimal-pad"
        placeholder="e.g. 120 (blank = no limit)"
        placeholderTextColor="rgba(255,255,255,0.35)"
        editable={!disabled}
        accessibilityLabel="Max ounces per shipping label"
      />
      <Text style={styles.hint}>
        Each win adds its “Oz each” to the buyer’s shipment. Past this limit a new label starts. Ounces include packaging.
      </Text>

      {check.ok ? (
        <Text style={styles.ok}>
          Looks good — {check.totalUnits} units, and the top item has a {formatOddsPercent(check.topItemOdds)} chance to be drawn.
        </Text>
      ) : rows.some((r) => r.name.trim()) ? (
        <Text style={styles.err}>{check.message}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  head: { fontSize: 12, fontWeight: '800', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 },
  count: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  hint: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  card: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  nameInput: { flex: 1 },
  fieldRow: { flexDirection: 'row', gap: spacing.sm },
  field: { flex: 1, gap: 2 },
  lbl: { fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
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
  addBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  addBtnTxt: { color: colors.textPrimary, fontWeight: '800', fontSize: 13 },
  off: { opacity: 0.4 },
  ok: { fontSize: 12, color: '#6ee7b7', lineHeight: 17 },
  err: { fontSize: 12, color: '#fca5a5', lineHeight: 17 },
});
