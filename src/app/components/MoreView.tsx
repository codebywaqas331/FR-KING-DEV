// @ts-nocheck -- imported original app code, kept unchanged
import React, { useState } from 'react';
import { loadRiskDay, loadRiskSettings, saveRiskSettings } from '../utils/traderTools.ts';
import { loadMarketContextEnabled, saveMarketContextEnabled } from '../utils/marketContext.ts';
import { Shell } from './Shell';
import { useBot } from '../context/BotContext';
import { FAQ_ITEMS, WHATSAPP_URL, TELEGRAM_URL } from '../constants.ts';
import {
  ShieldCheck,
  KeyRound,
  ShieldAlert,
  MessageSquare,
  Send,
  CircleHelp,
  ChevronDown,
  LogOut,
} from 'lucide-react';

export const MoreView: React.FC = () => {
  const {
    deactivateKey,
    navigateTo,
    setAuthSettingsOpen,
    activeLicense,
    licenseDetails,
    isAdmin,
    appConfig,
  } = useBot();

  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);
  const [risk, setRisk] = useState(loadRiskSettings);
  const [marketContextOn, setMarketContextOn] = useState(loadMarketContextEnabled);
  const riskDay = loadRiskDay();
  const updateRisk = (patch) => {
    const next = { ...risk, ...patch };
    setRisk(next);
    saveRiskSettings(next);
  };

  const whatsapp = appConfig?.whatsappUrl || WHATSAPP_URL;
  const telegram = appConfig?.telegramUrl || TELEGRAM_URL;

  return (
    <Shell>
      <section className="terminal">
        <h2 className="terminal-heading">
          MORE <span>OPTIONS</span>
        </h2>
        <p className="terminal-subtitle">Settings, FAQ, and account management</p>

        <div className="support-list">
          {/* Active License Info */}
          <div className="link-row">
            <ShieldCheck className="text-[var(--buy)]" />
            <div>
              <strong>License Active</strong>
              <small className="font-mono text-[var(--primary-hover)]">
                {activeLicense || 'PRO MAX'} · {licenseDetails?.duration_label || 'Approved'}
              </small>
            </div>
          </div>

          {/* Admin Tools Shortcuts */}
          {isAdmin && (
            <>
              <button
                onClick={() => setAuthSettingsOpen(true)}
                className="link-row w-full text-left bg-transparent border-0 border-b border-border cursor-pointer hover:bg-[var(--surface-1)]/40"
              >
                <KeyRound className="text-[var(--primary)]" />
                <div>
                  <strong>API Key & Auth Settings</strong>
                  <small>Configure master API key and authentication</small>
                </div>
              </button>

              <button
                onClick={() => navigateTo('/admin')}
                className="link-row w-full text-left bg-transparent border-0 border-b border-border cursor-pointer hover:bg-[var(--surface-1)]/40"
              >
                <ShieldAlert className="text-[var(--warning)]" />
                <div>
                  <strong>Admin Panel</strong>
                  <small>Manage and approve licenses, reset devices</small>
                </div>
              </button>
            </>
          )}

          {/* Social Links */}
          <a
            className="link-row"
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
          >
            <MessageSquare className="text-[var(--buy)]" />
            <div>
              <strong>WhatsApp Group</strong>
              <small>Join our community</small>
            </div>
          </a>

          <a
            className="link-row"
            href={telegram}
            target="_blank"
            rel="noreferrer"
          >
            <Send className="text-[var(--primary)]" />
            <div>
              <strong>Telegram Channel</strong>
              <small>@frking786</small>
            </div>
          </a>
        </div>

        {/* Risk Manager (adapted from day-trader-skill, MIT) */}
        <h3 className="faq-heading">
          <ShieldCheck size={16} className="text-[var(--primary)]" />
          <span>Risk Manager</span>
        </h3>
        <div className="support-list">
          <div className="link-row">
            <ShieldCheck className="text-[var(--buy)]" />
            <div>
              <strong>Today: {riskDay.signalsToday} signals · {riskDay.winsToday}W/{riskDay.lossesToday}L</strong>
              <small>Signal generation is BLOCKED when a limit below is reached</small>
            </div>
          </div>
          <label className="link-row">
            <div><strong>Risk manager</strong><small>Daily limits + loss-streak protection</small></div>
            <input type="checkbox" checked={risk.enabled}
              onChange={(e) => updateRisk({ enabled: e.target.checked })} />
          </label>
          <label className="link-row">
            <div><strong>Max signals / day</strong><small>Default Unlimited — signal count never blocks</small></div>
            <select value={risk.maxSignalsPerDay} style={{ width: 110 }}
              onChange={(e) => updateRisk({ maxSignalsPerDay: Number(e.target.value) })}>
              <option value={0}>Unlimited</option>
              <option value={20}>20 / day</option>
              <option value={50}>50 / day</option>
              <option value={100}>100 / day</option>
              {![0, 20, 50, 100].includes(risk.maxSignalsPerDay) && (
                <option value={risk.maxSignalsPerDay}>{risk.maxSignalsPerDay} / day</option>
              )}
            </select>
          </label>
          <label className="link-row">
            <div><strong>Max losses / day</strong><small>Default 5 — then stop for today</small></div>
            <input type="number" min="1" max="50" value={risk.maxLossesPerDay} style={{ width: 72 }}
              onChange={(e) => updateRisk({ maxLossesPerDay: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
          <label className="link-row">
            <div><strong>Max losses in a row</strong><small>Default 3</small></div>
            <input type="number" min="1" max="20" value={risk.maxConsecutiveLosses} style={{ width: 72 }}
              onChange={(e) => updateRisk({ maxConsecutiveLosses: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
          <label className="link-row">
            <div><strong>AI Market + News Analysis</strong><small>Whole-market + economic news check before every signal</small></div>
            <input type="checkbox" checked={marketContextOn}
              onChange={(e) => { setMarketContextOn(e.target.checked); saveMarketContextEnabled(e.target.checked); }} />
          </label>
          <button className="link-row w-full text-left bg-transparent border-0 cursor-pointer"
            onClick={() => { if (typeof Notification !== 'undefined') Notification.requestPermission(); }}>
            <div><strong>Enable signal alerts</strong><small>Browser notification when a signal is ready / result recorded</small></div>
          </button>
        </div>

        {/* FAQ Section */}
        <h3 className="faq-heading">
          <CircleHelp size={16} className="text-[var(--primary)]" />
          <span>Frequently Asked Questions</span>
        </h3>

        <div className="faq-list">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = expandedFaq === idx;
            return (
              <div key={item.q} className="faq-item">
                <button
                  className="faq-question"
                  onClick={() => setExpandedFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                >
                  <span>{item.q}</span>
                  <ChevronDown size={15} data-open={isOpen} />
                </button>
                {isOpen && <p className="faq-answer">{item.a}</p>}
              </div>
            );
          })}
        </div>

        {/* Logout / Deactivate License */}
        <button className="logout-button" onClick={deactivateKey}>
          <LogOut size={15} />
          <span>Deactivate License</span>
        </button>
      </section>
    </Shell>
  );
};
