import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchLiveHostShippingDashboard, saveLiveHostShippingMode } from '../../../api/liveHostShippingRepository';
import {
  liveShippingModeLabel,
  shippingChangeRaisesBuyerCost,
  type LiveShippingMode,
} from '../../../lib/liveShippingMode';
import { colors, radii, spacing, vaultColors } from '../../../theme';
import { LiveShippingModePicker } from './LiveShippingModePicker';

/**
 * Seller host console: change who pays shipping for this show (free / capped / calculated).
 * Changes apply to purchases made after saving. Shipping buyers already paid does not change.
 */
export function SellerLiveShippingSheet({
  visible,
  onClose,
  roomId,
  accessToken,
  onToast,
}: {
  visible: boolean;
  onClose: () => void;
  roomId: string;
  accessToken: string;
  onToast?: (message: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [current, setCurrent] = useState<LiveShippingMode>('capped');
  const [currentCap, setCurrentCap] = useState<number | null>(null);
  const [draft, setDraft] = useState<LiveShippingMode>('capped');

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void fetchLiveHostShippingDashboard(accessToken, roomId)
      .then((d) => {
        if (cancelled) return;
        if (!d) {
          setLoadError('Could not load shipping settings.');
          return;
        }
        const mode = d.room.shippingMode ?? 'capped';
        setCurrent(mode);
        setCurrentCap(d.room.shippingCapCents ?? null);
        setDraft(mode);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Could not load shipping settings.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, accessToken, roomId]);

  const changed = draft !== current;

  const doSave = async () => {
    setSaving(true);
    try {
      await saveLiveHostShippingMode(accessToken, roomId, draft);
      setCurrent(draft);
      onToast?.(`${liveShippingModeLabel(draft)} is on for new purchases.`);
      onClose();
    } catch (e) {
      Alert.alert('Shipping not saved', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    if (!changed || saving) return;
    const raises = shippingChangeRaisesBuyerCost(current, draft, currentCap, null);
    Alert.alert(
      `Switch to ${liveShippingModeLabel(draft).toLowerCase()}?`,
      raises
        ? 'Buyers will see the new shipping terms before their next purchase. Anything buyers already paid for shipping does not change.'
        : 'This applies to purchases made from now on. Anything buyers already paid for shipping does not change.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: () => void doSave() },
      ],
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close shipping" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm }]}>
          <View style={styles.handle} />
          <Text style={styles.kicker}>SHIPPING</Text>
          <Text style={styles.title}>Who pays shipping?</Text>
          <Text style={styles.sub}>
            Applies to new purchases in this show. Orders already placed keep the shipping they were charged.
          </Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {loading ? (
              <ActivityIndicator color={colors.gold} style={{ marginVertical: spacing.lg }} />
            ) : loadError ? (
              <Text style={styles.error}>{loadError}</Text>
            ) : (
              <LiveShippingModePicker value={draft} onChange={setDraft} disabled={saving} />
            )}
          </ScrollView>
          <Pressable
            style={[styles.save, (!changed || saving || loading || !!loadError) && styles.saveOff]}
            onPress={onSave}
            disabled={!changed || saving || loading || !!loadError}
            accessibilityRole="button"
          >
            <Text style={styles.saveTxt}>{saving ? 'Saving…' : changed ? 'Save shipping' : 'No changes'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.72)' },
  sheet: {
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    backgroundColor: '#0c0e12',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(212,175,55,0.22)',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    maxHeight: '85%',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginBottom: spacing.md,
  },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4, color: colors.gold, marginBottom: 2 },
  title: { fontSize: 20, fontWeight: '900', color: colors.textPrimary },
  sub: { fontSize: 12, color: colors.textMuted, lineHeight: 17, marginTop: 4, marginBottom: spacing.md },
  body: { paddingBottom: spacing.md },
  error: { color: '#fca5a5', fontSize: 13, lineHeight: 18 },
  save: {
    marginTop: spacing.sm,
    paddingVertical: 14,
    borderRadius: 10,
    backgroundColor: vaultColors.gold,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  saveOff: { opacity: 0.45 },
  saveTxt: { fontWeight: '900', color: '#0a0a0a', fontSize: 15 },
});
