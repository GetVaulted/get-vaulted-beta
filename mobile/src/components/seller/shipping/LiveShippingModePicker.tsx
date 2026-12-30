import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LIVE_SHIPPING_MODE_OPTIONS, type LiveShippingMode } from '../../../lib/liveShippingMode';
import { colors, radii, spacing } from '../../../theme';

/** Three-way "who pays shipping" choice used when scheduling a show and in the live console. */
export function LiveShippingModePicker({
  value,
  onChange,
  disabled,
}: {
  value: LiveShippingMode;
  onChange: (mode: LiveShippingMode) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup">
      {LIVE_SHIPPING_MODE_OPTIONS.map((opt) => {
        const selected = value === opt.mode;
        return (
          <Pressable
            key={opt.mode}
            style={[styles.row, selected && styles.rowOn, disabled && styles.rowOff]}
            onPress={() => onChange(opt.mode)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !!disabled }}
            accessibilityLabel={opt.title}
          >
            <Ionicons
              name={selected ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={selected ? colors.gold : 'rgba(255,255,255,0.4)'}
            />
            <View style={styles.copy}>
              <Text style={[styles.title, selected && styles.titleOn]}>{opt.title}</Text>
              <Text style={styles.desc}>{opt.description}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  rowOn: { borderColor: 'rgba(212,175,55,0.7)', backgroundColor: 'rgba(212,175,55,0.08)' },
  rowOff: { opacity: 0.55 },
  copy: { flex: 1, gap: 2 },
  title: { color: 'rgba(255,255,255,0.9)', fontSize: 15, fontWeight: '800' },
  titleOn: { color: colors.gold },
  desc: { color: 'rgba(255,255,255,0.6)', fontSize: 12, lineHeight: 17 },
});
