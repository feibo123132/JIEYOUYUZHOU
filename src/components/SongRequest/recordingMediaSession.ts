let activeOwner: object | null = null;
const actions = ['play', 'pause', 'stop'] as const;
type Controls = Record<typeof actions[number], MediaSessionActionHandler>;

const getMediaSession = () => typeof navigator === 'undefined' ? undefined : navigator.mediaSession;

const setAction = (session: MediaSession, action: typeof actions[number], handler: MediaSessionActionHandler | null) => {
  try { session.setActionHandler(action, handler); } catch { /* Action unavailable on this device. */ }
};

export const claimRecordingMediaSession = (owner: object, metadata: MediaMetadataInit, controls: Controls) => {
  const session = getMediaSession();
  if (!session) return;
  activeOwner = owner;
  try {
    if (typeof MediaMetadata !== 'undefined') session.metadata = new MediaMetadata(metadata);
  } catch { /* Playback can continue without metadata. */ }
  for (const action of actions) setAction(session, action, controls[action]);
  setRecordingMediaPlaybackState(owner, true);
};

export const setRecordingMediaPlaybackState = (owner: object, playing: boolean) => {
  const session = getMediaSession();
  if (session && activeOwner === owner) {
    try { session.playbackState = playing ? 'playing' : 'paused'; } catch { /* Status is optional. */ }
  }
};

export const clearRecordingMediaSession = (owner: object) => {
  const session = getMediaSession();
  if (!session || activeOwner !== owner) return;
  activeOwner = null;
  for (const action of actions) setAction(session, action, null);
  try {
    session.metadata = null;
    session.playbackState = 'none';
  } catch { /* Status is optional. */ }
};
