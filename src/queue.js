/**
 * Pure, unit-testable playback queue & shuffle/repeat state machine.
 */

export function fisherYatesShuffle(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function createQueueState(trackIds, startId = null, shuffle = false, rng = Math.random) {
  const uniqueIds = [];
  const seen = new Set();
  for (const id of trackIds || []) {
    if (!seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  if (uniqueIds.length === 0) {
    return {
      order: [],
      originalOrder: [],
      shuffle: Boolean(shuffle),
    };
  }

  if (!shuffle) {
    return {
      order: uniqueIds,
      originalOrder: uniqueIds,
      shuffle: false,
    };
  }

  const effectiveStart = startId && seen.has(startId) ? startId : uniqueIds[0];
  const rest = uniqueIds.filter((id) => id !== effectiveStart);
  return {
    order: [effectiveStart, ...fisherYatesShuffle(rest, rng)],
    originalOrder: uniqueIds,
    shuffle: true,
  };
}

export function toggleShuffle(state, currentTrackId = null, rng = Math.random) {
  const nextShuffle = !state.shuffle;
  if (state.originalOrder.length === 0) {
    return { ...state, shuffle: nextShuffle };
  }

  if (nextShuffle) {
    const anchor =
      currentTrackId && state.originalOrder.includes(currentTrackId)
        ? currentTrackId
        : state.order[0];
    const rest = state.originalOrder.filter((id) => id !== anchor);
    return {
      order: [anchor, ...fisherYatesShuffle(rest, rng)],
      originalOrder: [...state.originalOrder],
      shuffle: true,
    };
  }

  return {
    order: [...state.originalOrder],
    originalOrder: [...state.originalOrder],
    shuffle: false,
  };
}

export function cycleRepeat(mode) {
  if (mode === 'off') return 'all';
  if (mode === 'all') return 'one';
  return 'off';
}

export function getNextTrackId(state, currentTrackId, repeatMode = 'off', manual = false) {
  const { order } = state;
  if (!order || order.length === 0) return null;

  if (!manual && repeatMode === 'one' && currentTrackId && order.includes(currentTrackId)) {
    return currentTrackId;
  }

  const idx = order.indexOf(currentTrackId);
  if (idx === -1) return order[0];

  if (idx + 1 < order.length) {
    return order[idx + 1];
  }

  // At the end of the queue
  if (repeatMode === 'all' || manual) {
    return order[0];
  }
  return null;
}

export function getPrevTrackId(state, currentTrackId, repeatMode = 'off', currentTime = 0) {
  const { order } = state;
  if (!order || order.length === 0) return { action: 'none', trackId: null };

  if (Number.isFinite(currentTime) && currentTime > 3) {
    return { action: 'restart', trackId: currentTrackId };
  }

  const idx = order.indexOf(currentTrackId);
  if (idx === -1) {
    return { action: 'play', trackId: order[0] };
  }

  if (idx > 0) {
    return { action: 'play', trackId: order[idx - 1] };
  }

  if (repeatMode === 'all') {
    return { action: 'play', trackId: order[order.length - 1] };
  }

  return { action: 'restart', trackId: order[0] };
}

export function insertPlayNext(state, currentTrackId, trackId) {
  if (!trackId) return state;
  if (trackId === currentTrackId) return state;

  const originalOrder = state.originalOrder.includes(trackId)
    ? [...state.originalOrder]
    : [...state.originalOrder, trackId];

  const filtered = state.order.filter((id) => id !== trackId);
  const currentIdx = filtered.indexOf(currentTrackId);
  if (currentIdx === -1) {
    return { ...state, order: [trackId, ...filtered], originalOrder };
  }
  const nextOrder = [
    ...filtered.slice(0, currentIdx + 1),
    trackId,
    ...filtered.slice(currentIdx + 1),
  ];
  return { ...state, order: nextOrder, originalOrder };
}

export function appendToQueue(state, trackId) {
  if (!trackId) return state;
  if (state.order.includes(trackId)) return state;
  return {
    ...state,
    order: [...state.order, trackId],
    originalOrder: state.originalOrder.includes(trackId)
      ? [...state.originalOrder]
      : [...state.originalOrder, trackId],
  };
}

export function removeFromQueue(state, trackId) {
  if (!trackId) return state;
  return {
    ...state,
    order: state.order.filter((id) => id !== trackId),
    originalOrder: state.originalOrder.filter((id) => id !== trackId),
  };
}

export function clearUpcoming(state, currentTrackId) {
  if (!currentTrackId || !state.order.includes(currentTrackId)) {
    return { ...state, order: [], originalOrder: [] };
  }
  return {
    ...state,
    order: [currentTrackId],
    originalOrder: [currentTrackId],
  };
}
