'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useGSAP } from '@gsap/react';
import {
  BarVisualizer,
  RoomAudioRenderer,
  SessionProvider,
  useLocalParticipant,
  useParticipants,
  useSession,
  useTracks,
  useTranscriptions,
  useVoiceAssistant,
  VideoTrack,
} from '@livekit/components-react';
import gsap from 'gsap';
import {
  ConnectionState,
  RoomEvent,
  Track,
  createLocalVideoTrack,
  LocalAudioTrack,
  type AudioCaptureOptions,
  type LocalVideoTrack,
} from 'livekit-client';
import { TokenSource } from 'livekit-client';
import { latestReading } from '@/lib/reading-result';
import { attachSquircles } from '@/lib/squircles';
import {
  alertLineId,
  deriveSessionVisual,
  formatCountdown,
  hintFor,
  REMEASURE_SECONDS,
  stateTitle,
  type Guidance,
  type SessionVisual,
  type SpokenLine,
} from '@/lib/session-visual';

gsap.registerPlugin(useGSAP);
gsap.defaults({ duration: 0.22, ease: 'power2.out' });

const MODE_KEY = 'sterivox-view-mode';

export function OperatorConsole() {
  const tokenSource = useMemo(() => TokenSource.endpoint('/api/token'), []);
  const session = useSession(tokenSource);
  const rootRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<LocalVideoTrack | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [pending, setPending] = useState<'start' | 'end' | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [noiseFilter, setNoiseFilter] = useState<'on' | 'off' | 'unsupported'>('on');
  const [holdToTalk, setHoldToTalk] = useState(true);
  const [talking, setTalking] = useState(false);
  const krispRef = useRef<{ setEnabled: (on: boolean) => Promise<boolean | undefined> } | null>(null);
  const [mode, setMode] = useState<Guidance>('guided');

  useEffect(() => attachSquircles(rootRef.current), []);

  const phase =
    session.connectionState === ConnectionState.Connected ||
    session.connectionState === ConnectionState.Reconnecting ||
    session.connectionState === ConnectionState.SignalReconnecting
      ? 'live'
      : session.connectionState === ConnectionState.Connecting
        ? 'starting'
        : 'idle';

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(MODE_KEY);
      if (stored === 'guided' || stored === 'expert') setMode(stored);
    } catch {
      // Storage can be blocked. Guided stays on for this visit.
    }
  }, []);

  function chooseMode(next: Guidance) {
    setMode(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // The choice still applies until reload.
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function openCamera() {
      try {
        const track = await createLocalVideoTrack({
          facingMode: 'user',
          resolution: { width: 1280, height: 720, frameRate: 30 },
        });
        if (cancelled) {
          track.stop();
          return;
        }
        trackRef.current?.stop();
        trackRef.current = track;
        if (videoRef.current) track.attach(videoRef.current);
        setCamError(null);
      } catch {
        if (!cancelled) {
          setCamError('Camera is off. Allow the camera for this page, then reload.');
        }
      }
    }

    void openCamera();

    const room = session.room;
    const recover = () => {
      const track = trackRef.current;
      const el = videoRef.current;
      if (!track || track.mediaStreamTrack.readyState === 'ended') {
        void openCamera();
        return;
      }
      if (el) track.attach(el);
    };
    room.on(RoomEvent.Disconnected, recover);

    return () => {
      cancelled = true;
      room.off(RoomEvent.Disconnected, recover);
      trackRef.current?.stop();
      trackRef.current = null;
    };
  }, [session.room]);

  async function onPress() {
    setSessionError(null);
    const ending = session.isConnected;
    setPending(ending ? 'end' : 'start');
    try {
      if (ending) {
        const roomName = session.room.name;
        if (roomName) {
          await fetch('/api/call-room', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomName, status: 'ended' }),
          });
        }
        await session.end();
        return;
      }
      await session.start();
      const roomName = session.room.name;
      if (roomName) {
        const published = await fetch('/api/call-room', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomName, status: 'active' }),
        });
        if (!published.ok) {
          const payload = await published.json().catch(() => ({}));
          const detail = payload && typeof payload.error === 'string' ? payload.error : 'Could not publish the call room.';
          setSessionError(detail);
        }
      }
      void prepareMic().catch(() => undefined);
      const track = trackRef.current;
      if (!track || track.mediaStreamTrack.readyState === 'ended') {
        setSessionError('The camera dropped. Allow the camera, then press Start session again.');
        return;
      }
      const already = session.room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (!already) {
        await session.room.localParticipant.publishTrack(track, {
          source: Track.Source.Camera,
        });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      if (detail.includes('credentials are missing')) {
        setSessionError('LiveKit credentials are missing. Add them to .env.local, then press Start session again.');
      } else if (ending) {
        setSessionError('The session did not end. Press End session again.');
      } else {
        setSessionError('The session did not start. Check the network, then press Start session again.');
      }
    } finally {
      setPending(null);
    }
  }

  function micTrack(): LocalAudioTrack | undefined {
    const pub = session.room.localParticipant.getTrackPublication(Track.Source.Microphone);
    return pub?.track instanceof LocalAudioTrack ? pub.track : undefined;
  }

  // Noisy rooms: browser voice processing, then Krisp background-voice cancellation (LiveKit Cloud).
  async function prepareMic() {
    const local = session.room.localParticipant;
    const constraints = {
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true,
      voiceIsolation: true,
    } as AudioCaptureOptions;
    let mic = micTrack();
    if (!mic) {
      await local.setMicrophoneEnabled(true, constraints);
      mic = micTrack();
    } else {
      await mic.restartTrack(constraints).catch(() => undefined);
    }
    if (!mic) return;
    if (holdToTalk) await mic.mute();
    try {
      const { KrispNoiseFilter, isKrispNoiseFilterSupported } = await import('@livekit/krisp-noise-filter');
      if (!isKrispNoiseFilterSupported()) {
        setNoiseFilter('unsupported');
      } else {
        const krisp = KrispNoiseFilter({ useBVC: true });
        await mic.setProcessor(krisp);
        krispRef.current = krisp;
        await krisp.setEnabled(noiseFilter !== 'off');
      }
    } catch (error) {
      console.warn('noise filter not available', error instanceof Error ? error.message : error);
      setNoiseFilter('unsupported');
    }
    if (holdToTalk && !latched.current && !pressAt.current) await mic.mute();
  }

  async function toggleNoiseFilter() {
    const next = noiseFilter === 'on' ? 'off' : 'on';
    setNoiseFilter(next);
    await krispRef.current?.setEnabled(next === 'on').catch(() => undefined);
  }

  async function toggleHoldToTalk() {
    const next = !holdToTalk;
    setHoldToTalk(next);
    setTalking(false);
    const mic = micTrack();
    if (!mic) return;
    if (next) await mic.mute();
    else await mic.unmute();
  }

  // Push-to-talk: open the mic instantly; on release keep it open for a short tail so
  // Percept-1 hears the trailing silence and knows the sentence ended. A quick tap
  // (under 350 ms) latches the mic open until the next tap.
  const pressAt = useRef(0);
  const latched = useRef(false);
  const tailTimer = useRef<number | null>(null);

  async function talk(on: boolean) {
    if (!holdToTalk) return;
    const mic = micTrack();
    if (on) {
      if (tailTimer.current) window.clearTimeout(tailTimer.current);
      tailTimer.current = null;
      pressAt.current = Date.now();
      if (latched.current) {
        latched.current = false; // second tap: close
        pressAt.current = 0;
        closeMic();
        return;
      }
      setTalking(true);
      await mic?.unmute();
      return;
    }
    if (!pressAt.current) return;
    const held = Date.now() - pressAt.current;
    pressAt.current = 0;
    if (held < 350) {
      latched.current = true; // tap: stay open until the next tap
      return;
    }
    closeMic();
  }

  function closeMic() {
    tailTimer.current = window.setTimeout(() => {
      tailTimer.current = null;
      setTalking(false);
      void micTrack()?.mute();
    }, 1200);
  }

  useEffect(() => {
    if (!holdToTalk || phase !== 'live') return;
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        void talk(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        void talk(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdToTalk, phase]);

  useEffect(() => {
    if (!session.isConnected) {
      krispRef.current = null;
      setTalking(false);
    }
  }, [session.isConnected]);

  // Fallback for the demo: share a screen or window that shows the counter image.
  async function onShare() {
    setSessionError(null);
    try {
      const next = !sharing;
      const local = session.room.localParticipant;
      await local.setScreenShareEnabled(next, { audio: false });
      // Percept-1 should look at one picture: pause the camera while the screen is shared.
      const cam = local.getTrackPublication(Track.Source.Camera);
      if (cam?.track) {
        if (next) await cam.mute();
        else await cam.unmute();
      }
      setSharing(next);
    } catch {
      setSessionError('Screen sharing did not start. Allow it in the browser, then try again.');
    }
  }

  useEffect(() => {
    if (!session.isConnected) setSharing(false);
  }, [session.isConnected]);

  const buttonLabel = pending === 'end'
    ? 'Ending session'
    : phase === 'starting' || (pending === 'start' && phase !== 'live')
      ? 'Starting session'
      : phase === 'live'
        ? 'End session'
        : 'Start session';

  return (
    <SessionProvider session={session}>
      <a className="skip" href="#session-controls">Skip to session controls</a>
      <section className="console" ref={rootRef} aria-label="Sterivox operator console">
        <header className="mast">
          <div className="brand-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-mark" src="/sterivox-mark.svg" alt="" width={44} height={44} />
            <h1>Sterivox</h1>
            <p className="place">Fill Suite 2</p>
          </div>
          <ModeSwitch mode={mode} onSelect={chooseMode} />
        </header>

        {mode === 'guided' ? <GuideSteps phase={phase} /> : null}

        <div className="stage">
          <CameraWell videoRef={videoRef} camError={camError} />
          <SessionFace phase={phase} sharing={sharing} mode={mode} />
        </div>

        <div className="action-bar" id="session-controls">
          {sessionError ? (
            <p className="session-error" role="alert">{sessionError}</p>
          ) : null}
          <div className="buttons">
            <button
              type="button"
              className="session-button"
              data-phase={phase}
              onClick={() => void onPress()}
              disabled={pending === 'end' || phase === 'starting' || (pending === 'start' && phase !== 'live')}
            >
              {buttonLabel}
            </button>
            {phase === 'live' && holdToTalk ? (
              <button
                type="button"
                className="talk-button"
                aria-pressed={talking}
                onPointerDown={() => void talk(true)}
                onPointerUp={() => void talk(false)}
                onPointerCancel={() => void talk(false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {talking ? 'Mic open – speak now' : 'Hold or tap to talk (Space)'}
              </button>
            ) : null}
            {phase === 'live' ? (
              <button
                type="button"
                className="share-button"
                aria-pressed={sharing}
                onClick={() => void onShare()}
              >
                {sharing ? 'Stop sharing' : 'Share screen'}
              </button>
            ) : null}
          </div>
          {phase === 'live' ? (
            <div className="mic-options" role="group" aria-label="Microphone options">
              <button type="button" className="mic-chip" aria-pressed={holdToTalk} onClick={() => void toggleHoldToTalk()}>
                {holdToTalk ? 'Hold to talk: on' : 'Hold to talk: off'}
              </button>
              <button
                type="button"
                className="mic-chip"
                aria-pressed={noiseFilter === 'on'}
                disabled={noiseFilter === 'unsupported'}
                onClick={() => void toggleNoiseFilter()}
              >
                {noiseFilter === 'unsupported' ? 'Noise filter: not available' : `Noise filter: ${noiseFilter}`}
              </button>
            </div>
          ) : null}
        </div>
      </section>
      <RoomAudioRenderer />
    </SessionProvider>
  );
}

function ModeSwitch({ mode, onSelect }: { mode: Guidance; onSelect: (mode: Guidance) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useGSAP(() => {
    const track = root.current;
    const marker = thumb.current;
    if (!track || !marker) return;
    const pad = Number.parseFloat(getComputedStyle(track).paddingLeft) || 0;
    const travel = Math.max(0, track.clientWidth - pad * 2 - marker.offsetWidth);
    const mm = gsap.matchMedia();
    mm.add(
      {
        reduce: '(prefers-reduced-motion: reduce)',
        motion: '(prefers-reduced-motion: no-preference)',
      },
      (context) => {
        gsap.to(marker, {
          x: mode === 'expert' ? travel : 0,
          duration: context.conditions?.reduce ? 0 : 0.22,
          ease: 'power3.out',
          overwrite: 'auto',
        });
      },
    );
    return () => mm.revert();
  }, { scope: root, dependencies: [mode] });

  return (
    <div ref={root} className="mode-switch" role="group" aria-label="How the suite is explained">
      <span ref={thumb} className="mode-thumb" aria-hidden="true" />
      <button type="button" aria-pressed={mode === 'guided'} onClick={() => onSelect('guided')}>
        Guided
      </button>
      <button type="button" aria-pressed={mode === 'expert'} onClick={() => onSelect('expert')}>
        Expert
      </button>
    </div>
  );
}

function CameraWell({
  videoRef,
  camError,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  camError: string | null;
}) {
  const people = useParticipants();
  const cameras = useTracks([Track.Source.Camera], { onlySubscribed: true });
  const qa = people.find((person) => !person.isLocal && person.identity.toLowerCase().startsWith('qa-'));
  const qaCamera = cameras.find((track) => track.participant.identity.toLowerCase().startsWith('qa-'));

  return (
    <div className="preview" data-qa={qa ? 'true' : 'false'}>
      <div className="preview-pane">
        {camError ? (
          <p className="cam-error" role="alert">{camError}</p>
        ) : (
          <>
            <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview" />
            <div className="finder">
              <div className="finder-marks" aria-hidden="true">
                <span className="bracket tl" />
                <span className="bracket tr" />
                <span className="bracket bl" />
                <span className="bracket br" />
                <span className="reticle" />
              </div>
              <p className="finder-label">Hold the counter here</p>
            </div>
          </>
        )}
      </div>
      {qa ? (
        <div className="preview-pane qa-pane">
          {qaCamera ? (
            <VideoTrack trackRef={qaCamera} muted playsInline />
          ) : (
            <p className="cam-error">QA camera is opening</p>
          )}
          <p className="qa-name">QA</p>
        </div>
      ) : null}
    </div>
  );
}

function SessionFace({
  phase,
  sharing,
  mode,
}: {
  phase: 'idle' | 'starting' | 'live';
  sharing: boolean;
  mode: Guidance;
}) {
  const { state, audioTrack } = useVoiceAssistant();
  const transcriptions = useTranscriptions();
  const { localParticipant } = useLocalParticipant();
  const qaPresent = useParticipants().some(
    (person) => !person.isLocal && person.identity.toLowerCase().startsWith('qa-'),
  );
  const logRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => {
    return [...transcriptions]
      .filter((line) => line.text.trim().length > 0)
      .sort((a, b) => Number(a.streamInfo.timestamp) - Number(b.streamInfo.timestamp));
  }, [transcriptions]);

  const spoken = useMemo<SpokenLine[]>(() => {
    return lines.map((line) => ({
      id: line.streamInfo.id,
      mine: line.participantInfo.identity === localParticipant.identity,
      text: line.text,
    }));
  }, [lines, localParticipant.identity]);

  const visual = deriveSessionVisual({
    phase,
    voice: state,
    lines: spoken,
    qaPresent,
    sharing,
  });

  const result = useMemo(() => {
    return latestReading(spoken.filter((line) => !line.mine).map((line) => line.text));
  }, [spoken]);

  const anchor = alertLineId(spoken);
  const [alertFor, setAlertFor] = useState<string | null>(null);
  const [alertStart, setAlertStart] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!anchor || anchor === alertFor) return;
    setAlertFor(anchor);
    setAlertStart(Date.now());
  }, [anchor, alertFor]);

  useEffect(() => {
    if (visual !== 'alert' || alertStart == null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [visual, alertStart]);

  const remaining = alertStart == null
    ? REMEASURE_SECONDS
    : Math.max(0, REMEASURE_SECONDS - Math.floor((now - alertStart) / 1000));

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(
        {
          reduce: '(prefers-reduced-motion: reduce)',
          motion: '(prefers-reduced-motion: no-preference)',
        },
        (context) => {
          const reduce = Boolean(context.conditions?.reduce);
          gsap.fromTo(
            '.state-ink',
            { y: reduce ? 0 : 8, autoAlpha: reduce ? 1 : 0 },
            {
              y: 0,
              autoAlpha: 1,
              duration: reduce ? 0 : 0.22,
              ease: 'power2.out',
              overwrite: 'auto',
            },
          );
          if (!reduce && visual === 'connecting') {
            gsap.fromTo(
              '.wait-mark',
              { autoAlpha: 1 },
              { autoAlpha: 0.3, duration: 0.7, stagger: 0.14, yoyo: true, repeat: -1, ease: 'sine.inOut' },
            );
          }
        },
      );
      return () => mm.revert();
    },
    { dependencies: [visual], scope: plateRef, revertOnUpdate: true },
  );

  const title = stateTitle(visual);
  const urgent = visual === 'action' || visual === 'qa';

  return (
    <div
      className="state"
      ref={plateRef}
      data-visual={visual}
      data-log={lines.length === 0 ? 'off' : 'on'}
      role="status"
      aria-live={urgent ? 'assertive' : 'polite'}
    >
      <div className="state-ink">
        {visual === 'connecting' ? (
          <p className="wait-row" aria-hidden="true">
            <span className="wait-mark" />
            <span className="wait-mark" />
            <span className="wait-mark" />
          </p>
        ) : null}
        {visual === 'looking' ? (
          <svg className="state-mark" viewBox="0 0 160 120" aria-hidden="true">
            <path d="M8 40 V14 H34 M126 14 H152 V40 M152 80 V106 H126 M34 106 H8 V80" fill="none" stroke="currentColor" strokeWidth="8" />
          </svg>
        ) : null}
        {visual === 'checking' ? (
          <svg className="state-mark" viewBox="0 0 160 88" aria-hidden="true">
            <path d="M8 16 H152 M8 44 H108 M8 72 H64" fill="none" stroke="currentColor" strokeWidth="8" />
          </svg>
        ) : null}
        <p className="state-word">{title}</p>
        {visual === 'ok' ? <p className="state-detail">Within limits</p> : null}
        {visual === 'alert' ? (
          <p className="state-count">{remaining === 0 ? 'Re-measure now' : `Re-measure in ${formatCountdown(remaining)}`}</p>
        ) : null}
        {visual === 'action' ? (
          <>
            <p className="state-id">{result?.deviationId || 'Deviation number coming'}</p>
            <p className="state-detail">QA notified</p>
          </>
        ) : null}
        {visual === 'qa' ? <p className="state-detail">QA is in the room</p> : null}
        {visual === 'listening' ? (
          <BarVisualizer
            state={state}
            trackRef={audioTrack}
            barCount={7}
            options={{ minHeight: 28, maxHeight: 100 }}
            className="voice-bars"
          />
        ) : null}
        {mode === 'guided' ? <p className="hint">{hintFor(visual)}</p> : null}
        <div className="transcript" ref={logRef} role="log" aria-label="Transcript">
          {lines.map((line) => {
            const operator = line.participantInfo.identity === localParticipant.identity;
            return (
              <p className={operator ? 'line operator' : 'line'} key={line.streamInfo.id}>
                <span className="who">{operator ? 'You' : 'Sterivox'}</span>
                {' '}
                {line.text}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}


const GUIDE = [
  { title: 'Start', text: 'Press Start session' },
  { title: 'Measure', text: 'Say "particle count, needle zone" and hold the counter to the camera' },
  { title: 'Confirm', text: 'Say "yes" if the numbers are right, then answer the question' },
];

function GuideSteps({ phase }: { phase: 'idle' | 'starting' | 'live' }) {
  const transcriptions = useTranscriptions();
  const { localParticipant } = useLocalParticipant();
  const ref = useRef<HTMLOListElement>(null);
  const agentLines = transcriptions
    .filter((line) => line.participantInfo.identity !== localParticipant.identity)
    .map((line) => line.text.toLowerCase());
  const last = agentLines[agentLines.length - 1] ?? '';
  const confirming = /correct\?|is that right|logged|deviation|within limits|alert limit|action/.test(last);
  const step = phase !== 'live' ? 0 : confirming ? 2 : 1;

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      gsap.fromTo('.guide-step[data-current="true"]', { scale: 0.985 }, { scale: 1, duration: 0.2, ease: 'power2.out' });
    },
    { dependencies: [step], scope: ref },
  );

  return (
    <ol className="guide" ref={ref} aria-label="What to do next">
      {GUIDE.map((item, index) => (
        <li
          key={item.title}
          className="guide-step"
          data-current={index === step}
          data-done={index < step}
          aria-current={index === step ? 'step' : undefined}
        >
          <span className="guide-num">{index < step ? '✓' : index + 1}</span>
          <span className="guide-copy">
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
