export type TrackSummary = { id: string; title: string; artist: string; album: string };
export type PlaylistSummary = { id: string; trackIds: string[] };

export function filterTracks<T extends TrackSummary>(tracks: T[], query: string): T[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return tracks;
  return tracks.filter(track => `${track.title} ${track.artist} ${track.album}`.toLocaleLowerCase().includes(needle));
}

export function addTrackIds(existing: string[], additions: string[]): string[] {
  return [...new Set([...existing, ...additions])];
}

export function removeTrackFromState<T extends { id: string }, P extends PlaylistSummary>(
  tracks: T[],
  playlists: P[],
  queue: string[],
  trackId: string,
): { tracks: T[]; playlists: P[]; queue: string[] } {
  return {
    tracks: tracks.filter(track => track.id !== trackId),
    playlists: playlists.map(playlist => ({ ...playlist, trackIds: playlist.trackIds.filter(id => id !== trackId) })),
    queue: queue.filter(id => id !== trackId),
  };
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length || from === to) return [...items];
  const result = [...items];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}
