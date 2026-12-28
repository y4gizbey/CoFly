import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Check,
  Compass,
  Copy,
  DownloadCloud,
  FolderCheck,
  FolderOpen,
  Mic,
  MicOff,
  PersonStanding,
  Plane,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Terminal,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { CrewRole, EnvironmentMode } from '@cofly/protocol';
import { BUILTIN_PROFILES } from '@cofly/simbridge';
import { CoflyClientEngine, type CoflySessionState } from './services/coflyClient';

const LOCAL_RELAY_URL = 'ws://localhost:8787';

type CenterTab = 'COCKPIT' | 'MCDU_SIMBRIEF' | 'RADIOS' | 'CREW_WALKAROUND';

const MCDU_ALPHA = [
  'A', 'B', 'C', 'D', 'E',
  'F', 'G', 'H', 'I', 'J',
  'K', 'L', 'M', 'N', 'O',
  'P', 'Q', 'R', 'S', 'T',
  'U', 'V', 'W', 'X', 'Y',
  'Z', '/', '.', '-', 'CLR',
];
const MCDU_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

export const App: React.FC = () => {
  const engineRef = useRef<CoflyClientEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new CoflyClientEngine('TC-CFL');
  }
  const engine = engineRef.current;

  const [session, setSession] = useState<CoflySessionState>(() => engine.getSnapshotState());
  const [envMode, setEnvMode] = useState<EnvironmentMode>('LOCAL_TEST');
  const [customRelayUrl, setCustomRelayUrl] = useState('ws://');
  const [callsign, setCallsign] = useState('TC-CFL');
  const [selectedAircraft, setSelectedAircraft] = useState(BUILTIN_PROFILES[0].aircraftId);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [activeTab, setActiveTab] = useState<CenterTab>('COCKPIT');
  const [simbriefUser, setSimbriefUser] = useState('');
  const [com1Input, setCom1Input] = useState('');
  const [com2Input, setCom2Input] = useState('');
  const [squawkInput, setSquawkInput] = useState('');

  useEffect(() => engine.subscribe(setSession), [engine]);

  // Spacebar / V ile hızlı PTT (input odakta değilken)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyV' && !e.repeat) {
        engine.setPttPressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyV') {
        engine.setPttPressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [engine]);

  const activeRelayUrl = envMode === 'LOCAL_TEST' ? LOCAL_RELAY_URL : customRelayUrl;

  const activeProfile = useMemo(
    () =>
      BUILTIN_PROFILES.find((p) => p.aircraftId === session.aircraftId) ??
      BUILTIN_PROFILES[0],
    [session.aircraftId]
  );

  const otherActiveCrew = useMemo(
    () =>
      session.peers.filter(
        (p) => p.clientId !== session.clientId && p.role !== 'OBSERVER'
      ),
    [session.peers, session.clientId]
  );

  const handleEnvSwitch = (mode: EnvironmentMode) => {
    setEnvMode(mode);
    if (mode === 'PRODUCTION' && (customRelayUrl === 'ws://' || customRelayUrl === LOCAL_RELAY_URL)) {
      setCustomRelayUrl(`ws://${session.hostLanIp}:8787`);
    }
  };

  const handleCopyRoomCode = async () => {
    if (!session.roomCode) return;
    try {
      await navigator.clipboard.writeText(session.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleCopyHostUrl = async () => {
    try {
      await navigator.clipboard.writeText(`ws://${session.hostLanIp}:8787`);
      setCopiedIp(true);
      setTimeout(() => setCopiedIp(false), 1800);
    } catch {}
  };

  const transportLabel =
    session.metrics.transport === 'P2P_DIRECT'
      ? 'P2P Direct'
      : session.metrics.transport === 'RELAY_WS'
        ? 'CoFly Relay'
        : session.metrics.transport === 'CONNECTING'
          ? 'Bağlanıyor...'
          : 'Çevrimdışı';

  const seatLabel =
    session.mySeat === 'CAPTAIN_LEFT'
      ? 'Kaptan Koltuğu (Sol)'
      : session.mySeat === 'FIRST_OFFICER_RIGHT'
        ? 'Yardımcı Pilot Koltuğu (Sağ)'
        : 'Observer Koltuğu';

  const throttleDetentLabel = (val: number) => {
    if (val < -0.02) return 'REV';
    if (val >= 0.96) return 'TO/GA';
    if (val >= 0.88) return 'FLX/MCT';
    if (val >= 0.75) return 'CLB';
    if (val <= 0.02) return 'IDLE';
    return `${Math.round(val * 100)}%`;
  };

  const communityInstalled = session.communityStatus.installed.length > 0;

  return (
    <div className="cofly-shell">
      {/* ÜST GÖSTERGE ÇUBUĞU */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Plane size={20} />
          </div>
          <div>
            <div className="brand-title">CoFly <span className="ver-tag">v0.2</span></div>
            <div className="brand-sub">MSFS 2020 &amp; 2024 Full Shared Cockpit</div>
          </div>
        </div>

        {/* MSFS SIMCONNECT & COMMUNITY OTOMATİK DURUM ŞERİDİ */}
        <div className="sim-strip">
          <div className={`pill ${session.simConnected ? 'sim-ok' : 'sim-wait'}`}>
            <Plane size={13} />
            <span>
              {session.simConnected
                ? `${session.simName} (${session.inputEventsCount} Tuş Aktif)`
                : 'MSFS Bekleniyor (Test Modu)'}
            </span>
          </div>

          <button
            className={`pill btn-pill ${communityInstalled ? 'comm-ok' : 'comm-pick'}`}
            onClick={() =>
              communityInstalled
                ? void engine.openInstalledCommunity()
                : void engine.pickAndInstallCommunity()
            }
            title={
              communityInstalled
                ? `Kurulu: ${session.communityStatus.installed[0]?.installedPath}`
                : 'MSFS Community klasörünü elle seçmek için tıklayın'
            }
          >
            {communityInstalled ? <FolderCheck size={13} /> : <FolderOpen size={13} />}
            <span>
              {communityInstalled ? 'Community Kurulu ✓' : 'Community Klasörü Seç'}
            </span>
          </button>

          {communityInstalled && (
            <button
              className="pill btn-pill"
              onClick={() => void engine.pickAndInstallCommunity()}
              title="Farklı bir Community klasörü seç"
            >
              <FolderOpen size={13} />
            </button>
          )}
        </div>

        {/* SUNUCU MODU ANAHTARI */}
        <div className="env-switch" role="group" aria-label="Bağlantı Modu">
          <button
            className={envMode === 'LOCAL_TEST' ? 'active' : ''}
            onClick={() => handleEnvSwitch('LOCAL_TEST')}
            disabled={session.connected}
          >
            <Server size={13} /> Kaptan (Oda Kur)
          </button>
          <button
            className={envMode === 'PRODUCTION' ? 'active prod' : ''}
            onClick={() => handleEnvSwitch('PRODUCTION')}
            disabled={session.connected}
          >
            <Radio size={13} /> Arkadaşına Bağlan
          </button>
        </div>

        {/* AĞ TELEMETRİSİ */}
        <div className="net-strip">
          <div className={`pill transport ${session.metrics.transport.toLowerCase()}`}>
            {session.connected ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{transportLabel}</span>
          </div>
          <div className="pill">
            <Activity size={13} />
            <span>{session.metrics.pingMs} ms</span>
          </div>
          <div className="pill echo" title="EchoLoopGuard tarafından bastırılan geri bildirim sayısı">
            <ShieldCheck size={13} />
            <span>Echo: {session.metrics.echoSuppressedCount}</span>
          </div>
        </div>
      </header>

      {/* ANA KOKPİT GRID */}
      <main className="cockpit-grid">
        {/* SOL SÜTUN: ODA, KOLTUK, KARAKTER & KONTROL DEVRİ */}
        <section className="left-col">
          {/* ODA KARTI */}
          <div className="panel">
            <div className="panel-header">
              <h2>Paylaşımlı Kokpit Odası</h2>
              <span className="badge cyan">{seatLabel}</span>
            </div>

            {!session.connected && !session.reconnecting ? (
              <div className="room-form">
                <label className="field">
                  <span>Çağrı Kodu (Callsign)</span>
                  <input
                    value={callsign}
                    onChange={(e) => setCallsign(e.target.value)}
                    placeholder="Örn: THY2150"
                  />
                </label>

                {envMode === 'PRODUCTION' ? (
                  <label className="field">
                    <span>Kaptan&apos;ın Sunucu Adresi (ws://IP:8787)</span>
                    <input
                      value={customRelayUrl}
                      onChange={(e) => setCustomRelayUrl(e.target.value)}
                      placeholder="ws://192.168.1.20:8787"
                    />
                  </label>
                ) : (
                  <div className="host-ip-banner">
                    <div>
                      <div className="label-xs">ARKADAŞINA VERECEĞİN ADRES</div>
                      <div className="host-ip-val">ws://{session.hostLanIp}:8787</div>
                    </div>
                    <button className="icon-btn sm" onClick={handleCopyHostUrl} title="Sunucu adresini kopyala">
                      {copiedIp ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                )}

                <label className="field">
                  <span>Uçak Ailesi (MSFS 2020 / 2024)</span>
                  <select
                    value={selectedAircraft}
                    onChange={(e) => setSelectedAircraft(e.target.value)}
                  >
                    {BUILTIN_PROFILES.map((p) => (
                      <option key={p.aircraftId} value={p.aircraftId}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                </label>

                {envMode === 'LOCAL_TEST' && (
                  <button
                    className="btn primary full"
                    onClick={() => engine.createRoom(activeRelayUrl, callsign, selectedAircraft)}
                  >
                    Oda Kur — Kaptan Koltuğunda Başla
                  </button>
                )}

                <div className="divider">
                  <span>6 HANELİ ODA KODUYLA YARDIMCI PİLOT KATILIMI</span>
                </div>

                <div className="join-row">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ODA KODU"
                    maxLength={6}
                    className="code-input"
                  />
                  <button
                    className="btn secondary"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => engine.joinRoom(activeRelayUrl, callsign, joinCode)}
                  >
                    Sağ Koltuğa Katıl
                  </button>
                </div>
              </div>
            ) : (
              <div className="active-room">
                <div className="room-code-box">
                  <div>
                    <div className="label-xs">AKTİF ODA KODU</div>
                    <div className="room-code">{session.roomCode ?? '------'}</div>
                  </div>
                  <button className="icon-btn" onClick={handleCopyRoomCode} title="Oda kodunu kopyala">
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                </div>

                <div className="host-ip-banner compact">
                  <span>Sunucu: <strong>ws://{session.hostLanIp}:8787</strong></span>
                  <button className="icon-btn sm" onClick={handleCopyHostUrl} title="Kopyala">
                    {copiedIp ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>

                <div className="room-actions">
                  <button className="btn ghost" onClick={() => engine.requestSnapshot()}>
                    <RefreshCw size={14} /> Her Şeyi Eşitle
                  </button>
                  <button className="btn danger" onClick={() => engine.disconnect()}>
                    Odadan Ayrıl
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* KOLTUK, KARAKTER & KONTROL DEVRİ KARTI */}
          <div className="panel">
            <div className="panel-header">
              <h2>
                <Users size={16} /> Koltuk &amp; Uçuş Kontrolü
              </h2>
              <span className={`badge ${session.hasControl ? 'green' : 'amber'}`}>
                {session.hasControl ? 'UÇUŞ BENDE (PF)' : 'İZLEME (PM)'}
              </span>
            </div>

            {/* OTOMATİK KOLTUK SEÇİCİ */}
            <div className="role-switcher">
              {(['PILOT', 'COPILOT', 'OBSERVER'] as CrewRole[]).map((role) => (
                <button
                  key={role}
                  className={session.myRole === role ? 'active' : ''}
                  onClick={() => engine.setMyRole(role)}
                >
                  {role === 'PILOT'
                    ? 'Kaptan (Sol)'
                    : role === 'COPILOT'
                      ? 'Yrd. Pilot (Sağ)'
                      : 'Observer'}
                </button>
              ))}
            </div>

            <div className="seat-Quick-row">
              <button className="btn ghost full" onClick={() => engine.alignMySeatNow()}>
                <Compass size={14} /> Kamerayı {session.myRole === 'COPILOT' ? 'Sağ' : 'Sol'} Koltuğa Hizala
              </button>
            </div>

            {/* TEK TIKLA KONTROL DEVRİ */}
            <div className="handover-box">
              {session.hasControl ? (
                <button
                  className="btn amber full"
                  disabled={!session.connected || otherActiveCrew.length === 0}
                  onClick={() => {
                    const target = otherActiveCrew[0];
                    if (target) engine.initiateHandover(target.clientId);
                  }}
                >
                  <ArrowLeftRight size={15} />
                  {otherActiveCrew.length > 0
                    ? `Kontrolü Devret → ${otherActiveCrew[0].callsign}`
                    : 'Yardımcı Pilot Bekleniyor'}
                </button>
              ) : (
                <button
                  className="btn primary full"
                  disabled={!session.connected || session.myRole === 'OBSERVER'}
                  onClick={() => engine.initiateHandover(session.clientId)}
                >
                  <ArrowLeftRight size={15} /> Uçuş Kontrolünü Devral
                </button>
              )}

              {session.handoverProgress !== null && (
                <div className="interp-bar">
                  <div className="interp-label">
                    Yumuşak Kontrol Geçişi: %{session.handoverProgress}
                  </div>
                  <div className="interp-track">
                    <div
                      className="interp-fill"
                      style={{ width: `${session.handoverProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* MÜRETTEBAT & KARAKTER LİSTESİ */}
            <div className="crew-list">
              {session.peers.length === 0 ? (
                <div className="empty-hint">
                  Kaptan odayı kurduğunda otomatik <strong>Sol Koltukta</strong>, arkadaşın kodla katıldığında otomatik <strong>Sağ Koltukta</strong> başlar ve kokpit içi karakterler görünür.
                </div>
              ) : (
                session.peers.map((peer) => (
                  <div key={peer.clientId} className="crew-row">
                    <div>
                      <div className="crew-name">
                        {peer.callsign}{' '}
                        {peer.clientId === session.clientId && <span className="you-tag">(Sen)</span>}
                      </div>
                      <div className="crew-role">
                        {peer.role === 'PILOT'
                          ? 'Kaptan · Sol Koltuk'
                          : peer.role === 'COPILOT'
                            ? 'Yardımcı Pilot · Sağ Koltuk'
                            : 'Observer'}
                      </div>
                    </div>
                    <div className="crew-badges">
                      {peer.isWalkaround && (
                        <span className="badge cyan">DIŞARIDA (Shift+C)</span>
                      )}
                      <span className={`badge ${peer.hasControl ? 'green' : ''}`}>
                        {peer.hasControl ? 'PF' : 'PM'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* HIZLI TELSİZ BAS-KONUŞ KARTI */}
          <div className="panel">
            <div className="panel-header">
              <h2>
                <Radio size={15} /> Hızlı Telsiz &amp; İnterkom
              </h2>
              <span className={`badge ${session.radios.pttActiveCallsign ? 'amber' : 'green'}`}>
                {session.radios.pttActiveCallsign
                  ? `TX: ${session.radios.pttActiveCallsign}`
                  : `COM1 ${session.radios.com1ActiveMhz}`}
              </span>
            </div>
            <div className="quick-ptt-row">
              <button
                className={`btn ${session.voiceEnabled ? 'secondary' : 'ghost'}`}
                onClick={() => void engine.toggleVoiceIntercom()}
              >
                {session.voiceEnabled ? <Mic size={15} /> : <MicOff size={15} />}
                {session.voiceEnabled ? 'Mikrofon Açık' : 'Sesli Telsizi Aç'}
              </button>
              <button
                className={`btn ${session.pttPressed ? 'amber' : 'primary'}`}
                onMouseDown={() => engine.setPttPressed(true)}
                onMouseUp={() => engine.setPttPressed(false)}
                onMouseLeave={() => session.pttPressed && engine.setPttPressed(false)}
              >
                BAS-KONUŞ (V)
              </button>
            </div>
          </div>
        </section>

        {/* ORTA SÜTUN: PFD, SEKMELER VE LOG */}
        <section className="center-col">
          {/* PFD TELEMETRİ ŞERİDİ */}
          <div className="panel pfd-strip">
            <div className="pfd-item">
              <span className="pfd-label">IAS</span>
              <span className="pfd-val">{Math.round(session.telemetry.iasKnots)} <small>KT</small></span>
            </div>
            <div className="pfd-item">
              <span className="pfd-label">ALTITUDE</span>
              <span className="pfd-val">{Math.round(session.telemetry.altFeet)} <small>FT</small></span>
            </div>
            <div className="pfd-item">
              <span className="pfd-label">HEADING</span>
              <span className="pfd-val">{Math.round(session.telemetry.headingDeg).toString().padStart(3, '0')}°</span>
            </div>
            <div className="pfd-item">
              <span className="pfd-label">V/S</span>
              <span className="pfd-val">{session.telemetry.vsFpm > 0 ? `+${session.telemetry.vsFpm}` : session.telemetry.vsFpm} <small>FPM</small></span>
            </div>
            <div className="pfd-item">
              <span className="pfd-label">ROTA / SQUAWK</span>
              <span className="pfd-val cyan-val">
                {session.mcdu.fromTo} · {session.radios.xpndrCode}
              </span>
            </div>
          </div>

          {/* KOKPİT ALT SEKMELERİ */}
          <nav className="cockpit-tabs">
            <button
              className={activeTab === 'COCKPIT' ? 'active' : ''}
              onClick={() => setActiveTab('COCKPIT')}
            >
              <Sliders size={15} /> Gaz Kolları, AP &amp; Kokpit Tuşları
            </button>
            <button
              className={activeTab === 'MCDU_SIMBRIEF' ? 'active' : ''}
              onClick={() => setActiveTab('MCDU_SIMBRIEF')}
            >
              <DownloadCloud size={15} /> MCDU &amp; SimBrief Planı
            </button>
            <button
              className={activeTab === 'RADIOS' ? 'active' : ''}
              onClick={() => setActiveTab('RADIOS')}
            >
              <Radio size={15} /> Telsizler (COM1/2 &amp; Squawk)
            </button>
            <button
              className={activeTab === 'CREW_WALKAROUND' ? 'active' : ''}
              onClick={() => setActiveTab('CREW_WALKAROUND')}
            >
              <PersonStanding size={15} /> Karakter &amp; Shift+C Dış Görünüm
            </button>
          </nav>

          {/* SEKME 1: GAZ KOLLARI, OTOMATİK PİLOT & TÜM KOKPİT TUŞLARI */}
          {activeTab === 'COCKPIT' && (
            <>
              <div className="panel">
                <div className="panel-header">
                  <h2>
                    <Sliders size={16} /> Çift Yönlü Gaz Kolları &amp; Pedestal (Kim İterse İkisinde De Hareket Eder)
                  </h2>
                  <span className="badge green">HER İKİ PİLOT AKTİF</span>
                </div>

                <div className="throttle-quadrant">
                  <label className="slider-card highlight">
                    <div className="slider-head">
                      <span>ENG 1 Gaz Kolu (Thrust Lever 1)</span>
                      <strong>{throttleDetentLabel(session.controls.throttle1)}</strong>
                    </div>
                    <input
                      type="range"
                      min={-20}
                      max={100}
                      value={Math.round(session.controls.throttle1 * 100)}
                      disabled={session.connected && session.myRole === 'OBSERVER'}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        engine.setSharedThrottleAndLevers({ throttle1: v, throttle2: v });
                      }}
                    />
                    <div className="detent-row">
                      <span onClick={() => engine.setSharedThrottleAndLevers({ throttle1: -0.2, throttle2: -0.2 })}>REV</span>
                      <span onClick={() => engine.setSharedThrottleAndLevers({ throttle1: 0, throttle2: 0 })}>IDLE</span>
                      <span onClick={() => engine.setSharedThrottleAndLevers({ throttle1: 0.78, throttle2: 0.78 })}>CLB</span>
                      <span onClick={() => engine.setSharedThrottleAndLevers({ throttle1: 0.91, throttle2: 0.91 })}>FLX/MCT</span>
                      <span onClick={() => engine.setSharedThrottleAndLevers({ throttle1: 1.0, throttle2: 1.0 })}>TO/GA</span>
                    </div>
                  </label>

                  <label className="slider-card highlight">
                    <div className="slider-head">
                      <span>ENG 2 Gaz Kolu (Thrust Lever 2)</span>
                      <strong>{throttleDetentLabel(session.controls.throttle2)}</strong>
                    </div>
                    <input
                      type="range"
                      min={-20}
                      max={100}
                      value={Math.round(session.controls.throttle2 * 100)}
                      disabled={session.connected && session.myRole === 'OBSERVER'}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        engine.setSharedThrottleAndLevers({ throttle2: v });
                      }}
                    />
                    <div className="lever-toggles">
                      <button
                        className={`mini-lever ${session.controls.gearDown !== false ? 'on' : 'warn'}`}
                        onClick={() =>
                          engine.setSharedThrottleAndLevers({
                            gearDown: !(session.controls.gearDown !== false),
                          })
                        }
                      >
                        GEAR: {session.controls.gearDown !== false ? 'DOWN ▼' : 'UP ▲'}
                      </button>
                      <button
                        className={`mini-lever ${session.controls.parkingBrake ? 'amber-on' : ''}`}
                        onClick={() =>
                          engine.setSharedThrottleAndLevers({
                            parkingBrake: !session.controls.parkingBrake,
                          })
                        }
                      >
                        PARK BRK: {session.controls.parkingBrake ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </label>

                  <label className="slider-card">
                    <div className="slider-head">
                      <span>Flaps Kolu</span>
                      <strong>CONF {session.controls.flapsIndex}</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={4}
                      step={1}
                      value={session.controls.flapsIndex}
                      disabled={session.connected && session.myRole === 'OBSERVER'}
                      onChange={(e) =>
                        engine.setSharedThrottleAndLevers({ flapsIndex: Number(e.target.value) })
                      }
                    />
                  </label>

                  <label className="slider-card">
                    <div className="slider-head">
                      <span>Speedbrake / Spoilers &amp; Trim</span>
                      <strong>SPL {Math.round(session.controls.spoilers * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(session.controls.spoilers * 100)}
                      disabled={session.connected && session.myRole === 'OBSERVER'}
                      onChange={(e) =>
                        engine.setSharedThrottleAndLevers({ spoilers: Number(e.target.value) / 100 })
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2>Otomatik Pilot (FCU/MCP) &amp; Kokpit Paneli ({activeProfile.displayName})</h2>
                  <span className="badge cyan">TÜM KOKPİT INPUTEVENT + SIMVAR SENKRON</span>
                </div>

                <div className="switches-grid">
                  {activeProfile.variables.map((v) => {
                    const rawVal = session.variables[v.varName];
                    if (v.valueType === 'bool') {
                      const isOn = Boolean(rawVal);
                      return (
                        <button
                          key={v.id}
                          className={`switch-tile ${isOn ? 'on' : ''}`}
                          disabled={session.connected && session.myRole === 'OBSERVER'}
                          onClick={() =>
                            engine.setLocalCockpitVar(v.layer, v.varName, !isOn, v.unit)
                          }
                        >
                          <span className="switch-cat">{v.category}</span>
                          <span className="switch-label">{v.label}</span>
                          <span className="switch-state">{isOn ? 'ON' : 'OFF'}</span>
                        </button>
                      );
                    }

                    const numVal = Number(rawVal ?? v.min ?? 0);
                    return (
                      <div key={v.id} className="knob-tile">
                        <div className="switch-cat">{v.category}</div>
                        <div className="switch-label">{v.label}</div>
                        <div className="knob-controls">
                          <button
                            disabled={session.connected && session.myRole === 'OBSERVER'}
                            onClick={() =>
                              engine.setLocalCockpitVar(
                                v.layer,
                                v.varName,
                                Math.max(v.min ?? -9999, numVal - (v.step ?? 1)),
                                v.unit
                              )
                            }
                          >
                            −
                          </button>
                          <strong>{numVal}</strong>
                          <button
                            disabled={session.connected && session.myRole === 'OBSERVER'}
                            onClick={() =>
                              engine.setLocalCockpitVar(
                                v.layer,
                                v.varName,
                                Math.min(v.max ?? 99999, numVal + (v.step ?? 1)),
                                v.unit
                              )
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* SEKME 2: SIMBRIEF & İNTERAKTİF MCDU PANELİ */}
          {activeTab === 'MCDU_SIMBRIEF' && (
            <div className="panel mcdu-wrapper-panel">
              <div className="panel-header">
                <h2>SimBrief OFP &amp; Paylaşımlı MCDU / FMS Bilgisayarı</h2>
                <span className="badge green">ÇİFT YÖNLÜ MCDU SENKRON</span>
              </div>

              {/* SIMBRIEF ÇEKME ÇUBUĞU */}
              <div className="simbrief-bar">
                <input
                  value={simbriefUser}
                  onChange={(e) => setSimbriefUser(e.target.value)}
                  placeholder="SimBrief Kullanıcı Adı (Username) veya Pilot ID girin..."
                />
                <button
                  className="btn primary"
                  onClick={() => void engine.fetchAndSyncSimBrief(simbriefUser)}
                >
                  <DownloadCloud size={15} /> SimBrief OFP Çek &amp; MCDU&apos;ya Yükle
                </button>
              </div>

              {session.simbrief && (
                <div className="ofp-summary">
                  <div><strong>UÇUŞ:</strong> {session.simbrief.callsign} ({session.simbrief.aircraftIcao})</div>
                  <div><strong>KALKIŞ:</strong> {session.simbrief.originIcao} (RWY {session.simbrief.originRunway || '--'})</div>
                  <div><strong>VARIŞ:</strong> {session.simbrief.destIcao} (RWY {session.simbrief.destRunway || '--'})</div>
                  <div><strong>CRZ / CI:</strong> FL{Math.round(session.simbrief.cruiseAltitudeFt / 100)} · CI {session.simbrief.costIndex}</div>
                  <div><strong>YAKIT / ZFW:</strong> {session.simbrief.blockFuelKg} kg · ZFW {session.simbrief.zfwKg} kg</div>
                  <div className="ofp-route"><strong>ROTA:</strong> {session.simbrief.route}</div>
                </div>
              )}

              {/* GERÇEK MCDU DONANIM GÖRÜNÜMÜ */}
              <div className="mcdu-hardware">
                {/* LSK + CRT EKRAN + RSK */}
                <div className="mcdu-upper">
                  <div className="lsk-col">
                    {['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].map((k) => (
                      <button key={k} onClick={() => engine.pressMcduKey(`LSK_${k}`)}>
                        —
                      </button>
                    ))}
                  </div>

                  <div className="mcdu-screen">
                    <div className="mcdu-title-row">
                      <span>{session.mcdu.activePage}</span>
                      <span className="mcdu-sub">{session.mcdu.fltNbr}</span>
                    </div>

                    {session.mcdu.activePage === 'INIT' && (
                      <div className="mcdu-lines">
                        <div className="mcdu-line">
                          <div><small>CO RTE</small><strong className="cyan">COFLY01</strong></div>
                          <div className="right"><small>FROM/TO</small><strong className="cyan">{session.mcdu.fromTo}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>ALTN/CO RTE</small><strong>{session.mcdu.altIcao}</strong></div>
                          <div className="right"><small>INIT</small><strong className="amber" onClick={() => engine.pressMcduKey('SIMBRIEF_REQ')}>REQUEST*</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>FLT NBR</small><strong className="green">{session.mcdu.fltNbr}</strong></div>
                          <div className="right"><small>IRS INIT</small><strong>ALIGN&gt;</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>PAX</small><strong>{session.simbrief?.paxCount ?? 154}</strong></div>
                          <div className="right"><small>WIND</small><strong>270°/18KT</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>COST INDEX</small><strong className="cyan">{session.mcdu.costIndex}</strong></div>
                          <div className="right"><small>ZFW / BLOCK</small><strong className="cyan">{session.mcdu.zfw} / {session.mcdu.blockFuel}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>CRZ FL/TEMP</small><strong className="cyan">{session.mcdu.crzFl} / -51°</strong></div>
                          <div className="right"><small>TROPO</small><strong>36090</strong></div>
                        </div>
                      </div>
                    )}

                    {session.mcdu.activePage === 'F-PLN' && (
                      <div className="mcdu-lines">
                        {session.mcdu.waypoints.slice(0, 5).map((wp, idx) => (
                          <div key={`${wp.ident}-${idx}`} className="mcdu-line">
                            <div>
                              <small>{idx === 0 ? 'FROM' : `WPT ${idx}`}</small>
                              <strong className={idx === 1 ? 'magenta' : 'green'}>{wp.ident}</strong>
                            </div>
                            <div className="right">
                              <small>SPD/ALT</small>
                              <strong className="green">{wp.cstrSpd} / {wp.cstrAlt}</strong>
                            </div>
                          </div>
                        ))}
                        <div className="mcdu-line">
                          <div><small>ADD WAYPOINT (LSK L6)</small><strong className="cyan">[   ]</strong></div>
                          <div className="right"><small>DEST</small><strong>{session.mcdu.fromTo.split('/')[1] || 'DEST'}</strong></div>
                        </div>
                      </div>
                    )}

                    {session.mcdu.activePage === 'PERF' && (
                      <div className="mcdu-lines">
                        <div className="mcdu-line">
                          <div><small>V1</small><strong className="amber">{session.mcdu.v1}</strong></div>
                          <div className="right"><small>RWY</small><strong className="green">{session.simbrief?.originRunway || '35L'}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>VR</small><strong className="amber">{session.mcdu.vr}</strong></div>
                          <div className="right"><small>TO SHIFT</small><strong>[M]---</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>V2</small><strong className="amber">{session.mcdu.v2}</strong></div>
                          <div className="right"><small>FLAPS/THS</small><strong className="cyan">{session.mcdu.flapsThs}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>TRANS ALT</small><strong className="cyan">10000</strong></div>
                          <div className="right"><small>FLEX TO TEMP</small><strong className="cyan">{session.mcdu.flexTemp}°</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>THR RED/ACC</small><strong>1800/3300</strong></div>
                          <div className="right"><small>ENG OUT ACC</small><strong>1800</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>PHASE</small><strong className="green">TAKE OFF</strong></div>
                          <div className="right"><small>NEXT PHASE&gt;</small><strong>CLB</strong></div>
                        </div>
                      </div>
                    )}

                    {(session.mcdu.activePage === 'RAD_NAV' ||
                      session.mcdu.activePage === 'FUEL_PRED' ||
                      session.mcdu.activePage === 'PROG') && (
                      <div className="mcdu-lines">
                        <div className="mcdu-line">
                          <div><small>ZFW (T)</small><strong className="cyan">{session.mcdu.zfw}</strong></div>
                          <div className="right"><small>ZFW (LSK R1)</small><strong className="cyan">{session.mcdu.zfw}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>BLOCK FUEL (T)</small><strong className="cyan">{session.mcdu.blockFuel}</strong></div>
                          <div className="right"><small>BLOCK (LSK R2)</small><strong className="cyan">{session.mcdu.blockFuel}</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>VOR1 / FREQ</small><strong className="green">IST / 112.50</strong></div>
                          <div className="right"><small>ILS / FREQ</small><strong className="magenta">110.30</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>CRZ ALT</small><strong className="cyan">{session.mcdu.crzFl}</strong></div>
                          <div className="right"><small>OPT / REC MAX</small><strong>FL350 / FL390</strong></div>
                        </div>
                        <div className="mcdu-line">
                          <div><small>GPS PRIMARY</small><strong className="green">HIGH ACCURACY</strong></div>
                          <div className="right"><small>SYNC BY</small><strong>{session.mcdu.updatedBy || session.callsign}</strong></div>
                        </div>
                      </div>
                    )}

                    <div className="mcdu-scratchpad">
                      {session.mcdu.scratchpad || 'READY — YAZIP SOL/SAĞ TUŞA BASIN'}
                    </div>
                  </div>

                  <div className="lsk-col">
                    {['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].map((k) => (
                      <button key={k} onClick={() => engine.pressMcduKey(`LSK_${k}`)}>
                        —
                      </button>
                    ))}
                  </div>
                </div>

                {/* MCDU SAYFA VE HARF/RAKAM TUŞ TAKIMI */}
                <div className="mcdu-pages-row">
                  {[
                    ['INIT', 'INIT'],
                    ['FPLN', 'F-PLN'],
                    ['PERF', 'PERF'],
                    ['RAD', 'RAD NAV'],
                    ['FUEL', 'FUEL PRED'],
                    ['PROG', 'PROG'],
                    ['CLR_ALL', 'TEMİZLE'],
                  ].map(([code, label]) => (
                    <button key={code} onClick={() => engine.pressMcduKey(code)}>
                      {label}
                    </button>
                  ))}
                </div>

                <div className="mcdu-keypad">
                  <div className="mcdu-numpad">
                    {MCDU_NUMS.map((n) => (
                      <button key={n} onClick={() => engine.pressMcduKey(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                  <div className="mcdu-alphapad">
                    {MCDU_ALPHA.map((ch) => (
                      <button
                        key={ch}
                        className={ch === 'CLR' ? 'clr-key' : ''}
                        onClick={() => engine.pressMcduKey(ch)}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SEKME 3: TELSİZ İLETİŞİMLERİ (VHF COM1 / COM2 / SQUAWK / INTERCOM) */}
          {activeTab === 'RADIOS' && (
            <div className="panel">
              <div className="panel-header">
                <h2>VHF Telsiz Paneli (COM1 · COM2 · Transponder) &amp; Kokpit İnterkom</h2>
                <span className="badge green">MSFS + VATSIM/IVAO UYUMLU</span>
              </div>

              <div className="radios-grid">
                {/* COM 1 */}
                <div className="radio-unit">
                  <div className="radio-head">
                    <strong>VHF COM 1</strong>
                    <div className="tx-rx-toggles">
                      <button
                        className={session.radios.com1Tx ? 'active' : ''}
                        onClick={() => engine.updateRadios({ com1Tx: true, com2Tx: false })}
                      >
                        TX
                      </button>
                      <button
                        className={session.radios.com1Rx ? 'active' : ''}
                        onClick={() => engine.updateRadios({ com1Rx: !session.radios.com1Rx })}
                      >
                        RX
                      </button>
                    </div>
                  </div>
                  <div className="freq-row">
                    <div className="freq-box active">
                      <small>ACTIVE</small>
                      <span>{session.radios.com1ActiveMhz}</span>
                    </div>
                    <button className="swap-btn" onClick={() => engine.swapRadio(1)} title="Active <-> Standby değiştir">
                      ⇄
                    </button>
                    <div className="freq-box stby">
                      <small>STANDBY</small>
                      <span>{session.radios.com1StandbyMhz}</span>
                    </div>
                  </div>
                  <div className="freq-set-row">
                    <input
                      value={com1Input}
                      onChange={(e) => setCom1Input(e.target.value)}
                      placeholder="Örn: 122.800"
                    />
                    <button
                      className="btn secondary"
                      onClick={() => {
                        if (com1Input.trim()) {
                          engine.updateRadios({ com1StandbyMhz: Number(com1Input).toFixed(3) });
                          setCom1Input('');
                        }
                      }}
                    >
                      STBY Ayarla
                    </button>
                    <button
                      className="btn ghost"
                      onClick={() => engine.updateRadios({ com1ActiveMhz: '122.800' })}
                    >
                      UNICOM
                    </button>
                  </div>
                </div>

                {/* COM 2 */}
                <div className="radio-unit">
                  <div className="radio-head">
                    <strong>VHF COM 2</strong>
                    <div className="tx-rx-toggles">
                      <button
                        className={session.radios.com2Tx ? 'active' : ''}
                        onClick={() => engine.updateRadios({ com1Tx: false, com2Tx: true })}
                      >
                        TX
                      </button>
                      <button
                        className={session.radios.com2Rx ? 'active' : ''}
                        onClick={() => engine.updateRadios({ com2Rx: !session.radios.com2Rx })}
                      >
                        RX
                      </button>
                    </div>
                  </div>
                  <div className="freq-row">
                    <div className="freq-box active">
                      <small>ACTIVE</small>
                      <span>{session.radios.com2ActiveMhz}</span>
                    </div>
                    <button className="swap-btn" onClick={() => engine.swapRadio(2)}>
                      ⇄
                    </button>
                    <div className="freq-box stby">
                      <small>STANDBY</small>
                      <span>{session.radios.com2StandbyMhz}</span>
                    </div>
                  </div>
                  <div className="freq-set-row">
                    <input
                      value={com2Input}
                      onChange={(e) => setCom2Input(e.target.value)}
                      placeholder="Örn: 121.500"
                    />
                    <button
                      className="btn secondary"
                      onClick={() => {
                        if (com2Input.trim()) {
                          engine.updateRadios({ com2StandbyMhz: Number(com2Input).toFixed(3) });
                          setCom2Input('');
                        }
                      }}
                    >
                      STBY Ayarla
                    </button>
                    <button
                      className="btn ghost"
                      onClick={() => engine.updateRadios({ com2ActiveMhz: '121.500' })}
                    >
                      GUARD
                    </button>
                  </div>
                </div>

                {/* TRANSPONDER / TCAS */}
                <div className="radio-unit">
                  <div className="radio-head">
                    <strong>TRANSPONDER / TCAS (SQUAWK)</strong>
                    <div className="tx-rx-toggles">
                      {(['STBY', 'ALT', 'TARA'] as const).map((m) => (
                        <button
                          key={m}
                          className={session.radios.xpndrMode === m ? 'active' : ''}
                          onClick={() => engine.updateRadios({ xpndrMode: m })}
                        >
                          {m === 'TARA' ? 'TA/RA' : m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="freq-row">
                    <div className="freq-box active">
                      <small>SQUAWK CODE</small>
                      <span>{session.radios.xpndrCode}</span>
                    </div>
                    <div className="freq-set-row" style={{ flex: 1 }}>
                      <input
                        value={squawkInput}
                        maxLength={4}
                        onChange={(e) => setSquawkInput(e.target.value.replace(/[^0-7]/g, ''))}
                        placeholder="2000"
                      />
                      <button
                        className="btn primary"
                        onClick={() => {
                          if (squawkInput.length === 4) {
                            engine.updateRadios({ xpndrCode: squawkInput });
                            setSquawkInput('');
                          }
                        }}
                      >
                        Squawk Gir
                      </button>
                    </div>
                  </div>
                </div>

                {/* SESLİ TELSİZ & INTERCOM */}
                <div className="radio-unit">
                  <div className="radio-head">
                    <strong>CANLI SESLİ İNTERKOM &amp; TELSİZ (WebRTC)</strong>
                    <span className={`badge ${session.voiceEnabled ? 'green' : ''}`}>
                      {session.voiceEnabled ? 'SES BAĞLI' : 'KAPALI'}
                    </span>
                  </div>
                  <p className="radio-desc">
                    &ldquo;Sesli Telsizi Aç&rdquo; dediğinizde Kaptan ve Yardımcı Pilot doğrudan düşük gecikmeli kokpit interkomuyla konuşur. Klavyeden <strong>V</strong> tuşu ile telsiz klik tonlu Bas-Konuş yapabilirsiniz.
                  </p>
                  <div className="freq-set-row">
                    <button
                      className={`btn ${session.voiceEnabled ? 'danger' : 'primary'} full`}
                      onClick={() => void engine.toggleVoiceIntercom()}
                    >
                      {session.voiceEnabled ? <MicOff size={15} /> : <Mic size={15} />}
                      {session.voiceEnabled ? 'Sesli Telsizi Kapat' : 'Sesli Telsizi & Mikrofonu Aç'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SEKME 4: KARAKTER GÖRÜNÜMÜ & SHIFT+C WALKAROUND */}
          {activeTab === 'CREW_WALKAROUND' && (
            <div className="panel">
              <div className="panel-header">
                <h2>
                  <PersonStanding size={16} /> Kokpit İçi Karakterler &amp; Shift+C Uçak Dışı Yürüyüş (Walkaround)
                </h2>
                <span className={`badge ${session.isWalkaround ? 'cyan' : 'green'}`}>
                  {session.isWalkaround ? 'DIŞARIDA YÜRÜYORSUN (Shift+C)' : 'KOKPİT KOLTUĞUNDA'}
                </span>
              </div>

              <div className="crew-seats-diagram">
                <div className={`seat-box ${session.mySeat === 'CAPTAIN_LEFT' ? 'mine' : ''}`}>
                  <div className="seat-title">SOL KOLTUK — KAPTAN PİLOT</div>
                  <div className="seat-occupant">
                    {session.peers.find((p) => p.role === 'PILOT')?.callsign ??
                      (session.myRole === 'PILOT' ? session.callsign : 'Boş Koltuk')}
                  </div>
                  <div className="seat-meta">Otomatik Başlangıç + 3D Kokpit Karakteri Aktif</div>
                </div>

                <div className={`seat-box ${session.mySeat === 'FIRST_OFFICER_RIGHT' ? 'mine' : ''}`}>
                  <div className="seat-title">SAĞ KOLTUK — YARDIMCI PİLOT</div>
                  <div className="seat-occupant">
                    {session.peers.find((p) => p.role === 'COPILOT')?.callsign ??
                      (session.myRole === 'COPILOT' ? session.callsign : 'Katılım Bekleniyor')}
                  </div>
                  <div className="seat-meta">Otomatik Başlangıç + 3D Kokpit Karakteri Aktif</div>
                </div>
              </div>

              <div className="walkaround-card">
                <div>
                  <h3>MSFS 2024 Shift + C Uçak Dışı Karakter Senkronizasyonu</h3>
                  <p>
                    MSFS 2024&apos;te <strong>Shift + C</strong> tuşuna basıp uçaktan dışarı çıktığında CoFly bunu otomatik algılar ve yürüdüğün konumu arkadaşının simülatöründe gerçek zamanlı 3D pilot karakteri olarak gösterir.
                  </p>
                </div>
                <div className="walkaround-controls">
                  <button className="btn primary" onClick={() => engine.toggleWalkaroundManual()}>
                    {session.isWalkaround ? 'Kokpite Geri Dön' : 'Walkaround (Dış Yürüyüş) Modunu Test Et'}
                  </button>
                  {session.isWalkaround && (
                    <div className="walk-dpad">
                      <button onClick={() => engine.stepWalkaroundPosition(2, 0, 0)}>▲ İleri Yürü</button>
                      <button onClick={() => engine.stepWalkaroundPosition(-2, 0, 180)}>▼ Geri</button>
                      <button onClick={() => engine.stepWalkaroundPosition(0, -2, 270)}>◀ Sol Kanat</button>
                      <button onClick={() => engine.stepWalkaroundPosition(0, 2, 90)}>Sağ Kanat ▶</button>
                    </div>
                  )}
                </div>

                <div className="avatar-positions-list">
                  {Object.values(session.avatars).map((av) => (
                    <div key={av.clientId} className="avatar-row">
                      <strong>{av.callsign}</strong>
                      <span>{av.isWalkaround ? 'Dışarıda Yürüyor (3D Avatar Aktif)' : 'Kokpitte Koltukta'}</span>
                      <span className="mono">
                        {av.lat.toFixed(5)}°, {av.lon.toFixed(5)}° · HDG {Math.round(av.headingDeg)}°
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* CANLI HATA & OLAY LOG PANELİ */}
          <div className="panel log-panel">
            <div className="panel-header">
              <h2>
                <Terminal size={15} /> Canlı Sistem &amp; Senkronizasyon Günlüğü
              </h2>
              <span className="badge">
                TX: {session.metrics.txCount} · RX: {session.metrics.rxCount}
              </span>
            </div>
            <div className="log-list">
              {session.logs.map((entry) => (
                <div key={entry.id} className={`log-row ${entry.level.toLowerCase()}`}>
                  <span className="log-time">{entry.time}</span>
                  <span className="log-tag">{entry.level}</span>
                  <span className="log-msg">{entry.message}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
