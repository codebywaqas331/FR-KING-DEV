// @ts-nocheck -- honest tracked stats only; no simulated rates
import React from 'react';
import { Shell } from './Shell';
import { useBot } from '../context/BotContext';
import { loadRiskDay } from '../utils/traderTools.ts';
import { Trophy, Award, TrendingUp, ChartColumn, Layers } from 'lucide-react';

export const PerformanceView: React.FC = () => {
  const { signals } = useBot();
  const wins = signals.filter((s) => s.outcome === 'WIN').length;
  const losses = signals.filter((s) => s.outcome === 'LOSS').length;
  const refunds = signals.filter((s) => s.outcome === 'REFUND').length;
  const pending = signals.filter((s) => !s.outcome || s.outcome === 'PENDING').length;
  const decided = wins + losses;
  const rate = decided > 0 ? `${Math.round((wins / decided) * 1000) / 10}%` : 'Not tracked yet';
  const day = loadRiskDay();

  return (
    <Shell>
      <section className="terminal">
        <h2 className="terminal-heading">
          BOT <span>PERFORMANCE</span>
        </h2>
        <p className="terminal-subtitle">Tracked results only — settled against real candles, no simulated rates</p>
        <div className="grid grid-cols-2 gap-2.5 my-2">
          <div className="p-3 rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border)] text-center">
            <Trophy size={18} className="mx-auto text-[var(--warning)] mb-1" />
            <small className="text-[10px] text-muted-foreground font-bold block uppercase tracking-wide">TRACKED WINS</small>
            <strong className="text-xl font-bold font-mono text-white mt-0.5 block">{wins}</strong>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border)] text-center">
            <TrendingUp size={18} className="mx-auto text-[var(--primary)] mb-1" />
            <small className="text-[10px] text-muted-foreground font-bold block uppercase tracking-wide">TRACKED WIN RATE</small>
            <strong className="text-xl font-bold font-mono text-[var(--primary-hover)] mt-0.5 block">{rate}</strong>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border)] text-center">
            <Award size={18} className="mx-auto text-[var(--buy)] mb-1" />
            <small className="text-[10px] text-muted-foreground font-bold block uppercase tracking-wide">TRACKED LOSSES</small>
            <strong className="text-xl font-bold font-mono text-white mt-0.5 block">{losses}</strong>
          </div>
          <div className="p-3 rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border)] text-center">
            <ChartColumn size={18} className="mx-auto text-[var(--text-muted)] mb-1" />
            <small className="text-[10px] text-muted-foreground font-bold block uppercase tracking-wide">SIGNALS TODAY</small>
            <strong className="text-xl font-bold font-mono text-[var(--text-muted)] mt-0.5 block">{day.signalsToday}</strong>
          </div>
        </div>
        <section className="win-panel mt-3">
          <h3>
            <Layers size={16} className="text-[var(--warning)]" />
            <span>Today (risk tracker)</span>
          </h3>
          <div className="win-grid">
            <div className="win-stat"><small>WINS</small><strong>{day.winsToday}</strong></div>
            <div className="win-stat"><small>LOSSES</small><strong>{day.lossesToday}</strong></div>
            <div className="win-stat"><small>PENDING / REFUND</small><strong>{pending} / {refunds}</strong></div>
          </div>
        </section>
        <p className="signal-note">
          Confidence is indicator agreement, not a win rate. Past results do not guarantee future results.
        </p>
      </section>
    </Shell>
  );
};
