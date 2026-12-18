'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useGSAP } from '@gsap/react';
import {
  BarVisualizer,
  RoomAudioRenderer,
  SessionProvider,
  useLocalParticipant,
  useSession,
  useTranscriptions,
  useVoiceAssistant,
} from '@livekit/components-react';
import gsap from 'gsap';
import {
  ConnectionState,
  RoomEvent,
  Track,
  createLocalVideoTrack,
  type LocalVideoTrack,
} from 'livekit-client';
import { TokenSource } from 'livekit-client';
import { latestReading, type ReadingResult, type ReadingVerdict } from '@/lib/reading-result';

gsap.registerPlugin(useGSAP);

const STATE_WORD: Record<string, string> = {
  disconnected: 'Quiet',
  connecting: 'Joining',
  initializing: 'Joining',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

function prefersStillMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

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

  const phase =
    session.connectionState === ConnectionState.Connected ||
    session.connectionState === ConnectionState.Reconnecting ||
    session.connectionState === ConnectionState.SignalReconnecting
      ? 'live'
      : session.connectionState === ConnectionState.Connecting
        ? 'starting'
        : 'idle';

  useGSAP(
    () => {
      if (prefersStillMotion()) return;
      gsap.fromTo(
        '.motion-state',
        { y: 14, opacity: 0.55 },
        { y: 0, opacity: 1, duration: 0.42, ease: 'power3.out', stagger: 0.05, overwrite: 'auto' },
      );
    },
    { dependencies: [phase], scope: rootRef, revertOnUpdate: true },
  );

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
    : pending === 'start' || phase === 'starting'
      ? 'Starting session'
      : phase === 'live'
        ? 'End session'
        : 'Start session';

  return (
    <SessionProvider session={session}>
      <section className="console" ref={rootRef} aria-label="Sterivox operator console">
        <header className="mast">
          <h1>Sterivox</h1>
          <p className="place">Fill Suite 2</p>
        </header>

        <div className="stage motion-state">
          <div className="preview">
            {camError ? (
              <p className="cam-error" role="alert">{camError}</p>
            ) : (
              <>
                <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview" />
                <div className="finder">
                  <span className="bracket tl" />
                  <span className="bracket tr" />
                  <span className="bracket bl" />
                  <span className="bracket br" />
                  <p className="finder-label">Hold the counter here</p>
                </div>
              </>
            )}
          </div>
          <LiveRail />
        </div>

        <div className="action-bar motion-state">
          {sessionError ? (
            <p className="session-error" role="alert">{sessionError}</p>
          ) : null}
          <div className="buttons">
            <button
              type="button"
              className="session-button"
              data-phase={phase}
              onClick={() => void onPress()}
              disabled={pending !== null || phase === 'starting'}
            >
              {buttonLabel}
            </button>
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
        </div>
      </section>
      <RoomAudioRenderer />
    </SessionProvider>
  );
}

function LiveRail() {
  const { state, audioTrack } = useVoiceAssistant();
  const transcriptions = useTranscriptions();
  const { localParticipant } = useLocalParticipant();
  const logRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => {
    return [...transcriptions]
      .filter((line) => line.text.trim().length > 0)
      .sort((a, b) => Number(a.streamInfo.timestamp) - Number(b.streamInfo.timestamp));
  }, [transcriptions]);

  const result = useMemo(() => {
    const agentLines = lines
      .filter((line) => line.participantInfo.identity !== localParticipant.identity)
      .map((line) => line.text);
    return latestReading(agentLines);
  }, [lines, localParticipant.identity]);

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines]);

  const word = state ? STATE_WORD[state] ?? 'Quiet' : 'Quiet';

  return (
    <div className="rail">
      <StatusBanner result={result} />
      <div className="voice" aria-hidden={false}>
        <p className="voice-state">{word}</p>
        <BarVisualizer
          state={state}
          trackRef={audioTrack}
          barCount={7}
          options={{ minHeight: 46, maxHeight: 100 }}
          className="voice-bars"
        />
      </div>
      <div className="transcript" ref={logRef} role="log" aria-label="Transcript" aria-live="polite">
        {lines.length === 0 ? (
          <p className="transcript-empty">Say particle count, then hold the counter in the frame.</p>
        ) : (
          lines.map((line) => {
            const operator = line.participantInfo.identity === localParticipant.identity;
            return (
              <p className={operator ? 'line operator' : 'line'} key={line.streamInfo.id}>
                <span className="who">{operator ? 'You' : 'Sterivox'}</span>
                {' '}
                {line.text}
              </p>
            );
          })
        )}
      </div>
    </div>
  );
}

function StatusBanner({ result }: { result: ReadingResult | null }) {
  const scope = useRef<HTMLDivElement>(null);
  const verdict: ReadingVerdict | 'idle' = result?.verdict ?? 'idle';
  const deviationId = result?.deviationId ?? '';

  useGSAP(
    () => {
      if (prefersStillMotion()) return;
      gsap.fromTo(
        '.banner-ink',
        { y: 18, filter: 'blur(8px)', opacity: 0 },
        { y: 0, filter: 'blur(0px)', opacity: 1, duration: 0.48, ease: 'power3.out', overwrite: 'auto' },
      );
    },
    { dependencies: [verdict, deviationId], scope, revertOnUpdate: true },
  );

  const word = verdict === 'ok'
    ? 'OK'
    : verdict === 'alert'
      ? 'ALERT'
      : verdict === 'action'
        ? 'ACTION'
        : 'Waiting';

  const detail = verdict === 'ok'
    ? 'Within limits'
    : verdict === 'alert'
      ? 'Above the alert limit'
      : verdict === 'action'
        ? null
        : 'No reading yet';

  return (
    <div
      className="banner"
      ref={scope}
      data-verdict={verdict}
      role="status"
      aria-live={verdict === 'action' ? 'assertive' : 'polite'}
    >
      <div className="banner-ink">
        <p className="banner-word">{word}</p>
        {verdict === 'action' ? (
          <>
            <p className="banner-id">{deviationId || 'Deviation number coming'}</p>
            <p className="banner-detail">QA notified – QA can join</p>
          </>
        ) : (
          <p className="banner-detail">{detail}</p>
        )}
      </div>
    </div>
  );
}
