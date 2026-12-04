import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchVault, type VaultCard, type VaultSummary } from '../../api/vaultRepository';
import { useAuth } from '../../auth/AuthContext';
import { PlatformFlowHeader } from '../../components/platform/PlatformFlowHeader';
import type { RootStackParamList } from '../../navigation/types';
import { colors, radii, spacing } from '../../theme';
import { cardSubtitle, gradeLabel, money, valueNote } from './vaultFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'MyVault'>;

export function MyVaultScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [cards, setCards] = useState<VaultCard[]>([]);
  const [summary, setSummary] = useState<VaultSummary | null>(null);
  const [scannerEnabled, setScannerEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'pull') => {
      if (!session?.access_token) {
        setLoading(false);
        return;
      }
      if (mode === 'pull') setRefreshing(true);
      try {
        const data = await fetchVault(session.access_token);
        setCards(data.cards);
        setSummary(data.summary);
        setScannerEnabled(data.scannerEnabled);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load your vault.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session?.access_token],
  );

  useFocusEffect(
    useCallback(() => {
      void load('initial');
    }, [load]),
  );

  const gain = summary && summary.costBasisUsd > 0 ? summary.totalValueUsd - summary.costBasisUsd : null;

  const header = (
    <View>
      <View style={styles.totalCard}>
        <Text style={styles.totalLabel}>Vault value</Text>
        <Text style={styles.totalValue}>{money(summary?.totalValueUsd ?? 0)}</Text>
        <Text style={styles.totalSub}>
          {summary?.cardCount ?? 0} card{(summary?.cardCount ?? 0) === 1 ? '' : 's'}
          {summary && summary.pricedCount < cards.length ? ` · ${cards.length - summary.pricedCount} unpriced` : ''}
        </Text>
        {gain != null ? (
          <Text style={[styles.gain, gain < 0 && styles.gainNeg]}>
            {gain >= 0 ? '+' : '−'}
            {money(Math.abs(gain))} vs what you paid
          </Text>
        ) : null}
        <Text style={styles.privacy}>Only you can see your vault and its values. They refresh automatically from recent sales.</Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.scanBtn, pressed && styles.pressed, !scannerEnabled && styles.scanBtnOff]}
        onPress={() => navigation.navigate('VaultScan')}
        disabled={!scannerEnabled}
        accessibilityRole="button"
      >
        <Ionicons name="scan-outline" size={20} color="#0a0a0a" />
        <Text style={styles.scanBtnTxt}>{scannerEnabled ? 'Scan a card' : 'Scanner coming soon'}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerWrap}>
        <PlatformFlowHeader title="My Vault" subtitle="Your collection, valued from recent sales" onBack={() => navigation.goBack()} />
      </View>
      {loading ? (
        <ActivityIndicator color={colors.gold} style={styles.loader} />
      ) : (
        <FlatList
          data={cards}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={header}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xl }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('pull')} tintColor={colors.gold} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="albums-outline" size={28} color={colors.gold} />
              <Text style={styles.emptyTitle}>Your vault is empty</Text>
              <Text style={styles.emptySub}>Scan a card with your camera and it lands here with its latest sold prices.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const grade = gradeLabel(item);
            return (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                onPress={() => navigation.navigate('VaultCardDetail', { cardId: item.id })}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${money(item.valueUsd)}`}
              >
                <View style={styles.rowMain}>
                  <Text style={styles.name} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {cardSubtitle(item) || 'Card'}
                  </Text>
                  <View style={styles.tags}>
                    {grade ? (
                      <View style={styles.tag}>
                        <Text style={styles.tagTxt}>{grade}</Text>
                      </View>
                    ) : null}
                    {item.quantity > 1 ? (
                      <View style={styles.tag}>
                        <Text style={styles.tagTxt}>×{item.quantity}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <View style={styles.rowValue}>
                  <Text style={styles.value}>{money(item.valueUsd, item.valueUsd != null && item.valueUsd < 100 ? 2 : 0)}</Text>
                  <Text style={styles.valueNote} numberOfLines={2}>
                    {valueNote(item)}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerWrap: { paddingHorizontal: spacing.lg },
  loader: { marginTop: spacing.xl },
  list: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  pressed: { opacity: 0.75 },
  totalCard: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  totalLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  totalValue: { color: colors.gold, fontSize: 38, fontWeight: '900', marginTop: 4 },
  totalSub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  gain: { color: colors.success, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  gainNeg: { color: colors.live },
  privacy: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: spacing.md },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.gold,
    borderRadius: radii.pill,
    paddingVertical: 14,
    marginBottom: spacing.md,
  },
  scanBtnOff: { opacity: 0.45 },
  scanBtnTxt: { color: '#0a0a0a', fontWeight: '900', fontSize: 15 },
  error: { color: colors.live, fontSize: 13, marginBottom: spacing.sm },
  empty: {
    alignItems: 'center',
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
    gap: spacing.sm,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textMuted, lineHeight: 20, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowMain: { flex: 1, minWidth: 0 },
  name: { color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  tags: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.pill, backgroundColor: colors.goldSoft },
  tagTxt: { color: colors.gold, fontSize: 11, fontWeight: '800' },
  rowValue: { alignItems: 'flex-end', maxWidth: 120 },
  value: { color: colors.textPrimary, fontSize: 18, fontWeight: '900' },
  valueNote: { color: colors.textMuted, fontSize: 11, marginTop: 2, textAlign: 'right' },
});
