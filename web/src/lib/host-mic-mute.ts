/**
 * Mic mute for the in-browser broadcast. Muting only disables the audio track, so video keeps
 * flowing (unlike Pause, which disables every track). Pause/Resume must not undo a mute.
 */

type TrackLike = { enabled: boolean };
type StreamLike = { getAudioTracks(): TrackLike[]; getVideoTracks(): TrackLike[] };

/** Apply the mute choice to the audio tracks only. */
export function applyMicMute(media: StreamLike | null | undefined, muted: boolean): void {
  for (const t of media?.getAudioTracks() ?? []) t.enabled = !muted;
}

/** Pause: everything off (viewers get a frozen/blank stage and silence). */
export function applyPause(media: StreamLike | null | undefined): void {
  for (const t of media?.getVideoTracks() ?? []) t.enabled = false;
  for (const t of media?.getAudioTracks() ?? []) t.enabled = false;
}

/** Resume: video back on; audio back on unless the host had muted the mic. */
export function applyResume(media: StreamLike | null | undefined, micMuted: boolean): void {
  for (const t of media?.getVideoTracks() ?? []) t.enabled = true;
  applyMicMute(media, micMuted);
}
