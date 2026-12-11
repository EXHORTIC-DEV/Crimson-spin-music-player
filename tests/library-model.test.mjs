import test from 'node:test';
import assert from 'node:assert/strict';
import { addTrackIds, filterTracks, moveItem, removeTrackFromState } from '../src/library-model.ts';

const tracks = [
  { id: 'a', title: 'Crimson Echoes', artist: 'Mina Club', album: 'Analog Sessions' },
  { id: 'b', title: 'Velvet Static', artist: 'Yara Voss', album: 'Night Press' },
];

test('search filters title, artist and album case-insensitively', () => {
  assert.deepEqual(filterTracks(tracks, 'MINA'), [tracks[0]]);
  assert.deepEqual(filterTracks(tracks, 'analog'), [tracks[0]]);
  assert.deepEqual(filterTracks(tracks, ''), tracks);
});

test('playlist additions preserve existing order and do not duplicate songs', () => {
  assert.deepEqual(addTrackIds(['a'], ['a', 'b', 'b']), ['a', 'b']);
});

test('deleting a track also removes it from playlists and the queue', () => {
  const state = removeTrackFromState(
    [...tracks],
    [{ id: 'mix', trackIds: ['a', 'b', 'a'] }],
    ['b', 'a', 'b'],
    'a',
  );
  assert.deepEqual(state.tracks.map(track => track.id), ['b']);
  assert.deepEqual(state.playlists[0].trackIds, ['b']);
  assert.deepEqual(state.queue, ['b', 'b']);
});

test('queue reordering is immutable and handles invalid positions', () => {
  const queue = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(queue, 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(queue, ['a', 'b', 'c']);
  assert.deepEqual(moveItem(queue, -1, 1), queue);
});
