import { formatTime, formatBytes, renderProgressBar } from './asciiArt.js';

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

export function renderTrackList({
  container,
  tracks,
  currentTrackId,
  isPlaying,
  isFiltering,
  activePlaylistName,
  onSelectTrack,
  onTrackOptions,
  onImportClick,
  onDemoClick,
}) {
  container.replaceChildren();

  if (!tracks || tracks.length === 0) {
    const empty = el('div', 'empty-state');
    empty.append(
      el(
        'pre',
        'empty-ascii',
        '┌──────────────────┐\n│  ♪ ( ^ _ ^ ) ♪   │\n│   [ NO  TAPE ]   │\n└──────────────────┘'
      )
    );
    if (isFiltering) {
      empty.append(el('p', 'empty-title', 'No matching tracks'));
      empty.append(el('p', 'empty-copy', 'Try clearing search or switching back to [ALL].'));
    } else if (activePlaylistName) {
      empty.append(el('p', 'empty-title', `"${activePlaylistName}" is empty`));
      empty.append(el('p', 'empty-copy', 'Add tracks from your library using [···].'));
    } else {
      empty.append(el('p', 'empty-title', 'Local deck is empty'));
      empty.append(
        el(
          'p',
          'empty-copy',
          'Link a folder, pick MP3 files, or drop tracks into music/.'
        )
      );
      const actions = el('div', 'empty-actions');
      const addBtn = el('button', 'px-btn px-btn-primary', '[+ ADD MUSIC]');
      addBtn.type = 'button';
      addBtn.addEventListener('click', onImportClick);
      const demoBtn = el('button', 'px-btn', '[LOAD 8-BIT DEMO]');
      demoBtn.type = 'button';
      demoBtn.addEventListener('click', onDemoClick);
      actions.append(addBtn, demoBtn);
      empty.append(actions);
    }
    container.append(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  tracks.forEach((track, idx) => {
    const isCurrent = track.id === currentTrackId;
    const row = el('div', isCurrent ? 'track-row is-current' : 'track-row');
    row.setAttribute('role', 'listitem');

    const mainBtn = el('button', 'track-row-main');
    mainBtn.type = 'button';
    mainBtn.setAttribute('aria-label', `Play ${track.title} by ${track.artist}`);
    mainBtn.addEventListener('click', () => onSelectTrack(track.id));

    const idxEl = el(
      'span',
      'track-idx tabular',
      isCurrent ? (isPlaying ? '▸' : '▮') : String(idx + 1).padStart(2, '0')
    );

    const meta = el('span', 'track-meta');
    meta.append(el('span', 'track-row-title', track.title));
    meta.append(
      el(
        'span',
        'track-row-sub',
        `${track.artist || 'Unknown'} · ${track.album || 'Local'}`
      )
    );

    mainBtn.append(idxEl, meta);

    if (track.favorite) {
      mainBtn.append(el('span', 'track-fav-mark', '♥'));
    }

    mainBtn.append(el('span', 'track-dur tabular', formatTime(track.duration)));

    const optsBtn = el('button', 'px-btn px-btn-xs', '[···]');
    optsBtn.type = 'button';
    optsBtn.setAttribute('aria-label', `Options for ${track.title}`);
    optsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onTrackOptions(track.id);
    });

    row.append(mainBtn, optsBtn);
    frag.append(row);
  });

  container.append(frag);
}

export function renderPlaylistList({
  container,
  tracks,
  playlists,
  onOpenPlaylist,
  onPlayPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
}) {
  container.replaceChildren();
  const frag = document.createDocumentFragment();

  const items = [
    {
      id: '__all__',
      name: 'ALL TRACKS',
      count: tracks.length,
      smart: true,
    },
    {
      id: '__favs__',
      name: '♥ FAVORITES',
      count: tracks.filter((t) => t.favorite).length,
      smart: true,
    },
    {
      id: '__recent__',
      name: 'RECENTLY PLAYED',
      count: tracks.filter((t) => t.lastPlayedAt > 0).length,
      smart: true,
    },
    ...(playlists || []).map((pl) => ({
      id: pl.id,
      name: pl.name,
      count: (pl.trackIds || []).length,
      smart: false,
    })),
  ];

  items.forEach((item, idx) => {
    const isLast = idx === items.length - 1;
    const card = el('div', item.smart ? 'playlist-card is-smart' : 'playlist-card');
    const main = el('button', 'playlist-main');
    main.type = 'button';
    main.addEventListener('click', () => onOpenPlaylist(item.id));

    const branch = el('span', 'tree-branch', isLast ? '└─' : '├─');
    branch.setAttribute('aria-hidden', 'true');

    const text = el('span', 'playlist-text');
    text.append(el('span', 'playlist-name', item.name));
    text.append(el('span', 'playlist-count tabular', `${item.count} track${item.count === 1 ? '' : 's'}`));

    main.append(branch, text);

    const actions = el('div', 'playlist-actions');
    const playBtn = el('button', 'px-btn px-btn-xs', '[▸]');
    playBtn.type = 'button';
    playBtn.setAttribute('aria-label', `Play ${item.name}`);
    playBtn.disabled = item.count === 0;
    playBtn.addEventListener('click', () => onPlayPlaylist(item.id));
    actions.append(playBtn);

    if (!item.smart) {
      const renameBtn = el('button', 'px-btn px-btn-xs', '[EDT]');
      renameBtn.type = 'button';
      renameBtn.setAttribute('aria-label', `Rename ${item.name}`);
      renameBtn.addEventListener('click', () => onRenamePlaylist(item.id));

      const delBtn = el('button', 'px-btn px-btn-xs px-btn-danger', '[DEL]');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', `Delete ${item.name}`);
      delBtn.addEventListener('click', () => onDeletePlaylist(item.id));

      actions.append(renameBtn, delBtn);
    }

    card.append(main, actions);
    frag.append(card);
  });

  container.append(frag);
}

export function renderQueueList({
  container,
  queueOrder,
  tracksById,
  currentTrackId,
  isPlaying,
  onJump,
  onRemove,
}) {
  container.replaceChildren();

  if (!queueOrder || queueOrder.length === 0) {
    const empty = el('div', 'empty-state');
    empty.append(el('p', 'empty-title', 'Queue is empty'));
    empty.append(el('p', 'empty-copy', 'Pick any track from your library to load the tape.'));
    container.append(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  queueOrder.forEach((id, idx) => {
    const track = tracksById.get(id);
    if (!track) return;
    const isCurrent = id === currentTrackId;
    const row = el('div', isCurrent ? 'track-row is-current' : 'track-row');

    const mainBtn = el('button', 'track-row-main');
    mainBtn.type = 'button';
    mainBtn.addEventListener('click', () => onJump(id));
    mainBtn.append(
      el(
        'span',
        'track-idx tabular',
        isCurrent ? (isPlaying ? '▸' : '▮') : String(idx + 1).padStart(2, '0')
      )
    );
    const meta = el('span', 'track-meta');
    meta.append(el('span', 'track-row-title', track.title));
    meta.append(el('span', 'track-row-sub', track.artist || 'Unknown'));
    mainBtn.append(meta, el('span', 'track-dur tabular', formatTime(track.duration)));

    row.append(mainBtn);
    if (!isCurrent) {
      const rmBtn = el('button', 'px-btn px-btn-xs', '[×]');
      rmBtn.type = 'button';
      rmBtn.setAttribute('aria-label', `Remove ${track.title} from queue`);
      rmBtn.addEventListener('click', () => onRemove(id));
      row.append(rmBtn);
    }
    frag.append(row);
  });

  container.append(frag);
}

export function formatTelemetry(track, playbackRate = 1) {
  if (!track) return '[OFFLINE | LOCAL STORAGE]';
  const fmt = track.format || 'AUDIO';
  const size = formatBytes(track.size || 0);
  const source =
    track.source === 'linked' ? 'LINKED' : track.source === 'bundled' ? 'MUSIC/' : 'LOCAL';
  const spd = `${Number(playbackRate || 1).toFixed(playbackRate === 1 || playbackRate === 2 ? 1 : 2).replace(/\.00$/, '.0')}x`;
  return `[${fmt} | ${size} | ${source} | ${spd}]`;
}

export function formatProgressLine(current, total) {
  return renderProgressBar(current, total, 10);
}
