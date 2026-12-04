import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  deleteVaultCard,
  fetchVaultCardComps,
  updateVaultCard,
  type VaultCard,
  type VaultComp,
} from '../../api/vaultRepository';
import { useAuth } from '../../auth/AuthContext';
import { PlatformFlowHeader } from '../../components/platform/PlatformFlowHeader';
import type { RootStackParamList } from '../../navigation/types';
import { colors, radii, spacing } from '../../theme';
import { cardSubtitle, gradeLabel, money, shortDate, valueNote } from './vaultFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'VaultCardDetail'>;

export function VaultCardDetailScreen({ navigation, route }: Props) {
  const { cardId } = route.params;
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const token = session?.access_token ?? '';

  const [card, setCard] = useState<VaultCard | null>(null);
  const [comps, setComps] = useState<VaultComp[]>([]);
  const [asking, setAsking] = useState<VaultComp[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(1);
  const [paid, setPaid] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchVaultCardComps(token, cardId);
      setCard(res.card);
      setComps(res.comps);
      setAsking(res.asking ?? []);
      setNote(res.note ?? null);
      setQty(res.card.quantity);
      setPaid(res.card.purchasePriceUsd != null ? String(res.card.purchasePriceUsd) : '');
    } catch (e) {
      Alert.alert('Could not load card', e instanceof Error ? e.message : 'Try again.', [{ text: 'OK', onPress: () => navigation.goBack() }]);
    } finally {
      setLoading(false);
    }
  }, [token, cardId, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = card != null && (qty !== card.quantity || (paid.trim() === '' ? null : Number(paid)) !== card.purchasePriceUsd);

  const save = async () => {
    if (!card || saving) return;
    const price = paid.trim() === '' ? null : Number(paid.replace(/[$,]/g, ''));
    if (price != null && (!Number.isFinite(price) || price < 0)) {
      Alert.alert('Check the price', 'Enter a number, or leave it blank.');
      return;
    }
    setSaving(true);
    try {
      const updated = await updateVaultCard(token, card.id, { quantity: qty, purchasePriceUsd: price });
      setCard(updated);
      setPaid(updated.purchasePriceUsd != null ? String(updated.purchasePriceUsd) : '');
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!card) return;
    Alert.alert('Remove from vault?', `${card.name} will be removed from your collection.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteVaultCard(token, card.id);
            navigation.goBack();
          } catch (e) {
            Alert.alert('Could not remove', e instanceof Error ? e.message : 'Try again.');
          }
        },
      },
    ]);
  };

  const grade = card ? gradeLabel(card) : null;
  const gain = card && card.valueUsd != null && card.purchasePriceUsd != null ? (card.valueUsd - card.purchasePriceUsd) * card.quantity : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerWrap}>
        <PlatformFlowHeader title={card?.name ?? 'Card'} subtitle={card ? cardSubtitle(card) : undefined} onBack={() => navigation.goBack()} />
      </View>
      {loading || !card ? (
        <ActivityIndicator color={colors.gold} style={styles.loader} />
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
          <View style={styles.valueCard}>
            <Text style={styles.valueLabel}>{grade ? `Value · ${grade}` : 'Value · raw'}</Text>
            <Text style={styles.value}>{money(card.valueUsd, card.valueUsd != null && card.valueUsd < 100 ? 2 : 0)}</Text>
            <Text style={styles.valueSub}>{valueNote(card)}</Text>
            {card.valueLowUsd != null && card.valueHighUsd != null ? (
              <Text style={styles.valueSub}>
                Range {money(card.valueLowUsd, 2)} – {money(card.valueHighUsd, 2)} · last sale {shortDate(card.lastSaleAt)}
              </Text>
            ) : null}
            {gain != null ? (
              <Text style={[styles.gain, gain < 0 && styles.gainNeg]}>
                {gain >= 0 ? '+' : '−'}
                {money(Math.abs(gain), 2)} vs what you paid
              </Text>
            ) : null}
            {note ? <Text style={styles.note}>{note}</Text> : null}
          </View>

          <Text style={styles.sectionTitle}>Recent sales</Text>
          {comps.length === 0 ? (
            <Text style={styles.empty}>
              {card.valueStatus === 'no_sales' ? 'No recent sold listings found for this exact card, parallel and grade.' : 'Sales will show here once pricing loads.'}
            </Text>
          ) : (
            comps.map((c, i) => (
              <Pressable
                key={`${c.url ?? c.title}-${i}`}
                style={styles.comp}
                onPress={() => (c.url ? void Linking.openURL(c.url) : undefined)}
                disabled={!c.url}
              >
                <View style={styles.compMain}>
                  <Text style={styles.compTitle} numberOfLines={2}>
                    {c.title}
                  </Text>
                  <Text style={styles.compSub}>
                    {shortDate(c.soldAt)}
                    {c.source ? ` · ${c.source}` : ''}
                  </Text>
                </View>
                <Text style={styles.compPrice}>{money(c.priceUsd, 2)}</Text>
              </Pressable>
            ))
          )}

          {comps.length === 0 && asking.length > 0 ? (
            <>
              <Text style={styles.sectionTitle}>Listed for sale now</Text>
              <Text style={styles.empty}>These are asking prices, not completed sales, so they are not counted in your vault value.</Text>
              {asking.map((c, i) => (
                <Pressable
                  key={`ask-${c.url ?? c.title}-${i}`}
                  style={styles.comp}
                  onPress={() => (c.url ? void Linking.openURL(c.url) : undefined)}
                  disabled={!c.url}
                >
                  <View style={styles.compMain}>
                    <Text style={styles.compTitle} numberOfLines={2}>
                      {c.title}
                    </Text>
                    <Text style={styles.compSub}>
                      {shortDate(c.soldAt)}
                      {c.source ? ` · ${c.source}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.compPrice}>{money(c.priceUsd, 2)}</Text>
                </Pressable>
              ))}
            </>
          ) : null}

          <Text style={styles.sectionTitle}>Your copy</Text>
          <View style={styles.qtyRow}>
            <Text style={styles.fieldLabel}>Quantity</Text>
            <Pressable style={styles.qtyBtn} onPress={() => setQty((q) => Math.max(1, q - 1))}>
              <Ionicons name="remove" size={18} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.qty}>{qty}</Text>
            <Pressable style={styles.qtyBtn} onPress={() => setQty((q) => Math.min(999, q + 1))}>
              <Ionicons name="add" size={18} color={colors.textPrimary} />
            </Pressable>
          </View>
          <Text style={styles.fieldLabel}>What you paid each</Text>
          <TextInput
            id="vault-detail-paid"
            style={styles.input}
            value={paid}
            onChangeText={setPaid}
            placeholder="$0.00"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
          />
          {dirty ? (
            <Pressable style={({ pressed }) => [styles.save, pressed && styles.pressed]} onPress={() => void save()} disabled={saving}>
              <Text style={styles.saveTxt}>{saving ? 'Saving…' : 'Save changes'}</Text>
            </Pressable>
          ) : null}

          <Pressable style={styles.remove} onPress={remove}>
            <Text style={styles.removeTxt}>Remove from vault</Text>
          </Pressable>
          <Text style={styles.footnote}>Sales data from CardSight AI. Values are estimates from recent completed sales, not appraisals.</Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerWrap: { paddingHorizontal: spacing.lg },
  loader: { marginTop: spacing.xl },
  body: { paddingHorizontal: spacing.lg },
  pressed: { opacity: 0.75 },
  valueCard: { padding: spacing.lg, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  valueLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  value: { color: colors.gold, fontSize: 40, fontWeight: '900', marginTop: 4 },
  valueSub: { color: colors.textSecondary, fontSize: 13, marginTop: 3 },
  gain: { color: colors.success, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  gainNeg: { color: colors.live },
  note: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', marginTop: spacing.xl, marginBottom: spacing.sm },
  empty: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  comp: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  compMain: { flex: 1, minWidth: 0 },
  compTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  compSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  compPrice: { color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
  fieldLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', marginBottom: spacing.sm },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  qtyBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceElevated, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  qty: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', minWidth: 26, textAlign: 'center' },
  input: { color: colors.textPrimary, backgroundColor: colors.surfaceElevated, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: 15, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  save: { marginTop: spacing.md, backgroundColor: colors.gold, borderRadius: radii.pill, paddingVertical: 13, alignItems: 'center' },
  saveTxt: { color: '#0a0a0a', fontWeight: '900', fontSize: 14 },
  remove: { marginTop: spacing.xl, alignItems: 'center', paddingVertical: spacing.md },
  removeTxt: { color: colors.live, fontWeight: '700', fontSize: 14 },
  footnote: { color: colors.textMuted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: spacing.md },
});
