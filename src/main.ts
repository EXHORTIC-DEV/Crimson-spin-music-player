import './style.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/lora/600.css';
import { addTrackIds, filterTracks, moveItem, removeTrackFromState } from './library-model';

type Track = { id: string; title: string; artist: string; album: string; duration: number; added: number; blob: Blob; type: string; favorite?: boolean };
type Playlist = { id: string; name: string; trackIds: string[] };
type Panel = 'Up Next' | 'Lyrics' | 'Equalizer';
type ModalState =
  | { kind: 'new-playlist'; addTrackId?: string }
  | { kind: 'pick-playlist'; trackId: string }
  | { kind: 'add-songs'; playlistId: string }
  | { kind: 'delete-track'; trackId: string }
  | { kind: 'delete-playlist'; playlistId: string }
  | null;

const dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('crimson-spin-library', 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const all = <T>(store: string) => dbPromise.then(db => new Promise<T[]>((resolve, reject) => {
  const request = db.transaction(store).objectStore(store).getAll();
  request.onsuccess = () => resolve(request.result as T[]);
  request.onerror = () => reject(request.error);
}));
const put = (store: string, value: unknown) => dbPromise.then(db => new Promise<void>((resolve, reject) => {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
}));
const del = (store: string, key: string) => dbPromise.then(db => new Promise<void>((resolve, reject) => {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
}));

const audio = new Audio();
audio.preload = 'metadata';
let audioContext: AudioContext | null = null;
let eqFilters: BiquadFilterNode[] = [];
let tracks: Track[] = [];
let playlists: Playlist[] = [];
let queue: string[] = [];
let currentId = '';
let currentUrl = '';
let playing = false;
let shuffled = false;
let repeat: 'off' | 'all' | 'one' = 'off';
let view = 'Listen Now';
let sidePanel: Panel = 'Up Next';
let libraryTab = '';
let searchText = '';
let eqValues = [0, 0, 0];
let seekChanging = false;
let expandedPlayer = false;
let mobilePanelOpen = false;
let modal: ModalState = null;
let modalSelection = new Set<string>();
let theme: 'light' | 'dark' = localStorage.getItem('crimson-spin-theme') === 'dark' ? 'dark' : 'light';
let toastTimer = 0;

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const safe = (value: unknown) => escapeHtml(value || '');
const current = () => tracks.find(track => track.id === currentId);
const currentPlaylist = () => view.startsWith('playlist:') ? playlists.find(playlist => `playlist:${playlist.id}` === view) : undefined;
const fmt = (seconds: number) => Number.isFinite(seconds) && seconds >= 0 ? `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}` : '00:00';
const titleFrom = (name: string) => name.replace(/\.[^.]+$/, '').trim();
const trackFromFile = (file: File): Track => {
  const name = titleFrom(file.name);
  const split = name.split(' - ');
  return {
    id: crypto.randomUUID(),
    title: split.length > 1 ? split.slice(1).join(' - ') : name,
    artist: split.length > 1 ? split[0] : 'Unknown artist',
    album: 'Local files',
    duration: 0,
    added: Date.now(),
    blob: file,
    type: file.type || 'audio/mpeg',
  };
};
const hueFor = (text: string) => [...text].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
const cover = (track?: Track, large = false) => {
  const label = track?.album || track?.title || 'Crimson Spin';
  return `<div class="cover${large ? ' cover-large' : ''}" style="--art-hue:${hueFor(label)}deg" role="img" aria-label="Illustrated vinyl artwork for ${safe(track?.title || 'Crimson Spin')}"><span class="cover-grooves"></span><span class="cover-label">${safe((label.slice(0, 2) || 'CS').toUpperCase())}</span><span class="cover-sub">${safe(track?.artist || 'CRIMSON SPIN')}</span></div>`;
};
const icons: Record<string, string> = {
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  heart: '<path d="M20.5 8.7c0 5-8.5 10-8.5 10s-8.5-5-8.5-10a4.6 4.6 0 0 1 8.5-2.2 4.6 4.6 0 0 1 8.5 2.2Z"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6 5v14M19 5l-9 7 9 7z" fill="currentColor" stroke="none"/>',
  next: '<path d="M18 5v14M5 5l9 7-9 7z" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="m16 3 5 4-5 4M3 7h3c5 0 7 10 12 10h3m-5 4 5-4-5-4M3 17h3c1.2 0 2.2-.7 3-1.7M15 8c.9-.7 1.8-1 3-1h3"/>',
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  library: '<path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5"/>',
  home: '<path d="m3 11 9-8 9 8v9a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>',
  vinyl: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v2M21 12h-2M12 21v-2M3 12h2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  queue: '<path d="M4 6h12M4 11h12M4 16h8M18 15v7m-3.5-3.5h7"/>',
  browse: '<circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.4 5.2-5.2 2.4 2.4-5.2z"/>',
  tune: '<path d="M4 7h10m4 0h2M4 17h2m4 0h10M14 4v6M8 14v6"/>',
  lyrics: '<path d="M5 5h14M5 10h14M5 15h8M5 20h6"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/>',
  moon: '<path d="M20.8 14.2A8.8 8.8 0 0 1 9.8 3.2 8.9 8.9 0 1 0 20.8 14.2Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  back: '<path d="m15 18-6-6 6-6M9 12h12"/>',
  music: '<path d="M9 18V5l12-2v13M9 9l12-2"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  playlist: '<path d="M4 6h12M4 11h12M4 16h8m5-1v7m-3.5-3.5h7"/>',
  album: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  artist: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || ''}</svg>`;
const button = (action: string, glyph: string, cls = '', label = '') => `<button type="button" class="icon-btn ${cls}" data-action="${escapeHtml(action)}" aria-label="${escapeHtml(label || action)}" title="${escapeHtml(label || action)}">${icon(glyph)}</button>`;
const actionButton = (action: string, label: string, glyph = 'plus', cls = 'primary-btn') => `<button type="button" class="${cls}" data-action="${escapeHtml(action)}">${icon(glyph)}<span>${escapeHtml(label)}</span></button>`;
const navButton = (name: string, glyph: string) => `<button type="button" class="nav-item ${view === name ? 'active' : ''}" data-view="${name}">${icon(glyph)}<span>${name}</span></button>`;

function notice(message: string) {
  let toast = $('#toast');
  if (!toast) {
    document.body.insertAdjacentHTML('beforeend', '<div id="toast" role="status" aria-live="polite"></div>');
    toast = $('#toast');
  }
  toast!.textContent = message;
  toast!.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast?.classList.remove('show'), 2500);
}

function themeButton() {
  return button('toggle-theme', theme === 'dark' ? 'sun' : 'moon', 'theme-toggle', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}
function searchField(placeholder: string) {
  const allowed = view === 'Browse' || view === 'Playlists' || view.startsWith('playlist:') || (view === 'Library' && libraryTab === 'Playlists');
  if (!allowed) return '';
  return `<label class="page-search">${icon('search')}<input type="search" data-search value="${safe(searchText)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off"><button type="button" data-action="clear-search" aria-label="Clear search">${icon('close')}</button></label>`;
}
function trackRows(list: Track[], playlistId?: string) {
  if (!list.length) return `<div class="library-empty compact-empty"><span class="empty-icon">${icon('music')}</span><h2>${searchText ? 'No matching songs' : 'No local songs yet'}</h2><p>${searchText ? 'Try a different title, artist or album.' : 'Import audio from this device to fill your library.'}</p>${searchText ? '' : actionButton('import', 'Add music', 'plus')}</div>`;
  return `<div class="track-list"><div class="track-list-header"><span>TRACK</span><span>TIME</span><span class="actions-head">ACTIONS</span></div>${list.map(track => `<article class="track-row ${track.id === currentId ? 'is-current' : ''}">
    <button type="button" class="track-play" data-action="play-track:${track.id}" aria-label="Play ${safe(track.title)}">${icon(track.id === currentId && playing ? 'pause' : 'play')}</button>
    ${cover(track)}
    <div class="track-text"><strong>${safe(track.title)}</strong><span>${safe(track.artist)} <i>·</i> ${safe(track.album)}</span></div>
    <span class="track-duration">${track.duration ? fmt(track.duration) : '—:—'}</span>
    <div class="row-actions">${button(`queue:${track.id}`, 'queue', '', 'Add to Up Next')}${button(`playlist-add:${track.id}`, 'playlist', '', 'Add to playlist')}${playlistId ? button(`remove-from-playlist:${track.id}`, 'close', '', 'Remove from this playlist') : ''}${button(`delete-track:${track.id}`, 'trash', 'danger-quiet', 'Remove from library')}</div>
  </article>`).join('')}</div>`;
}
function trackGrid(list: Track[], limit = 8) {
  if (!list.length) return `<div class="empty-shelf"><span class="shelf-illustration">${icon('album')}</span><h3>Your shelves are waiting.</h3><p>Import a local audio file to see it here.</p>${actionButton('import', 'Add music', 'plus')}</div>`;
  return `<div class="album-grid">${list.slice(0, limit).map(track => `<button type="button" class="album-card" data-action="play-track:${track.id}">${cover(track, true)}<strong>${safe(track.title)}</strong><span>${safe(track.artist)}</span></button>`).join('')}</div>`;
}
function queueContents() {
  const selected = queue.map(id => tracks.find(track => track.id === id)).filter((track): track is Track => Boolean(track));
  if (!selected.length) return `<div class="empty-panel">${icon('queue')}<strong>Nothing queued</strong><span>Add tracks from Browse or your Library.</span><button class="text-button" data-view="Browse">Browse songs</button></div>`;
  return `<div class="queue-list">${selected.map((track, index) => `<div class="queue-row ${track.id === currentId ? 'is-current' : ''}">${cover(track)}<div class="track-text"><strong>${safe(track.title)}</strong><span>${safe(track.artist)}</span></div><button type="button" class="queue-position" data-action="move-up:${index}" aria-label="Move ${safe(track.title)} earlier">${index > 0 ? '↑' : ''}</button>${button(`remove-queue:${track.id}`, 'close', 'row-close', 'Remove from queue')}</div>`).join('')}</div>`;
}
function panelContents() {
  const track = current();
  if (sidePanel === 'Up Next') return `<div class="queue-summary"><span>PLAYING NEXT</span><span>${queue.length} TRACKS</span></div>${queueContents()}<div class="panel-foot">${button('shuffle', 'shuffle', shuffled ? 'selected' : '', 'Shuffle')}${button('repeat', 'repeat', repeat !== 'off' ? 'selected' : '', `Repeat ${repeat}`)}<span>Queue · ${queue.length}</span></div>`;
  if (sidePanel === 'Lyrics') return `<div class="lyrics-panel">${track ? `<span class="eyebrow">LYRICS</span><h3>${safe(track.title)}</h3><p class="muted">${safe(track.artist)}</p><div class="lyrics-lines">Lyrics stay on this device.<br><br>Synced .lrc import is not available yet.</div>` : `<div class="empty-panel">${icon('lyrics')}<strong>No track selected</strong><span>Choose a local song to see its details.</span></div>`}</div>`;
  return `<div class="eq-card"><span class="eyebrow">PLAYBACK TONE</span><h3>Equalizer</h3><p>Shape the sound on this device.</p><div class="eq-sliders">${['LOW', 'MID', 'HIGH'].map((name, index) => `<label><input type="range" min="-12" max="12" value="${eqValues[index]}" data-eq="${index}" aria-label="${name} EQ"><span>${name}</span><small>${eqValues[index] > 0 ? '+' : ''}${eqValues[index]} dB</small></label>`).join('')}</div><button type="button" class="reset-button" data-action="reset-eq">Reset EQ</button><div class="eq-disclaimer">Three-band tone control · local playback</div></div>`;
}
function rowArtwork(track?: Track) {
  return `<div class="record-art ${playing ? 'is-spinning' : ''}" style="--art-hue:${hueFor(track?.title || 'Crimson Spin')}deg" role="img" aria-label="Vinyl record artwork"><span class="record-grooves"></span><span class="record-label-dot"></span></div>`;
}
function modalMarkup() {
  if (!modal) return '';
  if (modal.kind === 'new-playlist') {
    return `<div class="modal-backdrop" data-backdrop><section class="dialog-card" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><button type="button" class="dialog-close" data-action="close-modal" aria-label="Close">${icon('close')}</button><span class="eyebrow">CURATE YOUR SHELF</span><h2 id="dialog-title">Create a playlist</h2><p>Give this collection a name. You can add your local songs right after.</p><form id="playlist-form"><label class="field-label" for="playlist-name">Playlist name</label><input id="playlist-name" name="name" maxlength="48" required placeholder="e.g. Late Night Vinyl" autocomplete="off"><div class="dialog-actions"><button type="button" class="secondary-btn" data-action="close-modal">Cancel</button><button type="submit" class="primary-btn">Create playlist</button></div></form></section></div>`;
  }
  if (modal.kind === 'pick-playlist') {
    return `<div class="modal-backdrop" data-backdrop><section class="dialog-card dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><button type="button" class="dialog-close" data-action="close-modal" aria-label="Close">${icon('close')}</button><span class="eyebrow">ADD A TRACK</span><h2 id="dialog-title">Choose a playlist</h2><p>Select where this song should go.</p><div class="playlist-picker">${playlists.length ? playlists.map(playlist => `<button type="button" class="picker-row" data-action="choose-playlist:${playlist.id}">${cover(tracks.find(item => playlist.trackIds.includes(item.id)))}<span><strong>${safe(playlist.name)}</strong><small>${playlist.trackIds.length} ${playlist.trackIds.length === 1 ? 'song' : 'songs'}</small></span>${icon('chevron')}</button>`).join('') : `<div class="empty-panel">${icon('playlist')}<strong>No playlists yet</strong><span>Create one to collect this track.</span></div>`}</div><div class="dialog-actions"><button type="button" class="secondary-btn" data-action="close-modal">Cancel</button><button type="button" class="primary-btn" data-action="new-playlist-from-track">${icon('plus')}<span>New playlist</span></button></div></section></div>`;
  }
  if (modal.kind === 'add-songs') {
    const playlistId = modal.playlistId;
    const selectedPlaylist = playlists.find(item => item.id === playlistId);
    const available = tracks.filter(track => !selectedPlaylist?.trackIds.includes(track.id));
    return `<div class="modal-backdrop" data-backdrop><section class="dialog-card dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><button type="button" class="dialog-close" data-action="close-modal" aria-label="Close">${icon('close')}</button><span class="eyebrow">BUILD YOUR SEQUENCE</span><h2 id="dialog-title">Add songs</h2><p>Choose tracks already in your local library.</p><div class="song-picker">${available.length ? available.map(track => `<button type="button" class="song-picker-row ${modalSelection.has(track.id) ? 'picked' : ''}" data-action="toggle-picker:${track.id}" aria-pressed="${modalSelection.has(track.id)}">${cover(track)}<span class="track-text"><strong>${safe(track.title)}</strong><small>${safe(track.artist)}</small></span><span class="pick-check">${modalSelection.has(track.id) ? icon('check') : ''}</span></button>`).join('') : `<div class="empty-panel">${icon('music')}<strong>All songs are already here</strong><span>Import more music to expand your playlist.</span></div>`}</div><div class="dialog-actions"><span class="selection-count">${modalSelection.size} selected</span><button type="button" class="secondary-btn" data-action="close-modal">Cancel</button><button type="button" class="primary-btn" data-action="add-selected" ${modalSelection.size ? '' : 'disabled'}>Add selected</button></div></section></div>`;
  }
  const isTrack = modal.kind === 'delete-track';
  const targetId = modal.kind === 'delete-track' ? modal.trackId : modal.playlistId;
  const targetTrack = isTrack ? tracks.find(track => track.id === targetId) : undefined;
  const targetPlaylist = !isTrack ? playlists.find(playlist => playlist.id === targetId) : undefined;
  const title = isTrack ? targetTrack?.title || 'this song' : targetPlaylist?.name || 'this playlist';
  return `<div class="modal-backdrop" data-backdrop><section class="dialog-card" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title"><button type="button" class="dialog-close" data-action="close-modal" aria-label="Close">${icon('close')}</button><span class="eyebrow">${isTrack ? 'LOCAL LIBRARY' : 'PLAYLISTS'}</span><h2 id="dialog-title">${isTrack ? 'Remove this song?' : 'Delete this playlist?'}</h2><p>${isTrack ? `“${safe(title)}” will be removed from Crimson Spin and any playlists. The original file on your device will not be touched.` : `“${safe(title)}” and its playlist order will be removed. Your songs stay in the library.`}</p><div class="dialog-actions"><button type="button" class="secondary-btn" data-action="close-modal">Keep it</button><button type="button" class="danger-btn" data-action="${isTrack ? `confirm-delete-track:${targetId}` : `confirm-delete-playlist:${targetId}`}">${icon('trash')}<span>${isTrack ? 'Remove song' : 'Delete playlist'}</span></button></div></section></div>`;
}

function homePage(items: Track[]) {
  const first = items[0];
  const second = items.find(track => track.id !== first?.id);
  return `<section class="home-page view-enter"><header class="welcome-row"><div><span class="eyebrow">YOUR MUSIC. YOUR RULES.</span><h1>Listen Now</h1><p>Your collection, right where you left it.</p></div><div class="welcome-actions"><span class="date-label">${new Date().getFullYear()} · ON THIS DEVICE</span>${themeButton()}</div></header>
    <section class="featured-pair" aria-label="Featured local music"><article class="featured-card featured-black"><div class="feature-copy"><span class="eyebrow">${first ? 'RECENTLY IN ROTATION' : 'THE VINYL DECK'}</span><h2>${first ? safe(first.title) : 'Drop the needle.'}</h2><p>${first ? safe(first.artist) : 'Your local collection, one record at a time.'}</p>${actionButton(first ? `play-track:${first.id}` : 'import', first ? 'Spin vinyl' : 'Add your first record', first ? 'play' : 'plus')}</div><div class="feature-art">${rowArtwork(first)}</div></article><article class="featured-card featured-crimson"><div class="feature-copy"><span class="eyebrow">MADE FOR YOU</span><h2>${second ? safe(second.title) : 'Your sound, your way.'}</h2><p>${second ? safe(second.artist) : 'Build a playlist from songs you add.'}</p>${actionButton(second ? `play-track:${second.id}` : 'new-playlist', second ? 'Play this record' : 'Create a playlist', second ? 'play' : 'playlist')}</div><div class="feature-art">${rowArtwork(second || first)}</div></article></section>
    <section class="section-block"><div class="section-heading"><div><span class="eyebrow">FRESH OFF THE SHELF</span><h2>Recently Added</h2></div><button type="button" class="text-button" data-view="Library">See library ${icon('chevron')}</button></div>${trackGrid(items.slice().sort((a, b) => b.added - a.added), 8)}</section></section>`;
}
function nowPlaying(track?: Track) {
  return `<section class="now-playing-screen view-enter"><header class="np-heading"><div><span class="eyebrow">NOW PLAYING</span><h1>Vinyl Deck</h1></div><div class="np-heading-actions">${themeButton()}${button('show-fullscreen', 'expand', '', 'Open full-screen vinyl')}</div></header><div class="np-body"><div class="np-platter ${playing ? 'spinning' : ''}"><div class="np-record"><span class="record-sheen"></span><div class="np-label">${cover(track)}<span class="np-spindle"></span></div></div></div><div class="np-track">${track ? `<div><h2>${safe(track.title)}</h2><p>${safe(track.artist)} <i>·</i> ${safe(track.album)}</p></div>${button('toggle-favorite', 'heart', track.favorite ? 'favorite-on np-like' : 'np-like', track.favorite ? 'Remove from favorites' : 'Add to favorites')}` : `<div><h2>Ready when you are.</h2><p>Add local music to put a record on.</p></div>`}</div><div class="np-scrub"><span class="seek-current">${fmt(audio.currentTime || 0)}</span><input type="range" min="0" max="${audio.duration || 1}" value="${audio.currentTime || 0}" data-seek aria-label="Track position"><span class="seek-duration">${fmt(audio.duration || 0)}</span></div><div class="np-controls">${button('shuffle', 'shuffle', shuffled ? 'selected' : '', 'Shuffle')}${button('previous', 'prev', '', 'Previous')}${button('toggle-play', playing ? 'pause' : 'play', 'play-main', 'Play or pause')}${button('next', 'next', '', 'Next')}${button('repeat', 'repeat', repeat !== 'off' ? 'selected' : '', `Repeat ${repeat}`)}</div><div class="np-shortcuts">${button('panel:Lyrics', 'lyrics', '', 'Lyrics')}${button('panel:Up Next', 'queue', '', 'Queue')}${button('panel:Equalizer', 'tune', '', 'Equalizer')}</div></div></section>`;
}
function libraryLanding(items: Track[]) {
  const categories = [
    ['Playlists', 'playlist', playlists.length ? `${playlists.length} collections` : 'Create a collection'],
    ['Artists', 'artist', `${new Set(items.map(track => track.artist)).size} artists`],
    ['Albums', 'album', `${new Set(items.map(track => track.album)).size} albums`],
    ['Songs', 'music', `${items.length} songs`],
    ['Downloads', 'download', 'Local audio files'],
  ];
  return `<div class="category-list">${categories.map(([name, glyph, detail]) => `<button type="button" class="category-row" data-library-tab="${name}"><span class="category-glyph">${icon(glyph)}</span><span><strong>${name}</strong><small>${detail}</small></span>${icon('chevron')}</button>`).join('')}</div><section class="section-block library-recent"><div class="section-heading"><div><span class="eyebrow">FRESH OFF THE SHELF</span><h2>Recently Added</h2></div><span class="eyebrow">${items.length} TRACKS</span></div>${trackGrid(items.slice().sort((a, b) => b.added - a.added), 8)}</section>`;
}
function playlistCards(list: Playlist[]) {
  if (!list.length) return `<div class="library-empty"><span class="empty-icon">${icon('playlist')}</span><h2>No playlists yet</h2><p>Give your local songs a sequence of their own.</p>${actionButton('new-playlist', 'Create a playlist', 'plus')}</div>`;
  return `<div class="playlist-grid">${list.map(playlist => `<article class="playlist-card"><button type="button" class="playlist-open" data-view="playlist:${playlist.id}">${cover(tracks.find(track => playlist.trackIds.includes(track.id)), true)}<strong>${safe(playlist.name)}</strong><span>${playlist.trackIds.length} ${playlist.trackIds.length === 1 ? 'song' : 'songs'}</span></button><div class="playlist-card-actions">${button(`delete-playlist:${playlist.id}`, 'trash', 'danger-quiet', 'Delete playlist')}</div></article>`).join('')}</div>`;
}
function libraryPage(items: Track[]) {
  if (view === 'Library' && !libraryTab) return `<section class="library-page view-enter"><header class="library-title"><div><span class="eyebrow">YOUR COLLECTION</span><h1>Library</h1></div><div class="title-actions">${themeButton()}${actionButton('import', 'Add music', 'plus')}</div></header>${libraryLanding(items)}</section>`;
  if (view === 'Playlists') {
    const matches = playlists.filter(playlist => playlist.name.toLocaleLowerCase().includes(searchText.trim().toLocaleLowerCase()));
    return `<section class="library-page view-enter"><header class="library-title"><div><span class="eyebrow">MADE BY YOU</span><h1>Playlists</h1></div><div class="title-actions">${themeButton()}${actionButton('new-playlist', 'New playlist', 'plus')}</div></header>${searchField('Search playlists')}<div class="section-heading"><div><span class="eyebrow">YOUR SEQUENCES</span><h2>${matches.length} ${matches.length === 1 ? 'playlist' : 'playlists'}</h2></div></div>${playlistCards(matches)}</section>`;
  }
  const playlist = currentPlaylist();
  if (playlist) {
    const list = filterTracks(tracks.filter(track => playlist.trackIds.includes(track.id)), searchText);
    return `<section class="library-page view-enter"><header class="library-title"><div><button type="button" class="back-link" data-view="Playlists">${icon('back')} Playlists</button><span class="eyebrow">YOUR SEQUENCE</span><h1>${safe(playlist.name)}</h1></div><div class="title-actions">${themeButton()}${actionButton(`add-songs:${playlist.id}`, 'Add songs', 'plus')}${button(`delete-playlist:${playlist.id}`, 'trash', 'danger-quiet', 'Delete playlist')}</div></header>${searchField('Search songs in this playlist')}<div class="section-heading"><div><span class="eyebrow">${playlist.trackIds.length} SONGS</span><h2>In this playlist</h2></div>${actionButton('play-playlist', 'Play playlist', 'play', 'small-btn')}</div>${trackRows(list, playlist.id)}</section>`;
  }
  const title = libraryTab || 'Songs';
  const visible = filterTracks(items, searchText);
  if (libraryTab === 'Playlists') return `<section class="library-page view-enter"><header class="library-title"><div><button type="button" class="back-link" data-action="library-home">${icon('back')} Library</button><span class="eyebrow">MADE BY YOU</span><h1>Playlists</h1></div><div class="title-actions">${themeButton()}${actionButton('new-playlist', 'New playlist', 'plus')}</div></header>${searchField('Search playlists')}${playlistCards(playlists.filter(item => item.name.toLocaleLowerCase().includes(searchText.trim().toLocaleLowerCase())))}</section>`;
  if (libraryTab === 'Artists') {
    const artists = [...new Set(visible.map(track => track.artist))];
    return `<section class="library-page view-enter"><header class="library-title"><div><button type="button" class="back-link" data-action="library-home">${icon('back')} Library</button><span class="eyebrow">YOUR COLLECTION</span><h1>Artists</h1></div>${themeButton()}</header>${searchField('Search artists and songs')}<div class="artist-grid">${artists.length ? artists.map(artist => `<button type="button" class="artist-card" data-action="search-artist:${encodeURIComponent(artist)}"><span class="artist-disc">${icon('artist')}</span><strong>${safe(artist)}</strong><span>${visible.filter(track => track.artist === artist).length} tracks</span></button>`).join('') : `<div class="library-empty"><h2>No artists found</h2></div>`}</div></section>`;
  }
  if (libraryTab === 'Albums') {
    const albums = [...new Set(visible.map(track => track.album))];
    return `<section class="library-page view-enter"><header class="library-title"><div><button type="button" class="back-link" data-action="library-home">${icon('back')} Library</button><span class="eyebrow">YOUR COLLECTION</span><h1>Albums</h1></div>${themeButton()}</header>${searchField('Search albums and songs')}<div class="album-grid">${albums.map(album => { const track = visible.find(item => item.album === album)!; return `<button type="button" class="album-card" data-action="play-track:${track.id}">${cover(track, true)}<strong>${safe(album)}</strong><span>${safe(track.artist)}</span></button>`; }).join('')}</div></section>`;
  }
  return `<section class="library-page view-enter"><header class="library-title"><div><button type="button" class="back-link" data-action="library-home">${icon('back')} Library</button><span class="eyebrow">YOUR COLLECTION</span><h1>${safe(title)}</h1></div><div class="title-actions">${themeButton()}${actionButton('import', 'Add music', 'plus')}</div></header>${searchField('Search your songs')}<div class="section-heading"><div><span class="eyebrow">${visible.length} TRACKS</span><h2>${libraryTab === 'Downloads' ? 'Local audio' : 'All songs'}</h2></div></div>${trackRows(visible)}</section>`;
}
function browsePage(items: Track[]) {
  const list = filterTracks(items, searchText);
  return `<section class="library-page view-enter"><header class="library-title"><div><span class="eyebrow">A WAY INTO YOUR MUSIC</span><h1>Browse</h1><p>Search your imported music and build your own listening path.</p></div><div class="title-actions">${themeButton()}${actionButton('import', 'Add music', 'plus')}</div></header>${searchField('Search titles, artists or albums')}<div class="browse-panels"><button type="button" data-action="browse-songs"><span class="eyebrow">COLLECTION</span><h2>All songs</h2><p>${tracks.length} tracks stored locally</p>${icon('library')}</button><button type="button" data-view="Playlists"><span class="eyebrow">SEQUENCED BY YOU</span><h2>Playlists</h2><p>${playlists.length} personal listening lists</p>${icon('playlist')}</button><button type="button" data-view="Vinyl Deck"><span class="eyebrow">ON THE DECK</span><h2>Now playing</h2><p>${safe(current()?.title || 'Choose a song')}</p>${icon('vinyl')}</button></div><div class="section-heading"><div><span class="eyebrow">IN ROTATION</span><h2>${searchText ? 'Search results' : 'Recently added'}</h2></div></div>${list.length ? trackRows(list) : `<div class="library-empty compact-empty"><span class="empty-icon">${icon('search')}</span><h2>${searchText ? 'No matching songs' : 'Your browse shelf is empty'}</h2><p>${searchText ? 'Try another title, artist or album.' : 'Add music stored on this device to get started.'}</p>${searchText ? '' : actionButton('import', 'Add music', 'plus')}</div>`}</section>`;
}
function miniPlayer() {
  const track = current();
  if (!track) return `<div class="mini-player mini-empty"><span class="mini-vinyl">${icon('vinyl')}</span><span class="track-text"><strong>Your next record is waiting</strong><small>Add local music to listen.</small></span>${button('import', 'plus', 'mini-control', 'Add music')}</div>`;
  return `<div class="mini-player"><button type="button" class="mini-art-button" data-action="open-vinyl" aria-label="Open Vinyl Deck">${cover(track)}</button><button type="button" class="mini-track" data-action="open-vinyl"><strong>${safe(track.title)}</strong><span>${safe(track.artist)}</span></button>${button('show-fullscreen', 'expand', 'mini-control', 'Full-screen vinyl')}${button('toggle-play', playing ? 'pause' : 'play', 'mini-play', playing ? 'Pause' : 'Play')}</div><div class="mini-progress"><input type="range" min="0" max="${audio.duration || 1}" value="${audio.currentTime || 0}" data-seek aria-label="Track position"><span class="mini-progress-fill" style="width:${audio.duration ? Math.max(0, Math.min(100, audio.currentTime / audio.duration * 100)) : 0}%"></span></div>`;
}
function fullscreenPlayer() {
  const track = current();
  return `<section class="fullscreen-player" role="dialog" aria-modal="true" aria-label="Full-screen vinyl player"><button type="button" class="fullscreen-close" data-action="close-fullscreen" aria-label="Close full-screen player">${icon('close')}</button><div class="fullscreen-content"><h1>${safe(track?.title || 'Crimson Spin')}</h1><p>${safe(track?.artist || 'Add a local record to begin')}</p><div class="fullscreen-vinyl ${playing ? 'spinning' : ''}">${rowArtwork(track)}<span class="fullscreen-spindle"></span></div></div></section>`;
}
function shell() {
  const activePlaylist = currentPlaylist();
  const allSongs = tracks;
  const visible = view === 'Browse' ? filterTracks(allSongs, searchText) : allSongs;
  const navs = [
    navButton('Listen Now', 'home'),
    navButton('Browse', 'browse'),
    navButton('Vinyl Deck', 'vinyl'),
    navButton('Library', 'library'),
    navButton('Playlists', 'playlist'),
  ].join('');
  let center = '';
  if (view === 'Listen Now') center = homePage(allSongs);
  else if (view === 'Vinyl Deck') center = nowPlaying(current());
  else if (view === 'Library' || view === 'Playlists' || activePlaylist) center = libraryPage(allSongs);
  else center = browsePage(visible);
  const track = current();
  const progress = track && audio.duration ? Math.max(0, Math.min(100, audio.currentTime / audio.duration * 100)) : 0;
  const transport = `<footer class="transport"><div class="transport-track">${track ? `${cover(track)}<div class="track-text"><strong>${safe(track.title)}</strong><span>${safe(track.artist)}</span></div>${button('toggle-favorite', 'heart', track.favorite ? 'favorite-on' : '', track.favorite ? 'Remove from favorites' : 'Add to favorites')}` : `<span class="muted">Your local music, in rotation.</span>`}</div><div class="transport-center"><div class="transport-actions">${button('shuffle', 'shuffle', shuffled ? 'selected' : '', 'Shuffle')}${button('previous', 'prev', '', 'Previous')}${button('toggle-play', playing ? 'pause' : 'play', 'play-main', 'Play or pause')}${button('next', 'next', '', 'Next')}${button('repeat', 'repeat', repeat !== 'off' ? 'selected' : '', `Repeat ${repeat}`)}</div><div class="seek-line"><span class="timecode seek-current">${fmt(audio.currentTime || 0)}</span><input type="range" min="0" max="${audio.duration || 1}" value="${audio.currentTime || 0}" data-seek aria-label="Track position"><span class="timecode seek-duration">${fmt(audio.duration || 0)}</span></div></div><div class="transport-tools">${button('panel:Lyrics', 'lyrics', sidePanel === 'Lyrics' ? 'selected' : '', 'Lyrics')}${button('panel:Up Next', 'queue', sidePanel === 'Up Next' ? 'selected' : '', 'Queue')}${button('panel:Equalizer', 'tune', sidePanel === 'Equalizer' ? 'selected' : '', 'Equalizer')}${button('show-fullscreen', 'expand', '', 'Full-screen vinyl')}</div></footer>`;
  const mobilePanel = mobilePanelOpen ? `<div class="mobile-panel-backdrop" data-action="close-mobile-panel"><section class="mobile-panel-sheet"><header><strong>${sidePanel}</strong>${button('close-mobile-panel', 'close', '', 'Close panel')}</header>${panelContents()}</section></div>` : '';
  return `<div class="app-shell ${expandedPlayer ? 'is-fullscreen' : ''}" data-theme="${theme}">
    <aside class="sidebar"><div class="brand"><div class="brand-mark"><span></span><i></i></div><span>CRIMSON<br><b>SPIN</b></span></div>${actionButton('import', 'Add music', 'plus', 'add-music')}<div class="nav-label">YOUR MUSIC</div><nav>${navs}</nav><div class="sidebar-playlists"><div class="nav-label">PLAYLISTS ${button('new-playlist', 'plus', 'tiny-plus', 'Create playlist')}</div>${playlists.length ? playlists.slice(0, 6).map(playlist => `<button type="button" class="playlist-link ${view === `playlist:${playlist.id}` ? 'active' : ''}" data-view="playlist:${playlist.id}">${safe(playlist.name)}</button>`).join('') : '<span class="sidebar-empty">Your playlists appear here</span>'}</div><div class="local-note"><span class="local-dot"></span><span>LOCAL LIBRARY<br><small>Music stays on this device</small></span></div></aside>
    <main class="main-column"><header class="topbar"><div class="crumb">${icon('vinyl')}<span>${safe(activePlaylist?.name || view)}</span></div><div class="top-actions"><span class="local-pill"><span></span> ON DEVICE</span>${themeButton()}${button('import', 'plus', 'top-add', 'Add music')}</div></header><div class="scroll-content" id="scroll-content">${center}</div>${transport}</main>
    <aside class="right-panel"><header class="panel-head"><div class="panel-tabs"><button type="button" class="panel-tab ${sidePanel === 'Up Next' ? 'on' : ''}" data-action="panel:Up Next">Up Next</button><button type="button" class="panel-tab ${sidePanel === 'Lyrics' ? 'on' : ''}" data-action="panel:Lyrics">Lyrics</button><button type="button" class="panel-tab ${sidePanel === 'Equalizer' ? 'on' : ''}" data-action="panel:Equalizer">EQ</button></div>${button('clear-queue', 'close', 'clear-btn', 'Clear queue')}</header>${panelContents()}</aside>
    <div class="mobile-mini ${track ? '' : 'without-track'}">${miniPlayer()}</div><nav class="mobile-tabs" aria-label="Primary navigation">${[['Listen Now', 'home', 'Listen'], ['Browse', 'browse', 'Browse'], ['Library', 'library', 'Library']].map(([destination, glyph, label]) => `<button type="button" data-view="${destination}" class="${view === destination || ((view === 'Playlists' || view.startsWith('playlist:')) && destination === 'Library') ? 'active' : ''}">${icon(glyph)}<span>${label}</span></button>`).join('')}</nav>
    <input id="file-input" type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus" multiple hidden>${mobilePanel}${modalMarkup()}${expandedPlayer ? fullscreenPlayer() : ''}
  </div>`;
}

function render(preserveSearch = false) {
  const search = preserveSearch ? $('[data-search]') as HTMLInputElement | null : null;
  const hadFocus = Boolean(search && document.activeElement === search);
  const selection = hadFocus ? search!.selectionStart : null;
  const scroll = $('#scroll-content')?.scrollTop || 0;
  document.documentElement.dataset.theme = theme;
  const root = $('#app');
  if (!root) return;
  root.innerHTML = shell();
  const nextSearch = $('[data-search]') as HTMLInputElement | null;
  if (hadFocus && nextSearch) {
    nextSearch.focus();
    if (selection !== null) nextSearch.setSelectionRange(selection, selection);
  }
  const scrollContent = $('#scroll-content');
  if (scrollContent) scrollContent.scrollTop = scroll;
  const position = audio.currentTime || 0;
  document.querySelectorAll<HTMLInputElement>('[data-seek]').forEach(input => {
    if (!seekChanging) {
      input.max = String(audio.duration || 1);
      input.value = String(position);
    }
  });
}

async function loadLibrary() {
  try {
    [tracks, playlists] = await Promise.all([all<Track>('tracks'), all<Playlist>('playlists')]);
    tracks.sort((a, b) => b.added - a.added);
    queue = tracks.map(track => track.id);
    render();
  } catch (error) {
    console.error('Could not load Crimson Spin library', error);
    notice('Local library storage is unavailable in this WebView.');
  }
}
function activateTrack(id: string, autoplay = true) {
  const track = tracks.find(item => item.id === id);
  if (!track) return;
  audio.pause();
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentId = id;
  currentUrl = URL.createObjectURL(track.blob);
  audio.src = currentUrl;
  audio.currentTime = 0;
  if (!queue.includes(id)) queue.unshift(id);
  render();
  if (autoplay) void playAudio();
}
async function playAudio() {
  try {
    if (!currentId && tracks.length) activateTrack(tracks[0].id, false);
    if (!currentId) { notice('Add local music to start listening.'); return; }
    if (!audioContext && typeof AudioContext !== 'undefined') {
      audioContext = new AudioContext();
      const source = audioContext.createMediaElementSource(audio);
      const low = audioContext.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220;
      const mid = audioContext.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1100; mid.Q.value = 0.7;
      const high = audioContext.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 5000;
      source.connect(low); low.connect(mid); mid.connect(high); high.connect(audioContext.destination);
      eqFilters = [low, mid, high]; applyEQ();
    }
    if (audioContext) await audioContext.resume();
    await audio.play();
    playing = true;
    render();
  } catch (error) {
    console.error('Audio playback failed', error);
    notice('This device could not decode that audio file.');
  }
}
function togglePlay() {
  if (playing) { audio.pause(); playing = false; render(); }
  else void playAudio();
}
function nextTrack(manual = false) {
  if (repeat === 'one' && !manual && currentId) { audio.currentTime = 0; void playAudio(); return; }
  const validQueue = queue.filter(id => tracks.some(track => track.id === id));
  const index = validQueue.indexOf(currentId);
  let next = index >= 0 ? validQueue[index + 1] : validQueue[0];
  if (shuffled) {
    const choices = tracks.map(track => track.id).filter(id => id !== currentId);
    next = choices[Math.floor(Math.random() * choices.length)];
  }
  if (!next && repeat === 'all' && tracks.length) next = shuffled ? tracks[Math.floor(Math.random() * tracks.length)].id : tracks[0].id;
  if (next) activateTrack(next);
  else { audio.pause(); playing = false; render(); }
}
function previousTrack() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  const validQueue = queue.filter(id => tracks.some(track => track.id === id));
  const index = validQueue.indexOf(currentId);
  const previous = validQueue[Math.max(0, index - 1)];
  if (previous && previous !== currentId) activateTrack(previous);
  else audio.currentTime = 0;
}
function applyEQ() { eqFilters.forEach((filter, index) => { filter.gain.value = eqValues[index]; }); }
async function importFiles(files: FileList | File[]) {
  let added = 0;
  for (const file of Array.from(files)) {
    if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(file.name)) continue;
    const track = trackFromFile(file);
    tracks.unshift(track);
    queue.push(track.id);
    await put('tracks', track);
    added++;
  }
  render();
  notice(added ? `${added} ${added === 1 ? 'song' : 'songs'} added to your device.` : 'No supported audio files were selected.');
}
function openCreatePlaylist(addTrackId?: string) {
  modal = { kind: 'new-playlist', addTrackId };
  render();
  window.setTimeout(() => ($('#playlist-name') as HTMLInputElement | null)?.focus(), 30);
}
async function createPlaylist(name: string, addTrackId?: string) {
  const clean = name.trim();
  if (!clean) { notice('Enter a playlist name.'); return; }
  if (playlists.some(playlist => playlist.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) { notice('A playlist with that name already exists.'); return; }
  const playlist: Playlist = { id: crypto.randomUUID(), name: clean, trackIds: addTrackId ? [addTrackId] : [] };
  playlists.unshift(playlist);
  await put('playlists', playlist);
  modal = null;
  modalSelection.clear();
  view = `playlist:${playlist.id}`;
  searchText = '';
  render();
  notice(addTrackId ? 'Playlist created and song added.' : 'Playlist created. Add songs from your library.');
}
async function addTrackToPlaylist(trackId: string, playlistId: string) {
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) return;
  playlist.trackIds = addTrackIds(playlist.trackIds, [trackId]);
  await put('playlists', playlist);
  modal = null;
  render();
  notice(`Added to ${playlist.name}.`);
}
async function addSelectedTracks() {
  if (!modal || modal.kind !== 'add-songs') return;
  const playlistId = modal.playlistId;
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) { modal = null; render(); return; }
  playlist.trackIds = addTrackIds(playlist.trackIds, [...modalSelection]);
  await put('playlists', playlist);
  const count = modalSelection.size;
  modal = null;
  modalSelection.clear();
  render();
  notice(`${count} ${count === 1 ? 'song' : 'songs'} added to ${playlist.name}.`);
}
async function deleteTrack(trackId: string) {
  const wasCurrent = currentId === trackId;
  const state = removeTrackFromState(tracks, playlists, queue, trackId);
  tracks = state.tracks;
  playlists = state.playlists;
  queue = state.queue;
  await del('tracks', trackId);
  await Promise.all(playlists.map(playlist => put('playlists', playlist)));
  if (wasCurrent) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = '';
    currentId = '';
    playing = false;
  }
  modal = null;
  render();
  notice('Song removed from Crimson Spin. The original file is untouched.');
}
async function deletePlaylist(playlistId: string) {
  const playlist = playlists.find(item => item.id === playlistId);
  playlists = playlists.filter(item => item.id !== playlistId);
  await del('playlists', playlistId);
  if (view === `playlist:${playlistId}`) view = 'Playlists';
  modal = null;
  render();
  notice(playlist ? `Deleted ${playlist.name}.` : 'Playlist deleted.');
}
function setView(nextView: string) {
  view = nextView;
  searchText = '';
  if (nextView === 'Library') libraryTab = '';
  if (nextView === 'Playlists') libraryTab = 'Playlists';
  mobilePanelOpen = false;
  render();
}
function route(action: string) {
  if (action === 'import') { ($('#file-input') as HTMLInputElement | null)?.click(); return; }
  if (action === 'toggle-play') { togglePlay(); return; }
  if (action === 'previous') { previousTrack(); return; }
  if (action === 'next') { nextTrack(true); return; }
  if (action === 'shuffle') { shuffled = !shuffled; render(); return; }
  if (action === 'repeat') { repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'; render(); return; }
  if (action === 'toggle-theme') { theme = theme === 'light' ? 'dark' : 'light'; localStorage.setItem('crimson-spin-theme', theme); render(); return; }
  if (action === 'show-fullscreen') { expandedPlayer = true; view = 'Vinyl Deck'; render(); return; }
  if (action === 'close-fullscreen') { expandedPlayer = false; render(); return; }
  if (action === 'open-vinyl') { setView('Vinyl Deck'); return; }
  if (action === 'new-playlist') { openCreatePlaylist(); return; }
  if (action === 'new-playlist-from-track') { const trackId = modal?.kind === 'pick-playlist' ? modal.trackId : undefined; openCreatePlaylist(trackId); return; }
  if (action === 'close-modal') { modal = null; modalSelection.clear(); render(); return; }
  if (action === 'close-mobile-panel') { mobilePanelOpen = false; render(); return; }
  if (action === 'clear-search') { searchText = ''; render(); ($('[data-search]') as HTMLInputElement | null)?.focus(); return; }
  if (action === 'library-home') { view = 'Library'; libraryTab = ''; searchText = ''; render(); return; }
  if (action === 'browse-songs') { view = 'Library'; libraryTab = 'Songs'; searchText = ''; render(); return; }
  if (action === 'play-playlist') { const playlist = currentPlaylist(); const first = playlist?.trackIds.find(id => tracks.some(track => track.id === id)); if (first) { queue = playlist!.trackIds.filter(id => tracks.some(track => track.id === id)); activateTrack(first); } else notice('Add songs to this playlist first.'); return; }
  if (action === 'toggle-favorite') { const track = current(); if (!track) return; track.favorite = !track.favorite; void put('tracks', track); render(); notice(track.favorite ? 'Added to favorites.' : 'Removed from favorites.'); return; }
  if (action === 'clear-queue') { queue = currentId ? [currentId] : []; render(); return; }
  if (action === 'reset-eq') { eqValues = [0, 0, 0]; applyEQ(); render(); return; }
  if (action.startsWith('panel:')) { sidePanel = action.slice(6) as Panel; mobilePanelOpen = window.innerWidth <= 760; render(); return; }
  if (action.startsWith('play-track:')) { activateTrack(action.slice(11)); return; }
  if (action.startsWith('queue:')) { const id = action.slice(6); if (!queue.includes(id)) queue.push(id); sidePanel = 'Up Next'; render(); notice('Added to Up Next.'); return; }
  if (action.startsWith('remove-queue:')) { queue = queue.filter(id => id !== action.slice(13)); render(); return; }
  if (action.startsWith('move-up:')) { const index = Number(action.slice(8)); queue = moveItem(queue, index, Math.max(0, index - 1)); render(); return; }
  if (action.startsWith('playlist-add:')) { const trackId = action.slice(13); if (!playlists.length) { openCreatePlaylist(trackId); return; } modal = { kind: 'pick-playlist', trackId }; render(); return; }
  if (action.startsWith('choose-playlist:')) { const playlistId = action.slice(16); const trackId = modal?.kind === 'pick-playlist' ? modal.trackId : ''; if (trackId) void addTrackToPlaylist(trackId, playlistId); return; }
  if (action.startsWith('add-songs:')) { modal = { kind: 'add-songs', playlistId: action.slice(10) }; modalSelection.clear(); render(); return; }
  if (action.startsWith('toggle-picker:')) { const id = action.slice(14); if (modalSelection.has(id)) modalSelection.delete(id); else modalSelection.add(id); render(); return; }
  if (action === 'add-selected') { void addSelectedTracks(); return; }
  if (action.startsWith('delete-track:')) { modal = { kind: 'delete-track', trackId: action.slice(13) }; render(); return; }
  if (action.startsWith('confirm-delete-track:')) { void deleteTrack(action.slice(21)); return; }
  if (action.startsWith('remove-from-playlist:')) { const playlist = currentPlaylist(); const id = action.slice(21); if (playlist) { playlist.trackIds = playlist.trackIds.filter(trackId => trackId !== id); void put('playlists', playlist); render(); notice('Removed from this playlist.'); } return; }
  if (action.startsWith('delete-playlist:')) { modal = { kind: 'delete-playlist', playlistId: action.slice(16) }; render(); return; }
  if (action.startsWith('confirm-delete-playlist:')) { void deletePlaylist(action.slice(24)); return; }
  if (action.startsWith('search-artist:')) { searchText = decodeURIComponent(action.slice(14)); view = 'Browse'; render(); return; }
}

document.addEventListener('click', event => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action],[data-view],[data-library-tab],[data-backdrop]');
  if (!target) return;
  if (target.hasAttribute('data-backdrop')) {
    if (event.target === target) { modal = null; modalSelection.clear(); render(); }
    return;
  }
  if (target.dataset.action) { route(target.dataset.action); return; }
  if (target.dataset.view) { setView(target.dataset.view); return; }
  if (target.dataset.libraryTab) { view = 'Library'; libraryTab = target.dataset.libraryTab; searchText = ''; render(); }
});
document.addEventListener('submit', event => {
  const form = event.target as HTMLFormElement;
  if (form.id !== 'playlist-form') return;
  event.preventDefault();
  const name = new FormData(form).get('name');
  const addTrackId = modal?.kind === 'new-playlist' ? modal.addTrackId : undefined;
  void createPlaylist(String(name || ''), addTrackId);
});
document.addEventListener('change', event => {
  const target = event.target as HTMLInputElement;
  if (target.id === 'file-input' && target.files) { void importFiles(target.files); target.value = ''; }
  if (target.matches('[data-eq]')) { eqValues[Number(target.dataset.eq)] = Number(target.value); applyEQ(); render(); }
});
document.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  if (target.matches('[data-search]')) { searchText = target.value; render(true); return; }
  if (target.matches('[data-seek]')) {
    seekChanging = true;
    audio.currentTime = Number(target.value);
    document.querySelectorAll<HTMLInputElement>('[data-seek]').forEach(input => { input.value = target.value; });
    seekChanging = false;
    return;
  }
  if (target.matches('[data-eq]')) {
    eqValues[Number(target.dataset.eq)] = Number(target.value);
    applyEQ();
    const output = target.parentElement?.querySelector('small');
    if (output) output.textContent = `${Number(target.value) > 0 ? '+' : ''}${target.value} dB`;
  }
});
audio.addEventListener('loadedmetadata', () => {
  const track = current();
  if (track && Number.isFinite(audio.duration)) { track.duration = audio.duration; void put('tracks', track); }
  render();
});
audio.addEventListener('timeupdate', () => {
  const duration = audio.duration || 1;
  const position = audio.currentTime || 0;
  document.querySelectorAll<HTMLInputElement>('[data-seek]').forEach(input => { if (!seekChanging) { input.max = String(duration); input.value = String(position); } });
  document.querySelectorAll<HTMLElement>('.seek-current').forEach(element => { element.textContent = fmt(position); });
  document.querySelectorAll<HTMLElement>('.seek-duration').forEach(element => { element.textContent = fmt(audio.duration || 0); });
  document.querySelectorAll<HTMLElement>('.mini-progress-fill').forEach(element => { element.style.width = `${audio.duration ? Math.max(0, Math.min(100, position / audio.duration * 100)) : 0}%`; });
});
audio.addEventListener('ended', () => nextTrack());
audio.addEventListener('play', () => { playing = true; render(); });
audio.addEventListener('pause', () => { playing = false; render(); });
document.addEventListener('keydown', event => {
  const target = event.target as HTMLElement;
  if (event.key === 'Escape') {
    if (expandedPlayer) { expandedPlayer = false; render(); return; }
    if (modal || mobilePanelOpen) { modal = null; mobilePanelOpen = false; render(); return; }
  }
  if (target.matches('input,textarea')) return;
  if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
  if (event.key === 'ArrowRight' && currentId) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
  if (event.key === 'ArrowLeft' && currentId) audio.currentTime = Math.max(0, audio.currentTime - 5);
});

render();
void loadLibrary();
