import { useCallback, useEffect, useRef, useState } from 'react';
import {
  playJudgeHoverSfx,
  playJudgeTapSfx,
  playJudgeWarpSfx,
  playMemeLoomSfx,
  playPixelSpeechBlip,
} from '../sfx';

type AnimVariant = 'warp' | 'drop' | 'peek' | 'glitch';
type Gaze = 'quiz' | 'user' | 'squint' | 'wide' | 'meme-stare';
type VoiceKind = 'auditor' | 'intern' | 'muffled';

type ScenePhase =
  | 'auditor-enter'
  | 'auditor-idle'
  | 'auditor-exit'
  | 'away'
  | 'intern-enter'
  | 'auditor-loom'
  | 'mouth-cover'
  | 'drag-away'
  | 'auditor-return';

const INTRO_LINES = [
  'Oh. You again. Pick fast.',
  'Checking your architecture IQ...',
  'I see two bad guesses already.',
  'Take your time. Production is burning.',
  'Hm. Confident posture. Let us see.',
  'Logging this decision for the post-mortem.',
] as const;

const EXIT_LINES = [
  'I cannot watch this. Leaving.',
  'Stepping out to page SRE.',
  'Need coffee before I grade that.',
  'Do not touch anything while I am gone.',
  'Saving this replay for laughs.',
  'Be right back. Probably.',
] as const;

const HOVER_LINES = [
  'Stop hovering me. Read the choices.',
  'My monocle detects hesitation.',
  'I am not a hint button.',
  'Keep staring and the DB melts.',
  'Do I look like documentation?',
  'Suspicious cursor movement.',
] as const;

const TAP_LINES = [
  'Excuse me. Hands off the auditor.',
  'Boop logged as SEV-4.',
  'Clicking me will not add replicas.',
  'No, I will not tell you which one.',
  'Statistically, one of those hurts less.',
  'Bold click. Questionable judgment.',
  'That tickles my circuit breaker.',
  'I judge. I do not rescue.',
] as const;

const JUDGE_LINES = [
  'Bold choice. Are you sure?',
  'Interesting... wrong? Or genius?',
  'Mm. That is definitely a button.',
  'The previous engineer tried that too.',
  'Huh. Bold move in production.',
  'My logs say "maybe." Very helpful.',
  'Whoa. Did you even read the other column?',
  'Suspiciously fast click.',
  'Wait — you really want to ship that?',
  'I am writing that down. No comment.',
  'Could save us. Could double the fire.',
  'Oh, sure, blame the traffic.',
] as const;

const INTERN_LEAK_LINES = [
  'Psst! Pick the one with the—',
  'Hey! Quick tip, never do blind—',
  'I read the runbook! You should—',
  'Secret hint! The best fix is—',
] as const;

const MUFFLED_LINES = [
  'MMMPH!! MMMPHH!!',
  'MMFF! MMPH! HMPFF!!',
  'MMPH—! HMMMMFF!!',
] as const;

const SOLO_RETURN_LINES = [
  'Anyway. Where were we?',
  'Nobody was here. Keep guessing.',
  'What intern? We do not have interns.',
  'Ignore that noise. Choose wisely.',
] as const;

const VARIANTS: readonly AnimVariant[] = ['warp', 'drop', 'peek', 'glitch'];

function makeLcg(seed = 0x51a7f31) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function AuditorSprite({ gaze }: { gaze: Gaze }) {
  const isMeme = gaze === 'meme-stare';
  const eyeOffsetX = gaze === 'quiz' ? -1 : 0;

  return (
    <svg
      className="quiz-sprite"
      viewBox="0 0 24 26"
      width={72}
      height={78}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {/* Cat-eared pointed hood silhouette (subtle nod to the meme stare) */}
      <rect x={3} y={1} width={3} height={3} fill="#090b0f" />
      <rect x={4} y={2} width={2} height={2} fill="#464b68" />
      <rect x={18} y={1} width={3} height={3} fill="#090b0f" />
      <rect x={18} y={2} width={2} height={2} fill="#464b68" />

      {/* Outer dark outline */}
      <rect x={4} y={4} width={16} height={15} fill="#090b0f" />
      <rect x={2} y={7} width={20} height={11} fill="#090b0f" />
      <rect x={5} y={18} width={14} height={5} fill="#090b0f" />
      <rect x={3} y={21} width={4} height={3} fill="#090b0f" />
      <rect x={10} y={22} width={4} height={3} fill="#090b0f" />
      <rect x={17} y={21} width={4} height={3} fill="#090b0f" />

      {/* Graphite & muted violet cloak body */}
      <rect x={5} y={5} width={14} height={12} fill="#2d3247" />
      <rect x={3} y={8} width={18} height={9} fill="#2d3247" />
      <rect x={5} y={5} width={14} height={2} fill="#464d6d" />
      <rect x={6} y={17} width={12} height={5} fill="#202436" />
      <rect x={4} y={20} width={3} height={3} fill="#202436" />
      <rect x={10} y={20} width={4} height={4} fill="#202436" />
      <rect x={17} y={20} width={3} height={3} fill="#202436" />

      {/* Inner cowl visor shadow */}
      <rect x={5} y={8} width={14} height={7} fill="#11131d" />

      {/* Subtle violet collar trim */}
      <rect x={6} y={16} width={12} height={1} fill="#6b5fa8" />
      <rect x={11} y={17} width={2} height={2} fill="#d49a3a" />

      {/* Eyes */}
      {isMeme ? (
        <>
          <rect x={6} y={9} width={4} height={4} fill="#f0f2f8" />
          <rect x={7} y={10} width={2} height={3} fill="#090b0f" />
          <rect x={7} y={10} width={1} height={1} fill="#ffffff" />
          <rect x={14} y={9} width={4} height={4} fill="#f0f2f8" />
          <rect x={15} y={10} width={2} height={3} fill="#090b0f" />
          <rect x={15} y={10} width={1} height={1} fill="#ffffff" />
          {/* Tiny stoic cat nose/mouth line */}
          <rect x={11} y={13} width={2} height={1} fill="#8e96a8" />
        </>
      ) : gaze === 'squint' ? (
        <>
          <rect x={6 + eyeOffsetX} y={11} width={4} height={1} fill="#e8b85f" />
          <rect x={14 + eyeOffsetX} y={11} width={4} height={1} fill="#e8b85f" />
          <rect x={6 + eyeOffsetX} y={10} width={3} height={1} fill="#a88038" />
          <rect x={15 + eyeOffsetX} y={10} width={3} height={1} fill="#a88038" />
        </>
      ) : gaze === 'wide' ? (
        <>
          <rect x={6 + eyeOffsetX} y={9} width={4} height={4} fill="#f0f2f8" />
          <rect x={8 + eyeOffsetX} y={10} width={1} height={2} fill="#090b0f" />
          <rect x={14 + eyeOffsetX} y={9} width={4} height={4} fill="#f0f2f8" />
          <rect x={16 + eyeOffsetX} y={10} width={1} height={2} fill="#090b0f" />
        </>
      ) : (
        <>
          <rect x={6 + eyeOffsetX} y={10} width={3} height={3} fill="#e8b85f" />
          <rect x={6 + eyeOffsetX} y={10} width={1} height={1} fill="#fff4d6" />
          <rect x={15 + eyeOffsetX} y={10} width={3} height={3} fill="#e8b85f" />
          <rect x={15 + eyeOffsetX} y={10} width={1} height={1} fill="#fff4d6" />
          {/* Monocle rim on right eye */}
          <rect x={14 + eyeOffsetX} y={9} width={5} height={1} fill="#8fa6ec" />
          <rect x={14 + eyeOffsetX} y={13} width={5} height={1} fill="#8fa6ec" />
          <rect x={18 + eyeOffsetX} y={10} width={1} height={3} fill="#8fa6ec" />
          <rect x={19 + eyeOffsetX} y={14} width={1} height={2} fill="#8fa6ec" />
        </>
      )}
    </svg>
  );
}

function InternSprite({ panicked, covered }: { panicked: boolean; covered: boolean }) {
  return (
    <svg
      className="quiz-sprite"
      viewBox="0 0 22 22"
      width={60}
      height={60}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {/* Antenna */}
      <rect x={10} y={1} width={2} height={3} fill="#090b0f" />
      <rect x={10} y={1} width={2} height={2} fill="#4cc38a" />

      {/* Outer silhouette */}
      <rect x={4} y={4} width={14} height={13} fill="#090b0f" />
      <rect x={2} y={7} width={18} height={8} fill="#090b0f" />
      <rect x={6} y={17} width={4} height={3} fill="#090b0f" />
      <rect x={12} y={17} width={4} height={3} fill="#090b0f" />

      {/* Mint-teal eager rookie body */}
      <rect x={5} y={5} width={12} height={11} fill="#2e7d6c" />
      <rect x={3} y={8} width={16} height={6} fill="#2e7d6c" />
      <rect x={5} y={5} width={12} height={2} fill="#4cc38a" />
      <rect x={7} y={17} width={2} height={2} fill="#235c50" />
      <rect x={13} y={17} width={2} height={2} fill="#235c50" />

      {/* Face plate */}
      <rect x={5} y={7} width={12} height={7} fill="#0d131a" />

      {/* Eyes */}
      {panicked ? (
        <>
          <rect x={6} y={8} width={4} height={4} fill="#eef1fb" />
          <rect x={7} y={9} width={1} height={2} fill="#090b0f" />
          <rect x={12} y={8} width={4} height={4} fill="#eef1fb" />
          <rect x={13} y={9} width={1} height={2} fill="#090b0f" />
        </>
      ) : (
        <>
          <rect x={7} y={9} width={2} height={2} fill="#a3f0c8" />
          <rect x={13} y={9} width={2} height={2} fill="#a3f0c8" />
          {/* Eager little smile */}
          <rect x={9} y={12} width={4} height={1} fill="#4cc38a" />
        </>
      )}

      {/* Auditor's gloved hand clamped over Intern's mouth from behind! */}
      {covered && (
        <g>
          <rect x={3} y={11} width={16} height={5} fill="#090b0f" />
          <rect x={4} y={12} width={14} height={3} fill="#464d6d" />
          <rect x={5} y={12} width={12} height={1} fill="#6e7699" />
          {/* Finger lines */}
          <rect x={8} y={13} width={1} height={2} fill="#202436" />
          <rect x={11} y={13} width={1} height={2} fill="#202436" />
          <rect x={14} y={13} width={1} height={2} fill="#202436" />
        </g>
      )}
    </svg>
  );
}

export interface QuizMascotAgentProps {
  selectedImmId: string;
  selectedPermId: string;
  reducedMotion: boolean;
}

export function QuizMascotAgent({
  selectedImmId,
  selectedPermId,
  reducedMotion,
}: QuizMascotAgentProps) {
  const [scene, setScene] = useState<ScenePhase>('auditor-enter');
  const [variant, setVariant] = useState<AnimVariant>('warp');
  const [gaze, setGaze] = useState<Gaze>('user');
  const [speechFull, setSpeechFull] = useState<string>('');
  const [speechShown, setSpeechShown] = useState<string>('');
  const [speechVoice, setSpeechVoice] = useState<VoiceKind>('auditor');

  const rngRef = useRef(makeLcg(0x7c9b31));
  const variantIdxRef = useRef(0);
  const cycleCountRef = useRef(0);
  const mountChoiceRef = useRef(true);
  const auditorWrapRef = useRef<HTMLButtonElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const speechIntervalRef = useRef<number | null>(null);
  const sceneRef = useRef<ScenePhase>(scene);
  sceneRef.current = scene;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const pick = useCallback(<T,>(list: readonly T[]): T => {
    const idx = Math.floor(rngRef.current() * list.length);
    return list[idx] ?? list[0]!;
  }, []);

  const say = useCallback(
    (text: string, voice: VoiceKind = 'auditor') => {
      if (speechIntervalRef.current !== null) {
        window.clearInterval(speechIntervalRef.current);
        speechIntervalRef.current = null;
      }
      setSpeechVoice(voice);
      setSpeechFull(text);

      if (reducedRef.current) {
        setSpeechShown(text);
        return;
      }

      setSpeechShown('');
      let pos = 0;
      let blipCount = 0;
      speechIntervalRef.current = window.setInterval(() => {
        pos += 1;
        const ch = text[pos - 1] ?? '';
        setSpeechShown(text.slice(0, pos));
        if (ch !== ' ' && ch !== '' && blipCount % 2 === 0) {
          playPixelSpeechBlip(voice, ch.charCodeAt(0));
        }
        if (ch !== ' ') blipCount += 1;
        if (pos >= text.length && speechIntervalRef.current !== null) {
          window.clearInterval(speechIntervalRef.current);
          speechIntervalRef.current = null;
        }
      }, 26);
    },
    [],
  );

  // Main autonomous choreography loop (Auditor visits + alternating Intern Meme Gag)
  const startAuditorCycle = useCallback(
    (returnFromMeme = false) => {
      clearScheduled();
      const nextVar = VARIANTS[variantIdxRef.current % VARIANTS.length]!;
      variantIdxRef.current += 1;
      setVariant(nextVar);
      setScene(returnFromMeme ? 'auditor-return' : 'auditor-enter');
      setGaze(returnFromMeme ? 'squint' : 'quiz');
      playJudgeWarpSfx('in');
      say(returnFromMeme ? pick(SOLO_RETURN_LINES) : pick(INTRO_LINES), 'auditor');

      scheduleTimer(() => {
        setScene('auditor-idle');
        setGaze('user');
      }, 420);

      const dwellMs = 10500 + Math.floor(rngRef.current() * 2600);
      scheduleTimer(() => {
        setScene('auditor-exit');
        setGaze('squint');
        say(pick(EXIT_LINES), 'auditor');
        playJudgeWarpSfx('out');

        scheduleTimer(() => {
          setScene('away');
          setSpeechFull('');
          setSpeechShown('');

          scheduleTimer(() => {
            cycleCountRef.current += 1;
            const runMeme = cycleCountRef.current % 2 === 1;
            if (!runMeme) {
              startAuditorCycle(false);
              return;
            }

            // 5-stage meme gag: Intern sneaks in → Auditor looms → mouth covered → dragged off → solo return
            setScene('intern-enter');
            setGaze('meme-stare');
            playJudgeWarpSfx('in');
            say(pick(INTERN_LEAK_LINES), 'intern');

            scheduleTimer(() => {
              setScene('auditor-loom');
              playMemeLoomSfx();
            }, 1700);

            scheduleTimer(() => {
              setScene('mouth-cover');
              say(pick(MUFFLED_LINES), 'muffled');
            }, 2550);

            scheduleTimer(() => {
              setScene('drag-away');
              playJudgeWarpSfx('out');
            }, 3800);

            scheduleTimer(() => {
              setScene('away');
              setSpeechFull('');
              setSpeechShown('');
              scheduleTimer(() => startAuditorCycle(true), 780);
            }, 4300);
          }, 2200);
        }, 720);
      }, dwellMs);
    },
    [clearScheduled, pick, say, scheduleTimer],
  );

  useEffect(() => {
    startAuditorCycle(false);
    return () => {
      clearScheduled();
      if (speechIntervalRef.current !== null) {
        window.clearInterval(speechIntervalRef.current);
      }
    };
  }, [startAuditorCycle, clearScheduled]);

  // Judge whatever choice the player clicks (randomly confusing praise or doubt)
  useEffect(() => {
    if (mountChoiceRef.current) {
      mountChoiceRef.current = false;
      return;
    }
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-enter' && cur !== 'auditor-return') return;
    setGaze('quiz');
    say(pick(JUDGE_LINES), 'auditor');
    const lookTimer = window.setTimeout(() => {
      setGaze(rngRef.current() > 0.5 ? 'squint' : 'user');
    }, 360);
    return () => window.clearTimeout(lookTimer);
  }, [selectedImmId, selectedPermId, pick, say]);

  const handleHover = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'mouse') return;
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-return') return;
    playJudgeHoverSfx();
    setGaze('squint');
    say(pick(HOVER_LINES), 'auditor');
  };

  const handleLeave = () => {
    const cur = sceneRef.current;
    if (cur === 'auditor-idle' || cur === 'auditor-return') {
      setGaze('user');
    }
  };

  const handleTap = () => {
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-return') return;
    playJudgeTapSfx();
    setGaze(rngRef.current() > 0.5 ? 'wide' : 'squint');
    say(pick(TAP_LINES), 'auditor');
    if (!reducedRef.current && auditorWrapRef.current) {
      auditorWrapRef.current.animate(
        [
          { transform: 'translateY(0) rotate(0deg) scale(1)' },
          { transform: 'translateY(-4px) rotate(-5deg) scale(1.06)' },
          { transform: 'translateY(1px) rotate(3deg) scale(0.98)' },
          { transform: 'translateY(0) rotate(0deg) scale(1)' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      );
    }
  };

  const showAuditorSolo =
    scene === 'auditor-enter' ||
    scene === 'auditor-idle' ||
    scene === 'auditor-exit' ||
    scene === 'auditor-return';

  const showMemeScene =
    scene === 'intern-enter' ||
    scene === 'auditor-loom' ||
    scene === 'mouth-cover' ||
    scene === 'drag-away';

  const showSpeech = speechFull.length > 0 && scene !== 'away' && scene !== 'drag-away';

  const auditorName =
    speechVoice === 'intern' || speechVoice === 'muffled' ? 'INTERN' : 'AUDITOR';

  return (
    <div className="quiz-agent-dock" aria-live="polite">
      {showSpeech && (
        <div className={`quiz-speech voice-${speechVoice}`}>
          <span className="quiz-speech-who">{auditorName}</span>
          <span className="quiz-speech-text">{speechShown}</span>
        </div>
      )}

      <div className="quiz-stage">
        {showAuditorSolo && (
          <button
            ref={auditorWrapRef}
            type="button"
            className={`quiz-actor quiz-auditor variant-${variant} state-${scene}`}
            onPointerEnter={handleHover}
            onPointerLeave={handleLeave}
            onClick={handleTap}
            aria-label="Quiz Auditor mascot"
          >
            <AuditorSprite gaze={gaze} />
          </button>
        )}

        {showMemeScene && (
          <div className={`quiz-meme-pair state-${scene}`}>
            {(scene === 'auditor-loom' || scene === 'mouth-cover' || scene === 'drag-away') && (
              <div className={`quiz-meme-auditor state-${scene}`} aria-hidden="true">
                <AuditorSprite gaze="meme-stare" />
              </div>
            )}
            <div className={`quiz-meme-intern state-${scene}`} aria-hidden="true">
              <InternSprite
                panicked={scene === 'mouth-cover' || scene === 'drag-away'}
                covered={scene === 'mouth-cover' || scene === 'drag-away'}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
