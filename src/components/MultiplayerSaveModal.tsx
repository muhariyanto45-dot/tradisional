import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Cloud,
  Download,
  HardDrive,
  LogIn,
  LogOut,
  Send,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  CloudWorldSummary,
  deleteCloudWorld,
  listCloudWorlds,
  loadWorldFromCloud,
  saveWorldToCloud,
  signInWithGoogle,
  signOutPlayer,
} from '../services/firebaseService';
import {
  deleteLocalSave,
  exportWorldFile,
  listLocalSaves,
  LocalSavedWorldEntry,
  parseImportedWorldFile,
  saveWorldLocally,
} from '../services/localSaveService';
import { ChatMessage } from '../services/multiplayerClient';
import { WorldData } from '../types/game';

interface MultiplayerSaveModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWorld: WorldData;
  user: User | null;
  roomCode: string | null;
  remotePlayerNames: string[];
  chatMessages: ChatMessage[];
  onHostRoom: (playerName: string) => Promise<void>;
  onJoinRoom: (code: string, playerName: string) => Promise<void>;
  onLeaveRoom: () => void;
  onSendChat: (text: string) => void;
  onLoadWorld: (world: WorldData) => void;
  onToast: (msg: string) => void;
}

type ModalTab = 'multiplayer' | 'cloud' | 'local';

export const MultiplayerSaveModal: React.FC<MultiplayerSaveModalProps> = ({
  isOpen,
  onClose,
  currentWorld,
  user,
  roomCode,
  remotePlayerNames,
  chatMessages,
  onHostRoom,
  onJoinRoom,
  onLeaveRoom,
  onSendChat,
  onLoadWorld,
  onToast,
}) => {
  const [tab, setTab] = useState<ModalTab>('multiplayer');
  const [playerName, setPlayerName] = useState(user?.displayName || 'Commander');
  const [joinCode, setJoinCode] = useState('');
  const [chatText, setChatText] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [cloudWorlds, setCloudWorlds] = useState<CloudWorldSummary[]>([]);
  const [localSaves, setLocalSaves] = useState<LocalSavedWorldEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalSaves(listLocalSaves());
    if (user) {
      setPlayerName((prev) => (prev === 'Commander' && user.displayName ? user.displayName : prev));
      void listCloudWorlds()
        .then(setCloudWorlds)
        .catch((e) => setErrMsg(e instanceof Error ? e.message : 'Failed to list cloud worlds.'));
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleHost = async () => {
    setErrMsg(null);
    setBusy(true);
    try {
      await onHostRoom(playerName || 'Commander');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to host multiplayer room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (!joinCode.trim()) return;
    setErrMsg(null);
    setBusy(true);
    try {
      await onJoinRoom(joinCode.trim(), playerName || 'Explorer');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to join room.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudSave = async () => {
    setErrMsg(null);
    setBusy(true);
    try {
      await saveWorldToCloud(currentWorld, visibility);
      const updated = await listCloudWorlds();
      setCloudWorlds(updated);
      onToast(`Saved "${currentWorld.name}" to cloud.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Cloud save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudLoad = async (id: string) => {
    setErrMsg(null);
    setBusy(true);
    try {
      const world = await loadWorldFromCloud(id);
      onLoadWorld(world);
      onClose();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Failed to load cloud world.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudDelete = async (id: string) => {
    setErrMsg(null);
    setBusy(true);
    try {
      await deleteCloudWorld(id);
      setCloudWorlds((prev) => prev.filter((w) => w.id !== id));
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Failed to delete cloud world.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setErrMsg(null);
    try {
      const imported = await parseImportedWorldFile(file);
      onLoadWorld(imported);
      onToast(`Imported "${imported.name}"`);
      onClose();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Invalid world file.');
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <h2 className="text-lg font-display font-bold text-slate-100">
            Multiplayer Rooms &amp; World Persistence
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('multiplayer')}
              className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'multiplayer' ? 'bg-slate-800 text-amber-400' : 'text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              WebSocket Room
            </button>
            <button
              type="button"
              onClick={() => setTab('cloud')}
              className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'cloud' ? 'bg-slate-800 text-amber-400' : 'text-slate-400'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              Cloud Worlds
            </button>
            <button
              type="button"
              onClick={() => setTab('local')}
              className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'local' ? 'bg-slate-800 text-amber-400' : 'text-slate-400'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              Local &amp; Export
            </button>
          </div>

          {errMsg && (
            <div className="px-3 py-2 rounded-lg bg-red-950/60 border border-red-700/70 text-xs text-red-200">
              {errMsg}
            </div>
          )}

          {tab === 'multiplayer' && (
            <div className="space-y-4">
              {!roomCode ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Commander Name</label>
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-100">Host Current Map</div>
                      <p className="text-[11px] text-slate-400">
                        Opens a live synced WebSocket session for "{currentWorld.name}".
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleHost()}
                        className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Create Room
                      </button>
                    </div>
                    <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-100">Join by Room Code</div>
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="6-CHAR CODE"
                        maxLength={6}
                        className="w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-700 font-mono text-xs text-slate-100 uppercase"
                      />
                      <button
                        type="button"
                        disabled={busy || joinCode.trim().length < 4}
                        onClick={() => void handleJoin()}
                        className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Join Room
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800">
                    <div>
                      <div className="text-xs text-slate-400">Active Room Code</div>
                      <div className="font-mono text-lg font-bold text-amber-400">{roomCode}</div>
                    </div>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="px-3 py-1.5 rounded-lg bg-red-950/70 hover:bg-red-900 text-red-200 text-xs font-medium cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </div>

                  <div className="text-xs text-slate-300">
                    Connected Players ({remotePlayerNames.length + 1}): {playerName} (You)
                    {remotePlayerNames.length > 0 ? `, ${remotePlayerNames.join(', ')}` : ''}
                  </div>

                  <div className="h-44 overflow-y-auto rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1.5">
                    {chatMessages.length === 0 ? (
                      <div className="text-xs text-slate-500">No messages yet. Share the room code to collaborate!</div>
                    ) : (
                      chatMessages.map((m) => (
                        <div key={m.id} className="text-xs">
                          <span className="font-semibold" style={{ color: m.color }}>
                            {m.senderName}:{' '}
                          </span>
                          <span className="text-slate-200">{m.text}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatText.trim()) return;
                      onSendChat(chatText);
                      setChatText('');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Send message to room..."
                      className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {tab === 'cloud' && (
            <div className="space-y-4">
              {!user ? (
                <div className="p-6 rounded-lg bg-slate-950 border border-slate-800 text-center space-y-3">
                  <p className="text-sm text-slate-300">
                    Sign in with Google to save custom converted worlds to Firestore and load them across sessions.
                  </p>
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    Sign in with Google
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-xs">
                      <span className="text-slate-400">Signed in as </span>
                      <span className="font-semibold text-slate-100">{user.displayName || user.email}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void signOutPlayer()}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-300">Visibility:</span>
                      <select
                        value={visibility}
                        onChange={(e) => setVisibility(e.target.value as 'private' | 'public')}
                        className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200"
                      >
                        <option value="private">Private</option>
                        <option value="public">Public Gallery</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCloudSave()}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer"
                    >
                      Save Current World
                    </button>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {cloudWorlds.length === 0 ? (
                      <div className="text-xs text-slate-500 text-center py-4">
                        No saved cloud worlds found yet.
                      </div>
                    ) : (
                      cloudWorlds.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100 truncate">{w.name}</div>
                            <div className="text-[11px] font-mono text-slate-400 truncate">
                              {w.originLabel} · 1:{w.scaleRatio} · {w.visibility}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCloudLoad(w.id)}
                              className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-amber-400 font-medium cursor-pointer"
                            >
                              Load
                            </button>
                            {w.ownerId === user.uid && (
                              <button
                                type="button"
                                onClick={() => void handleCloudDelete(w.id)}
                                className="p-1.5 rounded bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 cursor-pointer"
                                aria-label="Delete cloud world"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'local' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const updated = saveWorldLocally(currentWorld);
                    setLocalSaves(updated);
                    onToast(`Saved "${currentWorld.name}" locally.`);
                  }}
                  className="py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Save Locally
                </button>
                <button
                  type="button"
                  onClick={() => exportWorldFile(currentWorld)}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export .pixelworld
                </button>
                <label className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Import File
                  <input
                    type="file"
                    accept=".json,.pixelworld.json"
                    className="hidden"
                    onChange={(e) => void handleImportFile(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {localSaves.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-4">
                    No local browser saves yet.
                  </div>
                ) : (
                  localSaves.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">{entry.name}</div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {entry.originLabel} · 1:{entry.scaleRatio} ·{' '}
                          {new Date(entry.savedAt).toLocaleTimeString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadWorld(entry.world);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-amber-400 font-medium cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => setLocalSaves(deleteLocalSave(entry.id))}
                          className="p-1.5 rounded bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 cursor-pointer"
                          aria-label="Delete local save"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
