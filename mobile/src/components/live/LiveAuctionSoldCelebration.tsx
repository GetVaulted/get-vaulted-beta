import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  formatLiveWinnerAnnouncement,
  type LiveAuctionCloseCelebration,
} from '../../lib/liveAuctionWinnerDisplay';
import { colors, spacing } from '../../theme';
import { LiveRoomText } from './LiveRoomText';

type Props = {
  celebration: LiveAuctionCloseCelebration | null;
  onDone: () => void;
  viewerRole?: 'buyer' | 'seller';
};

const DISPLAY_MS = 2800;

/**
 * Minimal winner flash — no backdrop card, room-wide "@user won (item)".
 *
 * Drawn as a plain overlay, not a `Modal`: a Modal is its own native window that swallows every touch and
 * (on Android) steals focus from the chat box for the whole time it is up.
 */
export function LiveAuctionSoldCelebration({ celebration, onDone }: Props) {
  useEffect(() => {
    if (!celebration || celebration.kind !== 'sold') return undefined;
    const id = setTimeout(onDone, DISPLAY_MS);
    return () => clearTimeout(id);
  }, [celebration, onDone]);

  if (!celebration || celebration.kind !== 'sold') return null;

  const label = celebration.itemTitle?.trim() || 'Item';
  const line = formatLiveWinnerAnnouncement(celebration.winnerUsername, label);

  return (
    <View style={[StyleSheet.absoluteFill, styles.host]} pointerEvents="none">
      <LiveRoomText style={styles.line}>{line}</LiveRoomText>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    zIndex: 1000,
    elevation: 1000,
  },
  line: {
    color: colors.gold,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
});
