// @ts-nocheck -- imported original app code, kept unchanged
import React, { lazy, Suspense, useState, useEffect } from 'react';
import { useBot } from '../context/BotContext';
import { Shell } from './Shell';
import {
  CURRENCY_PAIRS,
  OTC_PAIRS,
  LIVE_TIMERS,
  FUTURE_TIMERS,
  formatTime,
} from '../constants.ts';
import { SignalItem } from '../types.ts';
import { parseTimerDurationMs, playSignalCatchNotification } from '../utils/marketSimulator.ts';
import {
  checkRisk, loadRiskDay, loadRiskSettings, nextEntryTime, notifyAlert,
  runSignalPipeline, saveRiskDay, settleOutcome, shortNoTradeReason, SIGNAL_STEPS,
} from '../utils/traderTools.ts';
import { loadMarketContextEnabled } from '../utils/marketContext.ts';
import {
  Zap,
  Clock,
  Globe,
  ChevronDown,
  Brain,
  TrendingUp,
  Activity,
  Layers,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Copy,
  Check,
  List,
  Search,
  BarChart3,
  Share2,
  Percent,
  Target,
  ShieldCheck,
  DollarSign,
  Gauge,
  Sparkles,
} from 'lucide-react';

const PairChart = lazy(() =>
  import('./PairChart').then((module) => ({ default: module.PairChart })),
);

interface ScanStepItem {
  title: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const SCAN_STEPS: ScanStepItem[] = [
  { title: 'Scanning Market Data', icon: Search },
  { title: 'Analyzing Price Action', icon: BarChart3 },
  { title: 'Checking Market Trends', icon: TrendingUp },
  { title: 'Detecting Patterns', icon: Share2 },
  { title: 'Backtesting Setups', icon: Percent },
  { title: 'Finalizing Signal', icon: Target },
];

const LOSS_STREAK_KEY = 'frk_consecutive_losses';
const COOLDOWN_UNTIL_KEY = 'frk_signal_cooldown_until';
const RECORDED_SIGNAL_KEY = 'frk_last_outcome_signal';
const LOSS_STREAK_LIMIT = 3;
const COOLDOWN_DURATION_MS = 15 * 60 * 1000;

const readCooldownUntil = () => {
  const savedUntil = Number(localStorage.getItem(COOLDOWN_UNTIL_KEY));
  return Number.isFinite(savedUntil) && savedUntil > Date.now() ? savedUntil : 0;
};

const formatCooldown = (seconds: number) =>
  `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;

export const DashboardView: React.FC = () => {
  const { addSignal, updateSignal, navigateTo, signals } = useBot();

  const [marketType, setMarketType] = useState<'OTC Markets' | 'Live Markets'>('OTC Markets');
  const [selectedPair, setSelectedPair] = useState<string>(OTC_PAIRS[0]);
  const [timer, setTimer] = useState<string>(LIVE_TIMERS[0]);
  const [mode, setMode] = useState<'live' | 'future'>('live');
  const [futureEntryTime, setFutureEntryTime] = useState<string>('');

  const [stage, setStage] = useState<'idle' | 'loading' | 'result'>('idle');
  const [activeSignal, setActiveSignal] = useState<SignalItem | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [scanStepIndex, setScanStepIndex] = useState<number>(0);
  const [stepStates, setStepStates] = useState<Record<string, 'pending' | 'active' | 'done' | 'error'>>({});
  const [stepDetails, setStepDetails] = useState<Record<string, string>>({});
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isPriceCopied, setIsPriceCopied] = useState<boolean>(false);

  // Live trade expiry countdown
  const [tradeSecondsLeft, setTradeSecondsLeft] = useState<number>(0);
  const [tradeTotalSeconds, setTradeTotalSeconds] = useState<number>(60);
  const [isTradeExpired, setIsTradeExpired] = useState<boolean>(false);
  const [consecutiveLosses, setConsecutiveLosses] = useState<number>(() => {
    const savedCount = Number(localStorage.getItem(LOSS_STREAK_KEY));
    return Number.isInteger(savedCount) && savedCount > 0 ? savedCount : 0;
  });
  const [cooldownUntil, setCooldownUntil] = useState<number>(readCooldownUntil);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.ceil((readCooldownUntil() - Date.now()) / 1000)),
  );
  const [showPauseDialog, setShowPauseDialog] = useState<boolean>(() => readCooldownUntil() > 0);
  const [noTradeReason, setNoTradeReason] = useState<string | null>(null);
  const [recordedSignalId, setRecordedSignalId] = useState<string | null>(() =>
    localStorage.getItem(RECORDED_SIGNAL_KEY),
  );
  const [recordedOutcome, setRecordedOutcome] = useState<'win' | 'loss' | null>(null);
  const availablePairs = marketType === 'Live Markets' ? CURRENCY_PAIRS : OTC_PAIRS;
  const availableTimers = mode === 'live' ? LIVE_TIMERS : FUTURE_TIMERS;
  const hasRecordedOutcome = Boolean(activeSignal && recordedSignalId === activeSignal.id);
  const isCooldownActive = cooldownSecondsLeft > 0;

  useEffect(() => {
    if (!cooldownUntil) {
      const savedUntil = Number(localStorage.getItem(COOLDOWN_UNTIL_KEY));
      if (savedUntil > 0 && savedUntil <= Date.now()) {
        localStorage.removeItem(COOLDOWN_UNTIL_KEY);
        localStorage.removeItem(LOSS_STREAK_KEY);
        setConsecutiveLosses(0);
      }
      return;
    }

    const updateCooldown = () => {
      const secondsLeft = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSecondsLeft(secondsLeft);
      if (secondsLeft === 0) {
        localStorage.removeItem(COOLDOWN_UNTIL_KEY);
        localStorage.removeItem(LOSS_STREAK_KEY);
        setConsecutiveLosses(0);
        setCooldownUntil(0);
      }
    };

    updateCooldown();
    const interval = window.setInterval(updateCooldown, 1000);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  useEffect(() => {
    if (!noTradeReason) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNoTradeReason(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noTradeReason]);

  const handleModeChange = (newMode: 'live' | 'future') => {
    setMode(newMode);
    const timers = newMode === 'live' ? LIVE_TIMERS : FUTURE_TIMERS;
    setTimer(timers[0]);
    if (newMode === 'future' && !futureEntryTime) {
      // Default to 5 minutes in future
      const future = new Date(Date.now() + 5 * 60 * 1000);
      setFutureEntryTime(future.toISOString().slice(0, 16));
    }
  };

  // Signal generation: 6 real steps in order (scan -> price action ->
  // trend -> patterns -> backtest -> finalize). Each step does its own
  // computation and is awaited before the next; the checklist reflects
  // actual progress, not a timer. Any step failure = error, no signal.
  useEffect(() => {
    if (stage !== 'loading') return;
    let cancelled = false;
    setScanStepIndex(0);
    setStepStates({});
    setStepDetails({});

    (async () => {
      try {
        const cleanPair = selectedPair.replace(/\s*\(OTC\)/i, '').trim();
        const durationMs = parseTimerDurationMs(timer);
        const result = await runSignalPipeline({
          expiryCandles: Math.max(1, Math.ceil(durationMs / 60000)),
          requireFresh: marketType === 'Live Markets',
          minStepMs: 300,
          fetchCandles: async () => {
            const res = await fetch(
              `/api/public/market/candles?symbol=${encodeURIComponent(cleanPair)}&interval=1m&limit=300`,
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok || !Array.isArray(data.candles)) {
              throw new Error(data.error || 'Market data unavailable. No signal generated.');
            }
            return { candles: data.candles, source: data.source };
          },
          fetchMarketContext: loadMarketContextEnabled() ? async () => {
            const res = await fetch(
              `/api/public/market-context?pair=${encodeURIComponent(cleanPair)}&market=${marketType === 'Live Markets' ? 'live' : 'otc'}`,
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) return null;
            return data;
          } : undefined,
          riskCheck: () => {
            const overrideStreak = Number(localStorage.getItem('frk_risk_override_streak'));
            return checkRisk(loadRiskSettings(), loadRiskDay(),
              overrideStreak === consecutiveLosses ? 0 : consecutiveLosses,
              Date.now() < cooldownUntil);
          },
          onStep: (id, status, detail) => {
            if (cancelled) return;
            const idx = SIGNAL_STEPS.findIndex((step) => step.id === id);
            if (idx >= 0) setScanStepIndex(status === 'done' ? Math.min(idx + 1, SIGNAL_STEPS.length) : idx);
            setStepStates((prev) => ({ ...prev, [id]: status }));
            if (detail) setStepDetails((prev) => ({ ...prev, [id]: detail }));
          },
        });
        if (cancelled) return;
        const { analysis, backtest: bt } = result;
        const entryMs = mode === 'future' && futureEntryTime
          ? new Date(futureEntryTime).getTime()
          : nextEntryTime(Date.now()).entryMs;
        const decimals = cleanPair.includes('JPY') ? 3 : 5;
        const newSig: SignalItem = {
          id: `FRK-${entryMs.toString(36).toUpperCase()}`,
          pair: selectedPair, market: marketType, timer, mode,
          direction: analysis.direction,
          entry: new Date(entryMs).toISOString(),
          expiry: new Date(entryMs + durationMs).toISOString(),
          accuracy: `${analysis.confidence}%`,
          strength: analysis.setup.replace(/_/g, ' '),
          strikePrice: analysis.lastClose.toFixed(decimals),
          payout: 'Check Quotex',
          rsi: analysis.rsi.toFixed(1),
          macd: analysis.macd.toFixed(5),
          stoch: `%K ${analysis.stochK.toFixed(1)}`,
          maVote: analysis.maVote,
          confidence: `${analysis.confidence}%`,
          setup: analysis.setup.replace(/_/g, ' '),
          backtest: bt.occurrences > 0
            ? `${bt.wins}W/${bt.losses}L of ${bt.occurrences} similar setups${bt.winRate !== null ? ` (${bt.winRate}% historical)` : ''} — ${bt.verdict}`
            : bt.verdict,
          reasons: analysis.reasons,
          marketContext: analysis.marketSummary,
          outcome: 'PENDING',
          candleTime: analysis.candleTime,
          dataAgeSeconds: analysis.dataAgeSeconds,
          source: marketType === 'OTC Markets'
            ? `${result.source || 'Market data'} underlying pair (not exact Quotex OTC price)`
            : `${result.source || 'Market data'} live market`,
        };
        const day = loadRiskDay();
        day.signalsToday += 1;
        saveRiskDay(day);
        setRecordedOutcome(null);
        playSignalCatchNotification();
        // Brief all-checks state so the completed 6 steps are visible.
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (cancelled) return;
        if (newSig.direction === 'NO_TRADE') {
          // No big result card for NO TRADE: minimal popup only, then
          // back to generate state. Not added to history, not a loss.
          setActiveSignal(null);
          setStage('idle');
          setNoTradeReason(shortNoTradeReason(analysis));
          notifyAlert('FR-KING', 'WAIT — NO TRADE. Trade after 15 minutes.');
        } else {
          setActiveSignal(newSig);
          addSignal(newSig);
          notifyAlert('FR-KING signal ready', `${newSig.pair} ${newSig.direction} — entry ${formatTime(newSig.entry)}`);
          setStage('result');
        }
      } catch (err) {
        if (cancelled) return;
        // Failed step stays marked error on the checklist briefly,
        // then back to idle with the honest error. No fake signal.
        setErrorMsg(err instanceof Error ? err.message : 'Market data unavailable. No signal generated.');
        await new Promise((resolve) => setTimeout(resolve, 1200));
        if (!cancelled) setStage('idle');
      }
    })();
    return () => { cancelled = true; };
    // addSignal intentionally not a dependency: its identity can change
    // per render, which would restart the pipeline in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, selectedPair, marketType, timer, mode, futureEntryTime]);

  // Live active trade expiry countdown effect
  useEffect(() => {
    if (stage !== 'result' || !activeSignal) return;

    const expiryTime = new Date(activeSignal.expiry).getTime();
    const entryTime = new Date(activeSignal.entry).getTime();
    const total = Math.max(1, Math.round((expiryTime - entryTime) / 1000));
    setTradeTotalSeconds(total);

    const checkTimer = () => {
      const now = Date.now();
      const diff = Math.round((expiryTime - now) / 1000);
      if (diff <= 0) {
        setTradeSecondsLeft(0);
        setIsTradeExpired(true);
      } else {
        setTradeSecondsLeft(diff);
        setIsTradeExpired(false);
      }
    };

    checkTimer();
    const interval = window.setInterval(checkTimer, 1000);
    return () => window.clearInterval(interval);
  }, [stage, activeSignal]);

  // Auto-settle outcome after expiry against real candles. Never invent:
  // if the expiry candle is not available yet, stay PENDING and retry.
  useEffect(() => {
    if (stage !== 'result' || !activeSignal || !isTradeExpired) return;
    if (activeSignal.direction === 'NO_TRADE') return;
    if (activeSignal.outcome && activeSignal.outcome !== 'PENDING') return;
    let cancelled = false;
    const settle = async () => {
      try {
        const cleanPair = activeSignal.pair.replace(/\s*\(OTC\)/i, '').trim();
        const res = await fetch(
          `/api/public/market/candles?symbol=${encodeURIComponent(cleanPair)}&interval=1m&limit=60`,
        );
        const data = await res.json().catch(() => ({}));
        if (cancelled || !res.ok || !data.ok || !Array.isArray(data.candles)) return;
        const settled = settleOutcome(
          activeSignal.direction,
          Number(activeSignal.strikePrice),
          new Date(activeSignal.expiry).getTime(),
          data.candles,
        );
        if (!settled || cancelled) return;
        const decimals = cleanPair.includes('JPY') ? 3 : 5;
        const patch = { outcome: settled.outcome, exitPrice: settled.exitPrice.toFixed(decimals) };
        setActiveSignal((prev) => (prev && prev.id === activeSignal.id ? { ...prev, ...patch } : prev));
        updateSignal(activeSignal.id, patch);
        if (settled.outcome === 'WIN') handleRecordOutcome('win');
        else if (settled.outcome === 'LOSS') handleRecordOutcome('loss');
      } catch { /* stays PENDING; retry interval below */ }
    };
    settle();
    const retry = window.setInterval(settle, 30000);
    return () => { cancelled = true; window.clearInterval(retry); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, activeSignal?.id, activeSignal?.outcome, isTradeExpired]);

  const handleStartGenerate = () => {
    if (Date.now() < cooldownUntil) {
      setShowPauseDialog(true);
      return;
    }
    if (mode === 'future') {
      if (!futureEntryTime || new Date(futureEntryTime).getTime() <= Date.now()) {
        setErrorMsg('Select a valid future entry time.');
        return;
      }
    }
    const overrideStreak = Number(localStorage.getItem('frk_risk_override_streak'));
    const verdict = checkRisk(loadRiskSettings(), loadRiskDay(),
      overrideStreak === consecutiveLosses ? 0 : consecutiveLosses, Date.now() < cooldownUntil);
    if (!verdict.pass) {
      setErrorMsg(`RISK BLOCK: ${verdict.reasons.join(' · ')}`);
      return;
    }
    setErrorMsg('');
    setIsCopied(false);
    setIsPriceCopied(false);
    setScanStepIndex(0);
    setStepStates({});
    setStepDetails({});
    setStage('loading');
  };

  const handleRecordOutcome = (outcome: 'win' | 'loss') => {
    if (!activeSignal || !isTradeExpired || localStorage.getItem(RECORDED_SIGNAL_KEY) === activeSignal.id) return;

    localStorage.setItem(RECORDED_SIGNAL_KEY, activeSignal.id);
    setRecordedSignalId(activeSignal.id);
    setRecordedOutcome(outcome);

    const day = loadRiskDay();
    if (outcome === 'win') day.winsToday += 1; else day.lossesToday += 1;
    saveRiskDay(day);
    notifyAlert('FR-KING result recorded', `${activeSignal.pair} ${outcome.toUpperCase()}`);
    if (outcome === 'win') {
      localStorage.removeItem(LOSS_STREAK_KEY);
      setConsecutiveLosses(0);
      return;
    }

    const nextLossCount = consecutiveLosses + 1;
    localStorage.setItem(LOSS_STREAK_KEY, String(nextLossCount));
    setConsecutiveLosses(nextLossCount);

    if (nextLossCount >= LOSS_STREAK_LIMIT) {
      const resumeAt = Date.now() + COOLDOWN_DURATION_MS;
      localStorage.setItem(COOLDOWN_UNTIL_KEY, String(resumeAt));
      setCooldownUntil(resumeAt);
      setCooldownSecondsLeft(COOLDOWN_DURATION_MS / 1000);
      setShowPauseDialog(true);
    }
  };

  const handleContinueAfterLossWarning = () => {
    // User explicitly chose to continue: risk manager must not re-block
    // this same streak. A further loss raises the streak and re-triggers.
    localStorage.setItem('frk_risk_override_streak', String(consecutiveLosses));
    localStorage.removeItem(COOLDOWN_UNTIL_KEY);
    setCooldownUntil(0);
    setCooldownSecondsLeft(0);
    setShowPauseDialog(false);
  };

  const handleCopySignal = async () => {
    if (!activeSignal) return;
    const isUp = activeSignal.direction === 'BUY';
    const text = [
      `👑 FR JENU BOT VIP SIGNAL 👑`,
      `━━━━━━━━━━━━━━━━━━`,
      `📊 Pair: ${activeSignal.pair}`,
      `⚡ Direction: ${isUp ? 'CALL / UP 🔼' : 'PUT / DOWN 🔽'}`,
      `🎯 Strike: ${activeSignal.strikePrice || 'Market Order'}`,
      `⏱ Duration: ${activeSignal.timer}`,
      `⏰ Entry: ${formatTime(activeSignal.entry)}`,
      `⌛ Expiry: ${formatTime(activeSignal.expiry)}`,
      `🎯 Confidence (indicator agreement): ${activeSignal.accuracy || '—'}`,
      `💰 Payout: ${activeSignal.payout || 'Check Quotex'}`,
      `🏛 Broker: Quotex`,
      `━━━━━━━━━━━━━━━━━━`,
      `⚡ FR JENU BOT AI BOT PRO`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    } catch {
      setErrorMsg('Could not copy signal to clipboard.');
    }
  };

  const handleCopyStrikePrice = async (price: string) => {
    try {
      await navigator.clipboard.writeText(price);
      setIsPriceCopied(true);
      setTimeout(() => setIsPriceCopied(false), 1500);
    } catch {}
  };

  const todayCount = signals.filter((s) => {
    const d = new Date(s.entry);
    const today = new Date();
    return d.toDateString() === today.toDateString();
  }).length;

  return (
    <Shell showDashboardHeader={true}>
      {showPauseDialog && isCooldownActive && (
        <div className="loss-pause-overlay">
          <section className="loss-pause-dialog" role="dialog" aria-modal="true" aria-labelledby="loss-pause-title">
            <ShieldCheck size={30} className="loss-pause-icon" aria-hidden="true" />
            <p className="loss-pause-eyebrow">LOSS STREAK PROTECTION</p>
            <h2 id="loss-pause-title">Take a 15-minute break</h2>
            <p className="loss-pause-copy">
              You marked {LOSS_STREAK_LIMIT} trades as losses in a row. Signal generation is paused. Review the market and your strategy before trading again.
            </p>
            <div className="loss-pause-timer" aria-live="polite">
              <Clock size={16} />
              <span>{formatCooldown(cooldownSecondsLeft)} remaining</span>
            </div>
            <p className="loss-pause-note">
              This is a risk warning. Continue only if you choose to accept the risk.
            </p>
            <div className="loss-pause-actions">
              <button
                type="button"
                className="loss-pause-continue"
                onClick={handleContinueAfterLossWarning}
              >
                CONTINUE ANYWAY
              </button>
              <button
                type="button"
                className="loss-pause-dismiss"
                onClick={() => setShowPauseDialog(false)}
              >
                KEEP 15-MINUTE PAUSE
              </button>
            </div>
          </section>
        </div>
      )}
      {noTradeReason && (
        <div className="no-trade-overlay" onClick={() => setNoTradeReason(null)}>
          <section
            className="no-trade-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="no-trade-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="no-trade-title">⏸ WAIT — NO TRADE</h2>
            <p>{noTradeReason}</p>
            <button type="button" className="no-trade-ok" onClick={() => setNoTradeReason(null)} autoFocus>
              OK
            </button>
          </section>
        </div>
      )}
      <section className='genrate_signal_section'>
        <Suspense fallback={<div className="pair-chart" style={{ minHeight: 540 }} aria-hidden="true" />}>
          <PairChart pair={selectedPair} market={marketType} isScanning={stage === 'loading'} />
        </Suspense>
      <section className="terminal" id="signal-generator">
        {/* IDLE VIEW */}
        {stage === 'idle' && (
          <>
            <h2 className="terminal-heading">
              GENERATE <span>SIGNALS</span>
            </h2>
            <p className="terminal-subtitle">
              Real-Time Signals · Honest Backtest Odds
            </p>

            {/* Signal Modes: Live vs Future */}
            <div className="signal-modes">
              <button
                className="bot-button bot-button-outline cursor-pointer"
                data-active={mode === 'live'}
                onClick={() => handleModeChange('live')}
              >
                <Zap size={14} />
                <span>LIVE SIGNAL</span>
              </button>

              <button
                className="bot-button bot-button-outline cursor-pointer"
                data-active={mode === 'future'}
                onClick={() => handleModeChange('future')}
              >
                <Clock size={14} />
                <span>FUTURE SIGNAL</span>
              </button>
            </div>

            {/* Broker Selector */}
            <div className="selector-row">
              <span className="selector-icon">
                <img
                  src="/quotex-logo.png"
                  alt="Quotex"
                  className="w-5 h-5 object-contain"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </span>
              <div className="selector-main">
                <label>BROKER</label>
                <select value="Quotex" disabled className="cursor-default">
                  <option value="Quotex">Quotex</option>
                </select>
              </div>
              <ChevronDown size={16} className="selector-chevron" />
            </div>

            {/* Market Selector */}
            <div className="selector-row">
              <span className="selector-icon">
                <Globe size={22} />
              </span>
              <div className="selector-main">
                <label>MARKET</label>
                <select
                  value={marketType}
                  onChange={(e) => {
                    const newType = e.target.value as 'OTC Markets' | 'Live Markets';
                    setMarketType(newType);
                    setSelectedPair(newType === 'Live Markets' ? CURRENCY_PAIRS[0] : OTC_PAIRS[0]);
                  }}
                >
                  <option value="OTC Markets">OTC Markets</option>
                  <option value="Live Markets">Live Markets</option>
                </select>
              </div>
              <ChevronDown size={16} className="selector-chevron" />
            </div>

            {/* Pair Selector */}
            <div className="selector-row">
              <span className="selector-icon text-lg">💱</span>
              <div className="selector-main">
                <label>PAIR</label>
                <select
                  value={selectedPair}
                  aria-label="Currency pair"
                  onChange={(e) => setSelectedPair(e.target.value)}
                >
                  {availablePairs.map((pair) => (
                    <option key={pair} value={pair}>
                      {pair}
                    </option>
                  ))}
                </select>
              </div>
              <ChevronDown size={16} className="selector-chevron" />
            </div>

           

            {/* Timer Selector */}
            <div className="selector-row">
              <span className="selector-icon">
                <Clock size={20} />
              </span>
              <div className="selector-main">
                <label>TIMER</label>
                <select
                  value={timer}
                  onChange={(e) => setTimer(e.target.value)}
                >
                  {availableTimers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <ChevronDown size={16} className="selector-chevron" />
            </div>

            {/* Future Entry Time Picker if in future mode */}
            {mode === 'future' && (
              <div className="selector-row">
                <span className="selector-icon">
                  <Clock size={20} />
                </span>
                <div className="selector-main">
                  <label htmlFor="future-entry">ENTRY TIME</label>
                  <input
                    id="future-entry"
                    type="datetime-local"
                    value={futureEntryTime}
                    onChange={(e) => setFutureEntryTime(e.target.value)}
                    className="text-sm font-mono text-[var(--primary-hover)]"
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <p role="alert" className="text-[var(--sell)] text-xs font-bold my-2 text-center">
                {errorMsg}
              </p>
            )}

            {/* Generate Action Button */}
            <button
              className={`bot-button bot-button-neon generate-button flex items-center justify-center gap-2 cursor-pointer${isCooldownActive ? ' is-paused' : ''}`}
              onClick={handleStartGenerate}
            >
              {isCooldownActive ? <Clock size={17} /> : <Zap size={17} />}
              <span>{isCooldownActive ? `PAUSED · ${formatCooldown(cooldownSecondsLeft)}` : `GENERATE ${mode === 'future' ? 'FUTURE ' : ''}SIGNAL`}</span>
            </button>
            {consecutiveLosses > 0 && !isCooldownActive && (
              <p className="loss-streak-status" role="status">
                LOSS STREAK: {consecutiveLosses}/{LOSS_STREAK_LIMIT} · A win resets the count
              </p>
            )}

            {/* Metrics */}
            <div className="metrics">
              <div className="metric">
                <Brain />
                <small>CONFIDENCE</small>
                <strong>50–78%</strong>
              </div>
              <div className="metric">
                <TrendingUp />
                <small>BACKTEST</small>
                <strong>Honest</strong>
              </div>
              <div className="metric">
                <Clock />
                <small>AVG TIME</small>
                <strong>~00:02</strong>
              </div>
              <div className="metric">
                <Activity />
                <small>TODAY</small>
                <strong>{todayCount}</strong>
              </div>

            </div>
          </>
        )}

        {/* LOADING STAGE */}
        {stage === 'loading' && (
          <div className="loading-stage" role="status">
            <h2 className="terminal-heading">
              GENERATING <span>SIGNALS</span>
            </h2>
            <p className="terminal-subtitle">
              Analyzing all 6 points first — market data, price action, trend, patterns, backtest — then the signal is generated.
            </p>

            {/* Authentic Radar Scanner SVG */}
<div className="aura-wrapper">

  <div class="aura-heading">FR Jenu Bot</div>
  <div class="aura-subheading">ADVANCED NEURAL TRADING SYSTEM</div>

  <div className="fr-aura scanning">

    <svg viewBox="0 0 600 600"
         xmlns="http://www.w3.org/2000/svg">

      <defs>

        <radialGradient id="coreGradient">
          <stop offset="0%" stop-color="#6EF7F7" stop-opacity=".4"/>
          <stop offset="55%" stop-color="#00666B" stop-opacity=".2"/>
          <stop offset="100%" stop-color="#030B0D" stop-opacity="0"/>
        </radialGradient>

        <linearGradient id="ringGradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#6EF7F7"/>
          <stop offset="50%" stop-color="#00666B"/>
          <stop offset="100%" stop-color="#154245"/>
        </linearGradient>

        <linearGradient id="laserGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#6EF7F7" stop-opacity="0"/>
          <stop offset="50%" stop-color="#6EF7F7" stop-opacity=".7"/>
          <stop offset="100%" stop-color="#6EF7F7" stop-opacity="0"/>
        </linearGradient>

        <filter id="auraGlow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="4" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>

        <filter id="auraStrongGlow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="9" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>

        <clipPath id="scannerClip">
          <circle cx="300" cy="300" r="180"/>
        </clipPath>

      </defs>

      {/* <!-- CORE BACKGROUND --> */}

      <circle cx="300" cy="300" r="250"
              fill="url(#coreGradient)"/>

      {/* <!-- ENERGY WAVES --> */}

      <g fill="none" stroke="#6EF7F7" stroke-width="1.5">
        <circle class="energy-wave" cx="300" cy="300" r="180" opacity=".5"/>
        <circle class="energy-wave" cx="300" cy="300" r="180" opacity=".4"/>
        <circle class="energy-wave" cx="300" cy="300" r="180" opacity=".3"/>
      </g>

      {/* <!-- OUTER MECHANICAL RING --> */}

      <g class="orbit">
        <circle cx="300" cy="300" r="270"
                fill="none" stroke="#154245"
                stroke-width="2" stroke-dasharray="2 8"/>

        <circle cx="300" cy="30" r="5"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="300" cy="570" r="5"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="30" cy="300" r="5"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="570" cy="300" r="5"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <path d="M300 22 L320 22 L330 30 L320 38 L300 38"
              fill="none" stroke="#6EF7F7" stroke-width="2"/>

        <path d="M300 562 L320 562 L330 570 L320 578 L300 578"
              fill="none" stroke="#6EF7F7" stroke-width="2"/>
      </g>

      {/* <!-- SECOND RING --> */}

      <g class="orbit reverse">
        <circle cx="300" cy="300" r="245"
                fill="none" stroke="url(#ringGradient)"
                stroke-width="3" stroke-dasharray="60 12 5 12"/>

        <path d="M300 55 L310 70 L290 70 Z"
              fill="#6EF7F7" filter="url(#auraGlow)"/>

        <path d="M300 545 L310 530 L290 530 Z"
              fill="#6EF7F7" filter="url(#auraGlow)"/>

        <path d="M55 300 L70 290 L70 310 Z"
              fill="#6EF7F7" filter="url(#auraGlow)"/>

        <path d="M545 300 L530 290 L530 310 Z"
              fill="#6EF7F7" filter="url(#auraGlow)"/>
      </g>

      {/* <!-- TICK MARKS --> */}

      <g class="orbit slow"
         stroke="#6EF7F7" stroke-width="2" opacity=".65">

        <line x1="300" y1="43" x2="300" y2="60"/>
        <line x1="300" y1="540" x2="300" y2="557"/>
        <line x1="43" y1="300" x2="60" y2="300"/>
        <line x1="540" y1="300" x2="557" y2="300"/>

        <line x1="118" y1="118" x2="130" y2="130"/>
        <line x1="470" y1="470" x2="482" y2="482"/>
        <line x1="470" y1="130" x2="482" y2="118"/>
        <line x1="118" y1="482" x2="130" y2="470"/>

      </g>

      {/* <!-- MAIN REACTOR --> */}

      <g class="reactor">

        <circle cx="300" cy="300" r="215"
                fill="#061719" fill-opacity=".65"
                stroke="#154245" stroke-width="8"/>

        <circle cx="300" cy="300" r="207"
                fill="none" stroke="#6EF7F7"
                stroke-width="1" stroke-opacity=".5"/>

        <circle cx="300" cy="300" r="198"
                fill="none" stroke="#00666B"
                stroke-width="3" stroke-dasharray="4 7"/>

      </g>

      {/* <!-- INNER ROTATING RING --> */}

      <g class="orbit reverse">
        <circle cx="300" cy="300" r="190"
                fill="none" stroke="#6EF7F7"
                stroke-width="2" stroke-dasharray="35 8 4 8"
                opacity=".8"/>

        <circle cx="300" cy="110" r="6"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="490" cy="300" r="6"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="300" cy="490" r="6"
                fill="#6EF7F7" filter="url(#auraGlow)"/>

        <circle cx="110" cy="300" r="6"
                fill="#6EF7F7" filter="url(#auraGlow)"/>
      </g>

      {/* <!-- CANDLESTICKS --> */}

      <g class="candles" clip-path="url(#scannerClip)"
         stroke-linecap="round">

        <g stroke="#00E676" fill="#00E676">
          <line x1="170" y1="280" x2="170" y2="225" stroke-width="3"/>
          <rect x="164" y="240" width="12" height="27" rx="2"/>

          <line x1="205" y1="340" x2="205" y2="260" stroke-width="3"/>
          <rect x="199" y="280" width="12" height="45" rx="2"/>

          <line x1="240" y1="310" x2="240" y2="230" stroke-width="3"/>
          <rect x="234" y="245" width="12" height="48" rx="2"/>
        </g>

        <g stroke="#FF3B5C" fill="#FF3B5C">
          <line x1="360" y1="350" x2="360" y2="270" stroke-width="3"/>
          <rect x="354" y="290" width="12" height="43" rx="2"/>

          <line x1="395" y1="370" x2="395" y2="290" stroke-width="3"/>
          <rect x="389" y="310" width="12" height="42" rx="2"/>
        </g>

        <g stroke="#00E676" fill="#00E676">
          <line x1="430" y1="340" x2="430" y2="270" stroke-width="3"/>
          <rect x="424" y="285" width="12" height="38" rx="2"/>
        </g>

      </g>

      {/* <!-- ROBOTIC EYE ASSEMBLY --> */}

      <g class="eye-assembly">

        <path d="M145 300
                 Q210 180 300 180
                 Q390 180 455 300
                 Q390 420 300 420
                 Q210 420 145 300Z"
              fill="#061719" fill-opacity=".9"
              stroke="#00666B" stroke-width="5"/>

        <path d="M160 300
                 Q220 200 300 200
                 Q380 200 440 300
                 Q380 400 300 400
                 Q220 400 160 300Z"
              fill="#0A2527" stroke="#6EF7F7"
              stroke-width="2" stroke-opacity=".65"/>

        {/* <!-- INNER IRIS --> */}

        <g class="iris">

          <circle cx="300" cy="300" r="85"
                  fill="#061719" stroke="#154245"
                  stroke-width="12"/>

          <circle cx="300" cy="300" r="73"
                  fill="none" stroke="#6EF7F7"
                  stroke-width="2" stroke-dasharray="4 7"/>

          <circle cx="300" cy="300" r="60"
                  fill="#00666B" fill-opacity=".25"
                  stroke="#6EF7F7" stroke-width="2"/>

          <path d="M300 230 L310 250 L290 250Z"
                fill="#6EF7F7"/>

          <path d="M300 370 L310 350 L290 350Z"
                fill="#6EF7F7"/>

          <path d="M230 300 L250 290 L250 310Z"
                fill="#6EF7F7"/>

          <path d="M370 300 L350 290 L350 310Z"
                fill="#6EF7F7"/>

        </g>

        {/* <!-- LASER BEAM --> */}

        <g class="eye-laser">
          <path d="M300 120 L420 300 L300 480 L180 300Z"
                fill="url(#laserGradient)"/>
          <line x1="120" y1="300" x2="480" y2="300"
                stroke="#6EF7F7" stroke-width="2"
                filter="url(#auraGlow)"/>
        </g>

        {/* <!-- CENTRAL AI CORE --> */}

        <g class="floating-orb">

          <circle cx="300" cy="300" r="49"
                  fill="#154245" fill-opacity=".85"
                  stroke="#6EF7F7" stroke-width="2"
                  filter="url(#auraGlow)"/>

          <circle cx="300" cy="300" r="42"
                  fill="none" stroke="#6EF7F7"
                  stroke-opacity=".5" stroke-dasharray="3 5"/>

          <circle cx="300" cy="300" r="35"
                  fill="#030B0D" fill-opacity=".65"
                  stroke="#00666B" stroke-width="1"/>

          <text x="300" y="295"
                text-anchor="middle"
                fill="#6EF7F7"
                font-size="18"
                font-weight="900"
                letter-spacing="2"
                filter="url(#auraGlow)">
            FR JENU BOT
          </text>

          <text x="300" y="312"
                text-anchor="middle"
                fill="#FFFFFF"
                font-size="7"
                font-weight="bold"
                letter-spacing="1.5">
            NEURAL SCANNER
          </text>

        </g>

      </g>

      {/* <!-- FLOATING PARTICLES --> */}

      <g fill="#6EF7F7">

        <circle class="particle" cx="120" cy="220" r="3"/>
        <circle class="particle" cx="480" cy="210" r="3"/>
        <circle class="particle" cx="450" cy="420" r="2"/>
        <circle class="particle" cx="150" cy="430" r="3"/>
        <circle class="particle" cx="300" cy="90" r="2"/>
        <circle class="particle" cx="300" cy="510" r="2"/>
        <circle class="particle" cx="90" cy="300" r="2"/>
        <circle class="particle" cx="510" cy="300" r="2"/>

      </g>

      {/* <!-- CORNER ENERGY CONNECTORS --> */}

      <g fill="none" stroke="#6EF7F7"
         stroke-width="1.5" opacity=".6">

        <path d="M95 170 L110 170 L120 180"/>
        <path d="M505 170 L490 170 L480 180"/>
        <path d="M95 430 L110 430 L120 420"/>
        <path d="M505 430 L490 430 L480 420"/>

      </g>

      {/* <!-- SCANNER TARGET --> */}

      <g fill="none" stroke="#6EF7F7"
         stroke-width="1" opacity=".5">

        <path d="M270 105 L270 120 L285 120"/>
        <path d="M330 105 L330 120 L315 120"/>
        <path d="M270 495 L270 480 L285 480"/>
        <path d="M330 495 L330 480 L315 480"/>

      </g>

    </svg>

  </div>

</div>

            {/* Header: ANALYZING MARKET, Please wait, Countdown Timer */}
            <div className="text-center my-3 w-full">
              <div className="font-['Oxanium'] font-extrabold text-sm md:text-base tracking-[0.22em] text-[var(--primary)] uppercase drop-shadow-[0_0_12px_rgba(45,212,191,0.5)]">
                ANALYZING MARKET
              </div>
              <p className="text-[var(--text-muted)] text-xs font-mono mt-0.5">
                Please wait...
              </p>
              <div className="text-4xl md:text-5xl font-black font-['Oxanium'] tracking-wider text-white drop-shadow-[0_0_20px_rgba(45,212,191,0.45)] my-2 font-mono select-none">
                {Math.min(scanStepIndex + 1, SCAN_STEPS.length)}/{SCAN_STEPS.length}
              </div>
            </div>

            {/* Checklist Container Card matching blue section layout with brand colors */}
            <div className="w-full bg-[var(--bg)]/90 border border-[var(--primary)]/25 rounded-2xl p-3.5 shadow-[0_0_25px_rgba(0,0,0,0.8),inset_0_0_15px_rgba(45,212,191,0.04)] mt-1 mb-2">
              <div className="flex flex-col gap-2">
                {SCAN_STEPS.map((step, idx) => {
                  const stepId = SIGNAL_STEPS[idx]?.id;
                  const state = stepId ? stepStates[stepId] : undefined;
                  const isCompleted = state === 'done';
                  const isCurrent = state === 'active';
                  const isError = state === 'error';
                  const isPending = !state;
                  const detail = stepId ? stepDetails[stepId] : undefined;
                  const StepIcon = step.icon;

                  return (
                    <div
                      key={step.title}
                      className={`scan-step flex items-center justify-between py-2 px-3 rounded-xl transition-all duration-300 ${
                        isError
                          ? 'bg-[var(--sell)]/10 border border-[var(--sell)]/40'
                          : isCurrent
                          ? 'bg-[var(--primary)]/10 border border-[var(--primary)]/30 shadow-[0_0_15px_rgba(45,212,191,0.15)]'
                          : isCompleted
                          ? 'bg-transparent text-white'
                          : 'bg-transparent text-[var(--text-faint)] opacity-45'
                      }`}
                    >
                      {/* Left icon and label */}
                      <div className="flex items-center gap-3 min-w-0">
                        <StepIcon
                          size={18}
                          className={`shrink-0 transition-colors ${
                            isCompleted
                              ? 'text-[var(--primary)]'
                              : isCurrent
                              ? 'text-[var(--primary)] animate-pulse drop-shadow-[0_0_8px_rgba(45,212,191,0.6)]'
                              : 'text-[var(--text-faint)]'
                          }`}
                        />
                        <span className="min-w-0">
                          <span
                            className={`block text-xs md:text-sm tracking-wide truncate ${
                              isCompleted
                                ? 'font-medium text-white'
                                : isCurrent
                                ? 'font-bold text-[var(--primary)]'
                                : isError
                                ? 'font-bold text-[var(--sell)]'
                                : 'font-normal text-[var(--text-faint)]'
                            }`}
                          >
                            {step.title}
                          </span>
                          {(isCompleted || isError) && detail && (
                            <span className={`block text-[10px] leading-tight truncate ${isError ? 'text-[var(--sell)]' : 'text-[var(--text-muted)]'}`}>
                              {detail}
                            </span>
                          )}
                        </span>
                      </div>

                      {/* Right status icon */}
                      <div className="shrink-0 ml-3">
                        {isCompleted && (
                          <div className="scan-check w-5 h-5 rounded-full bg-[var(--primary)] text-black flex items-center justify-center shadow-[0_0_10px_rgba(45,212,191,0.6)]">
                            <Check size={12} strokeWidth={3.5} />
                          </div>
                        )}
                        {isError && (
                          <div className="w-5 h-5 rounded-full bg-[var(--sell)] text-white flex items-center justify-center text-[11px] font-black">
                            !
                          </div>
                        )}
                        {isCurrent && (
                          <div className="w-5 h-5 rounded-full border-2 border-[var(--primary)]/30 border-t-[var(--primary)] animate-spin shadow-[0_0_10px_rgba(45,212,191,0.4)]" />
                        )}
                        {isPending && (
                          <div className="w-5 h-5 rounded-full border-2 border-[var(--border)]" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* RESULT STAGE */}
        {stage === 'result' && activeSignal && activeSignal.direction !== 'NO_TRADE' && (
          <div className="flex flex-col gap-3 animate-in fade-in zoom-in-95 duration-300">
            {/* Top Bar: Verification, Signal ID & Broker */}
            <div className="flex items-center justify-between bg-[var(--bg)]/90 border border-[var(--border)] rounded-xl px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--buy)] opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--buy)]"></span>
                </span>
                <span className="font-['Oxanium'] font-bold text-white tracking-wider text-[11px] uppercase">
                  {activeSignal.mode === 'future' ? 'FUTURE ORDER LOCKED' : 'LIVE SIGNAL CAUGHT'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                {activeSignal.market === 'OTC Markets' ? (
                  <span className="bg-[var(--surface-1)] px-1.5 py-0.5 rounded border border-[var(--border)]">OTC · underlying data</span>
                ) : (
                  <span className="bg-[var(--surface-1)] px-1.5 py-0.5 rounded border border-[var(--border)]">Live Market</span>
                )}
                <span className="text-[var(--primary)] font-bold">{activeSignal.id}</span>
              </div>
            </div>

            {/* Main Hero Direction Card */}
            <div
              className={`relative overflow-hidden rounded-2xl border p-4 transition-all ${
                activeSignal.direction === 'BUY'
                  ? 'bg-gradient-to-b from-[var(--buy)]/15 via-[var(--surface-2)]/90 to-[var(--surface-2)] border-[var(--buy)]/40 shadow-[0_0_30px_rgba(34,197,94,0.18)]'
                  : 'bg-gradient-to-b from-[var(--sell)]/15 via-[var(--surface-2)]/90 to-[var(--surface-2)] border-[var(--sell)]/40 shadow-[0_0_30px_rgba(244,63,94,0.18)]'
              }`}
            >
              {/* Subtle background glow circle */}
              <div
                className={`absolute -top-12 -right-12 w-40 h-40 rounded-full blur-3xl opacity-20 pointer-events-none ${
                  activeSignal.direction === 'BUY' ? 'bg-[var(--buy)]' : 'bg-[var(--sell)]'
                }`}
              />

              <div className="flex items-center justify-between gap-3 relative z-10">
                {/* Left Side: Pair & Action Command */}
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    {activeSignal.market}
                  </div>
                  <h3 className="text-xl md:text-2xl font-black font-['Oxanium'] text-white truncate drop-shadow-sm tracking-wide">
                    {activeSignal.pair}
                  </h3>
                  <div className="mt-1 flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        activeSignal.direction === 'BUY'
                          ? 'bg-[var(--buy)]/20 text-[var(--buy)] border border-[var(--buy)]/40'
                          : 'bg-[var(--sell)]/20 text-[var(--sell)] border border-[var(--sell)]/40'
                      }`}
                    >
                      {activeSignal.direction === 'BUY' ? '▲ CALL / HIGHER' : activeSignal.direction === 'SELL' ? '▼ PUT / LOWER' : '⏸ NO TRADE — WAIT'}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">
                      {activeSignal.timer}
                    </span>
                  </div>
                </div>

                {/* Right Side: Direction Icon Ring */}
                <div
                  className={`w-20 h-20 md:w-24 md:h-24 rounded-full flex flex-col items-center justify-center shrink-0 border-2 transition-transform duration-300 relative ${
                    activeSignal.direction === 'BUY'
                      ? 'border-[var(--buy)] bg-[var(--buy)]/10 text-[var(--buy)] shadow-[0_0_20px_rgba(34,197,94,0.35)]'
                      : 'border-[var(--sell)] bg-[var(--sell)]/10 text-[var(--sell)] shadow-[0_0_20px_rgba(244,63,94,0.35)]'
                  }`}
                >
                  {activeSignal.direction === 'BUY' ? (
                    <ArrowUp strokeWidth={3.5} size={32} className="animate-bounce" />
                  ) : (
                    <ArrowDown strokeWidth={3.5} size={32} className="animate-bounce" />
                  )}
                  <span className="font-['Oxanium'] font-black text-sm md:text-base leading-none">
                    {activeSignal.direction === 'BUY' ? 'UP' : activeSignal.direction === 'SELL' ? 'DOWN' : 'WAIT'}
                  </span>
                  <span className="text-[8px] font-bold tracking-widest uppercase opacity-85 mt-0.5">
                    {activeSignal.direction}
                  </span>
                </div>
              </div>

              {/* Price Entry & Payout Banner */}
              <div className="mt-3.5 pt-3 border-t border-white/10 grid grid-cols-2 gap-2 relative z-10">
                <button
                  type="button"
                  onClick={() => activeSignal.strikePrice && handleCopyStrikePrice(activeSignal.strikePrice)}
                  className="bg-black/40 hover:bg-black/60 border border-white/10 rounded-xl p-2.5 text-left transition-colors cursor-pointer group"
                  title="Click to copy strike price"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-mono text-[var(--text-muted)] uppercase tracking-wider">
                      Strike / Entry Price
                    </span>
                    {isPriceCopied ? (
                      <Check size={11} className="text-[var(--buy)]" />
                    ) : (
                      <Copy size={11} className="text-[var(--text-muted)] group-hover:text-white transition-colors" />
                    )}
                  </div>
                  <div className="text-base font-black font-mono text-white tracking-wide mt-0.5 group-hover:text-[var(--primary)] transition-colors">
                    {activeSignal.strikePrice || 'Market Rate'}
                  </div>
                </button>

                <div className="bg-black/40 border border-white/10 rounded-xl p-2.5 text-left">
                  <div className="text-[9px] font-mono text-[var(--text-muted)] uppercase tracking-wider">
                    Payout
                  </div>
                  <div className="text-base font-black font-mono text-[var(--primary)] tracking-wide mt-0.5 flex items-center gap-1">
                    <span>{activeSignal.payout || 'Check Quotex'}</span>
                    
                  </div>
                </div>
              </div>

              {/* Live Trade Expiry Countdown Bar */}
              <div className="mt-3 bg-black/50 border border-white/10 rounded-xl p-2.5 relative z-10">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-muted)] text-[10px] font-mono flex items-center gap-1.5">
                    <Clock size={12} className={isTradeExpired ? 'text-[var(--warning)]' : 'text-[var(--primary)] animate-spin'} />
                    {isTradeExpired ? (
                      <span className="text-[var(--buy)] font-bold">SIGNAL TIME COMPLETED</span>
                    ) : (
                      <span>{Date.now() < new Date(activeSignal.entry).getTime() ? 'ENTRY IN / EXPIRY COUNTDOWN' : 'EXPIRY COUNTDOWN'}</span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-white text-xs">
                    {isTradeExpired ? (
                      <span className={recordedOutcome === 'win' ? 'text-[var(--buy)]' : recordedOutcome === 'loss' ? 'text-[var(--sell)]' : 'text-[var(--warning)]'}>
                        {recordedOutcome === 'win' ? 'WIN RECORDED ✓' : recordedOutcome === 'loss' ? 'LOSS RECORDED' : 'SIGNAL EXPIRED'}
                      </span>
                    ) : (
                      `${Math.floor(tradeSecondsLeft / 60)
                        .toString()
                        .padStart(2, '0')}:${(tradeSecondsLeft % 60).toString().padStart(2, '0')} LEFT`
                    )}
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-[var(--surface-1)] h-1.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-1000 ${
                      isTradeExpired
                        ? recordedOutcome === 'win'
                          ? 'bg-[var(--buy)] w-full'
                          : recordedOutcome === 'loss'
                            ? 'bg-[var(--sell)] w-full'
                            : 'bg-[var(--warning)] w-full'
                        : 'bg-gradient-to-r from-[var(--primary)] to-[var(--buy)]'
                    }`}
                    style={{
                      width: isTradeExpired
                        ? '100%'
                        : `${Math.max(0, Math.min(100, ((tradeTotalSeconds - tradeSecondsLeft) / tradeTotalSeconds) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {hasRecordedOutcome && (
              <p className="trade-outcome-recorded" role="status">
                RESULT RECORDED: {recordedOutcome?.toUpperCase() ?? 'SAVED'}
                {recordedOutcome === 'loss' ? ` · LOSS STREAK ${consecutiveLosses}/${LOSS_STREAK_LIMIT}` : ''}
              </p>
            )}

            {/* Timing & Accuracy Parameters Grid */}
            <div className="grid grid-cols-4 gap-2 bg-[var(--bg)]/90 border border-[var(--border)] rounded-2xl p-2.5 text-center">
              <div className="p-1">
                <span className="text-[8px] font-mono text-[var(--text-muted)] uppercase block">ENTRY</span>
                <strong className="text-xs font-mono font-bold text-white block mt-0.5">
                  {formatTime(activeSignal.entry)}
                </strong>
              </div>
              <div className="p-1 border-l border-[var(--surface-2)]">
                <span className="text-[8px] font-mono text-[var(--text-muted)] uppercase block">EXPIRY</span>
                <strong className="text-xs font-mono font-bold text-[var(--primary)] block mt-0.5">
                  {formatTime(activeSignal.expiry)}
                </strong>
              </div>
              <div className="p-1 border-l border-[var(--surface-2)]">
                <span className="text-[8px] font-mono text-[var(--text-muted)] uppercase block">CONFIDENCE</span>
                <strong className="text-xs font-mono font-bold text-[var(--buy)] block mt-0.5">
                  {activeSignal.accuracy || '—'}
                </strong>
              </div>
              <div className="p-1 border-l border-[var(--surface-2)]">
                <span className="text-[8px] font-mono text-[var(--text-muted)] uppercase block">SETUP</span>
                <strong className="text-xs font-mono font-bold text-[var(--warning)] block mt-0.5">
                  {activeSignal.strength || '—'}
                </strong>
              </div>
            </div>

            {(activeSignal.backtest || activeSignal.reasons) && (
              <div className="bg-[var(--bg)] border border-[var(--warning)]/30 rounded-2xl p-3 text-[11px] leading-relaxed">
                <strong className="text-[var(--warning)] uppercase tracking-wide">Backtest — honest odds</strong>
                <p className="text-white mt-1">{activeSignal.backtest}</p>
                {activeSignal.reasons && (
                  <ul className="text-[var(--text-muted)] mt-1 list-disc pl-4">
                    {activeSignal.reasons.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
                {activeSignal.marketContext && (
                  <p className="text-white mt-1">Market: {activeSignal.marketContext}</p>
                )}
                <p className="text-[var(--text-muted)] mt-1">Source: {activeSignal.source} · Strike = latest closed candle{activeSignal.candleTime ? ` (${activeSignal.candleTime} UTC` : ''}{activeSignal.dataAgeSeconds !== undefined ? `, data ${activeSignal.dataAgeSeconds}s old)` : activeSignal.candleTime ? ')' : ''} · Entry on next candle boundary</p>
                {activeSignal.outcome && activeSignal.outcome !== 'PENDING' && (
                  <p className="text-white mt-1">Result: {activeSignal.outcome}{activeSignal.exitPrice ? ` · exit ${activeSignal.exitPrice}` : ''}</p>
                )}
                {isTradeExpired && (!activeSignal.outcome || activeSignal.outcome === 'PENDING') && activeSignal.direction !== 'NO_TRADE' && (
                  <p className="text-[var(--warning)] mt-1">Result pending — settling against real candles…</p>
                )}
              </div>
            )}

            {/* Technical Confluences & Confirmation Indicators Card */}
            <div className="bg-[var(--bg)] border border-[var(--primary)]/20 rounded-2xl p-3 shadow-inner">
              <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-[var(--surface-2)]">
                <div className="flex items-center gap-1.5">
                  <Brain size={14} className="text-[var(--primary)]" />
                  <span className="font-['Oxanium'] font-bold text-[11px] text-white tracking-wide uppercase">
                    SETUP + INDICATORS (REAL CANDLES)
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[9px] font-mono text-[var(--buy)] bg-[var(--buy)]/10 px-2 py-0.5 rounded-full border border-[var(--buy)]/30">
                  <ShieldCheck size={10} /> {activeSignal.setup || '—'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div className="bg-[var(--surface-1)] border border-[var(--surface-2)] rounded-xl p-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[9px]">
                    <span>RSI (14)</span>
                    <span className="text-white font-bold">RSI 14</span>
                  </div>
                  <div className="font-bold text-white text-[11px] mt-0.5">
                    {activeSignal.rsi || '—'}
                  </div>
                </div>

                <div className="bg-[var(--surface-1)] border border-[var(--surface-2)] rounded-xl p-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[9px]">
                    <span>MACD HISTOGRAM</span>
                    <span className="text-[var(--buy)] font-bold">HISTOGRAM</span>
                  </div>
                  <div className="font-bold text-white text-[11px] mt-0.5">
                    {activeSignal.macd || '—'}
                  </div>
                </div>

                <div className="bg-[var(--surface-1)] border border-[var(--surface-2)] rounded-xl p-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[9px]">
                    <span>STOCHASTIC</span>
                    <span className="text-[var(--primary)] font-bold">MOMENTUM</span>
                  </div>
                  <div className="font-bold text-white text-[11px] mt-0.5">
                    {activeSignal.stoch || '—'}
                  </div>
                </div>

                <div className="bg-[var(--surface-1)] border border-[var(--surface-2)] rounded-xl p-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[9px]">
                    <span>MA CONSENSUS</span>
                    <span className="text-[var(--buy)] font-bold">VOTE</span>
                  </div>
                  <div className="font-bold text-white text-[11px] mt-0.5">
                    {activeSignal.maVote || '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons: New Signal & Copy */}
            <div className="flex items-center gap-2 mt-1">
              <button
                type="button"
                onClick={() => setStage('idle')}
                disabled={!isTradeExpired || isCooldownActive}
                className="flex-1 bg-gradient-to-r from-[var(--primary)] to-[var(--primary-pressed)] hover:brightness-110 text-black font-['Oxanium'] font-black text-xs md:text-sm py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(45,212,191,0.3)] transition-all cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw size={15} />
                <span>CATCH NEXT SIGNAL</span>
              </button>

              <button
                type="button"
                onClick={handleCopySignal}
                className="bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--primary)]/40 text-[var(--primary)] hover:text-white font-['Oxanium'] font-bold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0"
                title="Copy VIP Signal"
              >
                {isCopied ? (
                  <>
                    <Check size={15} className="text-[var(--buy)]" />
                    <span className="text-[var(--buy)]">COPIED</span>
                  </>
                ) : (
                  <>
                    <Copy size={15} />
                    <span>COPY</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Win Rate Panel (shown when idle) */}
        {stage === 'idle' && (
          <>
            <section className="win-panel">
              <h3>
                <Layers size={16} className="text-[var(--warning)]" />
                <span>Win Rate</span>
              </h3>
              <div className="win-grid">
                <div className="win-stat">
                  <small>TODAY</small>
                  <strong>{loadRiskDay().winsToday}W/{loadRiskDay().lossesToday}L</strong>
                </div>
                <div className="win-stat">
                  <small>STREAK</small>
                  <strong>{consecutiveLosses}/{LOSS_STREAK_LIMIT}</strong>
                </div>
                <div className="win-stat">
                  <small>WIN RATE</small>
                  <strong>Tracked</strong>
                </div>
              </div>
            </section>

            <button
              onClick={() => navigateTo('/future-signals')}
              className="link-row mt-3 w-full rounded-2xl bg-[var(--surface-1)]/60 border border-[var(--border)] p-3.5 flex items-center justify-between text-left cursor-pointer hover:border-[var(--primary)]/40 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <List size={18} className="text-[var(--primary)]" />
                <span className="font-bold text-xs uppercase tracking-wide">
                  FUTURE SIGNAL LIST
                </span>
              </div>
              <ChevronDown size={16} className="text-[var(--text-muted)] -rotate-90" />
            </button>
          </>
        )}

        <p className="signal-note">
          Real-candle analysis · confidence is indicator agreement, not a win rate · OTC uses underlying pair unless exact feed is configured
        </p>
      </section>
      </section>
    </Shell>
  );
};
