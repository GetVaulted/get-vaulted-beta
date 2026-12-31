import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { HostSurpriseDecision } from '../../../api/liveHostRepository';
import { passSurpriseUnit, stashSurpriseUnit, tradeSurpriseUnits } from '../../../api/liveRoomControlRepository';
import { colors, radii, spacing } from '../../../theme';

/**
 * The prompt the seller answers after every Surprise Set spin: Stash (keep it), Pass (spin again) or
 * Trade (hand back 2 stashed items for 1 new spin). It stays on screen until each spin is answered.
 * "Hide for now" only folds it into a pill so the seller can keep working; the spin keeps waiting.
 *
 * "Spin 2, keep 1": Pass as often as needed, then tap "Keep this one" on any result the spin landed on.
 * Everything not kept goes back in the set.
 *
 * Drawn as an overlay (not a Modal) so it never fights another open sheet for the screen.
 */
export function SurpriseDecisionPrompt({
  decisions,
  accessToken,
  roomId,
  onChanged,
  onToast,
}: {
  decisions: HostSurpriseDecision[];
  accessToken: string;
  roomId: string;
  /** Reload the console so the next waiting spin (if any) shows. */
  onChanged: () => Promise<void> | void;
  onToast?: (message: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const first = decisions[0] ?? null;
  const firstId = first?.purchaseId ?? null;
  const count = decisions.length;
  const firstCurrent = first?.current.label ?? null;

  // A new spin, or a new result on the same spin, always brings the prompt back.
  useEffect(() => {
    setHidden(false);
    setPicking(false);
    setError(null);
  }, [firstId, count, firstCurrent]);

  if (!first) return null;

  const run = async (action: () => Promise<unknown>, doneToast: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      setPicking(false);
      onToast?.(doneToast);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (hidden) {
    return (
      <Pressable
        style={[styles.pill, { bottom: insets.bottom + spacing.lg }]}
        onPress={() => setHidden(false)}
        accessibilityRole="button"
        accessibilityLabel="Open the Stash, Pass or Trade prompt"
      >
        <Text style={styles.pillTxt}>
          {count} spin{count === 1 ? '' : 's'} waiting · Stash / Pass / Trade
        </Text>
      </Pressable>
    );
  }

  const allResults = [...first.earlier, first.current];
  const canTrade = first.tradeOptions.length > 0;

  return (
    <View style={styles.scrim} accessibilityViewIsModal>
      <View style={[styles.card, { marginBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.headRow}>
          <Text style={styles.kicker}>
            @{first.buyerUsername} spun{count > 1 ? ` · ${count} waiting` : ''}
          </Text>
          <Pressable onPress={() => setHidden(true)} hitSlop={10} accessibilityLabel="Hide for now">
            <Text style={styles.hide}>Hide for now</Text>
          </Pressable>
        </View>

        <Text style={styles.result}>{first.current.name}</Text>
        <Text style={styles.sub}>{first.itemTitle}</Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          {first.earlier.length > 0 ? (
            <View style={styles.box}>
              <Text style={styles.boxTitle}>
                This spin landed on {allResults.length} results. Keep one for the buyer:
              </Text>
              {allResults.map((r, i) => (
                <View key={r.label} style={styles.optRow}>
                  <Text style={styles.optName} numberOfLines={1}>
                    {r.name}
                    {i === allResults.length - 1 ? '  (latest)' : ''}
                  </Text>
                  <Pressable
                    style={[styles.keepBtn, busy && styles.disabled]}
                    disabled={busy}
                    onPress={() =>
                      void run(
                        () => stashSurpriseUnit({ accessToken, roomId, purchaseId: first.purchaseId, label: r.label }),
                        `Kept ${r.name} for @${first.buyerUsername}.`,
                      )
                    }
                  >
                    <Text style={styles.keepTxt}>Keep this one</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {picking ? (
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Trade {first.current.name} plus one of these for 1 new spin:</Text>
              {first.tradeOptions.map((o) => (
                <View key={o.purchaseId} style={styles.optRow}>
                  <Text style={styles.optName} numberOfLines={1}>
                    {o.name}
                  </Text>
                  <Pressable
                    style={[styles.tradeBtn, busy && styles.disabled]}
                    disabled={busy}
                    onPress={() =>
                      void run(
                        () => tradeSurpriseUnits({ accessToken, roomId, purchaseId: first.purchaseId, otherPurchaseId: o.purchaseId }),
                        'Traded 2 for 1 new spin.',
                      )
                    }
                  >
                    <Text style={styles.tradeTxt}>Trade these 2</Text>
                  </Pressable>
                </View>
              ))}
              <Pressable onPress={() => setPicking(false)} hitSlop={8}>
                <Text style={styles.back}>Back</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>

        {!picking ? (
          <View style={styles.btnRow}>
            <Pressable
              style={[styles.btn, styles.stash, busy && styles.disabled]}
              disabled={busy}
              onPress={() =>
                void run(
                  () => stashSurpriseUnit({ accessToken, roomId, purchaseId: first.purchaseId }),
                  `Stashed ${first.current.name} for @${first.buyerUsername}.`,
                )
              }
            >
              <Text style={styles.btnTxt}>Stash</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.pass, busy && styles.disabled]}
              disabled={busy}
              onPress={() => void run(() => passSurpriseUnit({ accessToken, roomId, purchaseId: first.purchaseId }), 'Spinning again…')}
            >
              <Text style={styles.btnTxt}>Pass</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.trade, (busy || !canTrade) && styles.disabled]}
              disabled={busy || !canTrade}
              onPress={() => setPicking(true)}
              accessibilityState={{ disabled: busy || !canTrade }}
            >
              <Text style={styles.btnTxt}>Trade</Text>
            </Pressable>
          </View>
        ) : null}

        {!picking ? (
          <Text style={styles.help}>
            Stash keeps it. Pass spins again (you can still go back to this one). Trade hands back 2 stashed items for 1 free spin
            {canTrade ? '.' : ' — needs another stashed item from this buyer.'}
          </Text>
        ) : null}
        {busy ? <ActivityIndicator color={colors.gold} style={styles.busy} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 60,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
  },
  card: {
    maxHeight: '82%',
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: colors.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' },
  hide: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  result: { color: colors.textPrimary, fontSize: 26, fontWeight: '900', textAlign: 'center', marginTop: spacing.sm },
  sub: { color: colors.textSecondary, fontSize: 12, textAlign: 'center' },
  scroll: { flexGrow: 0 },
  box: {
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    padding: spacing.md,
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  boxTitle: { color: colors.textSecondary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  optName: { flex: 1, color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  keepBtn: {
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.5)',
    backgroundColor: 'rgba(16,185,129,0.15)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  keepTxt: { color: '#A7F3D0', fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  tradeBtn: {
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.5)',
    backgroundColor: 'rgba(14,165,233,0.15)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  tradeTxt: { color: '#BAE6FD', fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  back: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: spacing.xs },
  btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1, borderRadius: radii.md, paddingVertical: 14, alignItems: 'center' },
  btnTxt: { color: '#000', fontSize: 15, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.5 },
  stash: { backgroundColor: '#10B981' },
  pass: { backgroundColor: '#F59E0B' },
  trade: { backgroundColor: '#0EA5E9' },
  disabled: { opacity: 0.4 },
  help: { color: colors.textSecondary, fontSize: 11, lineHeight: 15, textAlign: 'center' },
  busy: { marginTop: spacing.xs },
  error: { color: '#FCA5A5', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 60,
    borderRadius: radii.pill,
    backgroundColor: '#F59E0B',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  pillTxt: { color: '#000', fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
});
