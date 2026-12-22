import React, { useEffect, useState } from 'react';
import { t, type LocaleCode } from '../localization/locales';
import { GAME_MODE_LIST } from '../game/rules';
import { computeRankedLeague } from '../game/rankedLeague';
import type {
  LobbyStatePayload,
  PublicLobbySummary,
} from '../game/multiplayerProtocol';
import { fetchPublicLobbies } from '../services/multiplayerClient';
import type { GameModeId } from '../game/types';

interface PublicLobbyModalProps {
  locale: LocaleCode;
  selectedMode: GameModeId;
  callsign: string;
  onChangeCallsign: (next: string) => void;
  connected: boolean;
  rttMs: number | null;
  clientId: string | null;
  activeLobby: LobbyStatePayload | null;
  onQuickMatch: (mode: GameModeId) => void;
  onJoinLobby: (lobbyId: string) => void;
  onLeaveLobby: () => void;
  onToggleReady: (ready: boolean) => void;
  onDeployOnline: () => void;
  onSendChat: (text: string) => void;
  onClose: () => void;
}

export const PublicLobbyModal: React.FC<PublicLobbyModalProps> = ({
  locale,
  selectedMode,
  callsign,
  onChangeCallsign,
  connected,
  rttMs,
  clientId,
  activeLobby,
  onQuickMatch,
  onJoinLobby,
  onLeaveLobby,
  onToggleReady,
  onDeployOnline,
  onSendChat,
  onClose,
}) => {
  const [directory, setDirectory] = useState<PublicLobbySummary[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [loadingDir, setLoadingDir] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [searchMode, setSearchMode] = useState<GameModeId>(selectedMode);

  const refreshDirectory = async () => {
    setLoadingDir(true);
    try {
      const data = await fetchPublicLobbies();
      setDirectory(data.lobbies);
      setOnlineCount(data.onlinePlayers);
    } catch {
      // Keep previous list on transient network error
    } finally {
      setLoadingDir(false);
    }
  };

  useEffect(() => {
    void refreshDirectory();
    const id = window.setInterval(() => {
      void refreshDirectory();
    }, 6000);
    return () => window.clearInterval(id);
  }, [activeLobby?.lobbyId, activeLobby?.players.length]);

  const localPlayer = activeLobby?.players.find((p) => p.id === clientId) ?? null;
  const fedaiPlayers = activeLobby?.players.filter((p) => p.team === 'fedai') ?? [];
  const hostilePlayers = activeLobby?.players.filter((p) => p.team === 'hostile') ?? [];

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    onSendChat(chatDraft);
    setChatDraft('');
  };

  const getModeLabel = (modeId: GameModeId): string => {
    const found = GAME_MODE_LIST.find((m) => m.id === modeId);
    return found ? t(locale, found.nameKey) : modeId;
  };

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      aria-label="Public Online Matchmaking"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-4"
    >
      <div className="tactical-cut w-full max-w-[1040px] max-h-[90vh] overflow-y-auto bg-[#0c1219] border border-[#2dd4bf]/45 p-5 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2
              className="text-xl font-bold tracking-wider text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {t(locale, 'UI_MP_TITLE')}
            </h2>
            <p className="text-xs text-[#94a3b8] mt-0.5 font-mono">
              {t(locale, 'UI_MP_SUBTITLE')}
              {' · '}
              <span className={connected ? 'text-[#2dd4bf]' : 'text-[#f59e0b]'}>
                {connected
                  ? `${onlineCount} ${t(locale, 'UI_MP_ONLINE_COUNT')}${rttMs !== null ? ` · ${rttMs} ms` : ''}`
                  : t(locale, 'UI_MP_CONNECTING')}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tactical-cut-sm px-4 py-2 bg-[#16202b] hover:bg-[#1e2c3b] border border-white/15 text-xs font-mono text-white cursor-pointer whitespace-nowrap"
          >
            {t(locale, 'UI_CTA_CLOSE')}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Quick Match Controls + Live Public Lobbies Directory */}
          <div className="lg:col-span-5 space-y-3">
            {/* Callsign + Mode Quick Match Card */}
            <div className="bg-[#090e15] border border-white/10 p-3.5 space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="mp-callsign-input"
                  className="text-[11px] font-mono uppercase tracking-wider text-[#f59e0b]"
                >
                  {t(locale, 'UI_MP_CALLSIGN')}
                </label>
                <input
                  id="mp-callsign-input"
                  type="text"
                  maxLength={24}
                  value={callsign}
                  onChange={(e) => onChangeCallsign(e.target.value)}
                  placeholder="FEDAI-01"
                  className="w-full px-3 py-2 bg-[#101824] border border-white/15 text-xs font-mono text-white focus:outline-none focus:border-[#2dd4bf]"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {GAME_MODE_LIST.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSearchMode(m.id)}
                    className={`px-2.5 py-2 text-left text-[11px] leading-snug font-mono border cursor-pointer ${
                      searchMode === m.id
                        ? 'bg-[#13252a] border-[#2dd4bf] text-white font-semibold'
                        : 'bg-[#0e1520] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {t(locale, m.nameKey)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="mp-quickmatch-btn"
                onClick={() => onQuickMatch(searchMode)}
                className="tactical-cut-sm w-full py-2.5 px-4 bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] font-bold tracking-wider text-xs cursor-pointer transition-colors"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {t(locale, 'UI_MP_QUICKMATCH_BTN')}
              </button>
            </div>

            {/* Active Public Lobbies List */}
            <div className="bg-[#090e15] border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#cbd5e1]">
                  {t(locale, 'UI_MP_PUBLIC_LOBBIES')}
                </span>
                <button
                  type="button"
                  onClick={() => void refreshDirectory()}
                  className="text-[11px] font-mono text-[#2dd4bf] hover:underline cursor-pointer"
                >
                  {loadingDir ? '...' : t(locale, 'UI_MP_REFRESH')}
                </button>
              </div>

              {directory.length === 0 ? (
                <div className="py-5 text-center text-xs text-[#64748b] border border-dashed border-white/10">
                  {t(locale, 'UI_MP_NO_LOBBIES')}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                  {directory.map((room) => {
                    const isMine = activeLobby?.lobbyId === room.lobbyId;
                    return (
                      <div
                        key={room.lobbyId}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 border text-xs ${
                          isMine
                            ? 'bg-[#13252a] border-[#2dd4bf]'
                            : 'bg-[#0e141d] border-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-white leading-snug">
                            <span className="text-[#2dd4bf]">{room.lobbyId}</span>
                            <span className="text-white/40 mx-1">·</span>
                            <span>{getModeLabel(room.mode)}</span>
                          </div>
                          <div className="text-[11px] text-[#94a3b8] font-mono mt-0.5">
                            {room.playerCount}/{room.maxPlayers} · {room.status === 'in_match' ? t(locale, 'UI_MP_STATUS_LIVE') : t(locale, 'UI_MP_STATUS_OPEN')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isMine || room.playerCount >= room.maxPlayers}
                          onClick={() => onJoinLobby(room.lobbyId)}
                          className={`px-2.5 py-1 text-[11px] font-mono border whitespace-nowrap ${
                            isMine
                              ? 'border-[#2dd4bf]/50 text-[#2dd4bf] cursor-default'
                              : 'border-[#f59e0b]/60 text-[#f59e0b] hover:bg-[#f59e0b]/15 cursor-pointer'
                          }`}
                        >
                          {isMine ? t(locale, 'UI_MP_JOINED') : t(locale, 'UI_MP_JOIN_BTN')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Active Public Room Roster + Chat + Deploy */}
          <div className="lg:col-span-7 bg-[#090e15] border border-white/10 p-4 flex flex-col justify-between gap-3">
            {!activeLobby ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-6 space-y-2">
                <div
                  className="text-base font-bold tracking-wider text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {t(locale, 'UI_MP_EMPTY_ROOM_TITLE')}
                </div>
                <p className="text-xs text-[#94a3b8] max-w-md leading-relaxed">
                  {t(locale, 'UI_MP_EMPTY_ROOM_DESC')}
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {/* Active Room Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                    <div>
                      <div
                        className="text-sm font-bold text-[#2dd4bf] tracking-wider"
                        style={{ fontFamily: 'var(--font-display)' }}
                        data-testid="mp-active-lobby-id"
                      >
                        {activeLobby.lobbyId} · {getModeLabel(activeLobby.mode)}
                      </div>
                      <div className="text-[11px] font-mono text-[#94a3b8]">
                        {activeLobby.players.length}/{activeLobby.maxPlayers} {t(locale, 'UI_MP_PLAYERS')} ·{' '}
                        {t(locale, 'UI_MP_BOT_BACKFILL_NOTE')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onLeaveLobby}
                      className="px-2.5 py-1 text-[11px] font-mono border border-white/15 text-[#94a3b8] hover:text-white cursor-pointer"
                    >
                      {t(locale, 'UI_MP_LEAVE_BTN')}
                    </button>
                  </div>

                  {/* Two-Team Roster Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-[#0d1520] border border-[#2dd4bf]/30 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-mono font-bold text-[#2dd4bf] tracking-wider">
                        {t(locale, 'UI_MP_TEAM_FEDAI')} ({fedaiPlayers.length})
                      </div>
                      {fedaiPlayers.map((p) => {
                        const league = computeRankedLeague(p.rankedPoints);
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between text-xs font-mono bg-[#0a1018] px-2 py-1.5 border border-white/5"
                          >
                            <span className="text-white truncate">
                              {p.callsign}
                              {p.id === clientId ? ' ★' : ''}
                            </span>
                            <span className="text-[10px] shrink-0" style={{ color: league.tier.colorHex }}>
                              {p.rankedPoints} RP
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-[#150f14] border border-[#ef4444]/30 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-mono font-bold text-[#f87171] tracking-wider">
                        {t(locale, 'UI_MP_TEAM_HOSTILE')} ({hostilePlayers.length})
                      </div>
                      {hostilePlayers.length === 0 ? (
                        <div className="text-[11px] text-[#64748b] py-2 font-mono">
                          {t(locale, 'UI_MP_AWAITING_OPPONENTS')}
                        </div>
                      ) : (
                        hostilePlayers.map((p) => {
                          const league = computeRankedLeague(p.rankedPoints);
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between text-xs font-mono bg-[#110c10] px-2 py-1.5 border border-white/5"
                            >
                              <span className="text-white truncate">
                                {p.callsign}
                                {p.id === clientId ? ' ★' : ''}
                              </span>
                              <span className="text-[10px] shrink-0" style={{ color: league.tier.colorHex }}>
                                {p.rankedPoints} RP
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Real-Time WebSocket Lobby Chat */}
                  <div className="bg-[#0b1018] border border-white/10 p-2.5 space-y-2">
                    <div className="h-24 overflow-y-auto space-y-1 text-xs font-mono pr-1">
                      {activeLobby.chat.length === 0 ? (
                        <div className="text-[#475569] text-[11px]">
                          {t(locale, 'UI_MP_CHAT_PLACEHOLDER')}
                        </div>
                      ) : (
                        activeLobby.chat.map((c) => (
                          <div key={c.id} className="leading-snug">
                            <span className={c.team === 'fedai' ? 'text-[#2dd4bf]' : 'text-[#f87171]'}>
                              {c.callsign}:
                            </span>{' '}
                            <span className="text-[#e2e8f0]">{c.text}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <form onSubmit={handleChatSubmit} className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={140}
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        placeholder={t(locale, 'UI_MP_CHAT_INPUT')}
                        className="flex-1 px-2.5 py-1.5 bg-[#101824] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#2dd4bf]"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-[#16202b] border border-white/15 text-xs font-mono text-white hover:border-[#2dd4bf] cursor-pointer"
                      >
                        {t(locale, 'UI_MP_CHAT_SEND')}
                      </button>
                    </form>
                  </div>
                </div>

                {/* Launch Controls */}
                <div className="flex items-center gap-2.5 pt-1">
                  {localPlayer && (
                    <button
                      type="button"
                      onClick={() => onToggleReady(!localPlayer.ready)}
                      className={`px-3.5 py-2.5 text-xs font-mono border cursor-pointer whitespace-nowrap ${
                        localPlayer.ready
                          ? 'bg-[#13252a] border-[#2dd4bf] text-[#2dd4bf]'
                          : 'bg-[#101824] border-white/15 text-[#94a3b8]'
                      }`}
                    >
                      {localPlayer.ready ? t(locale, 'UI_MP_READY_ON') : t(locale, 'UI_MP_READY_OFF')}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="mp-deploy-online-btn"
                    onClick={onDeployOnline}
                    className="tactical-cut flex-1 py-2.5 px-5 bg-[#f59e0b] hover:bg-[#fbbf24] text-[#090d13] font-bold tracking-wider text-xs sm:text-sm cursor-pointer transition-colors"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {t(locale, 'UI_MP_DEPLOY_LIVE')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
