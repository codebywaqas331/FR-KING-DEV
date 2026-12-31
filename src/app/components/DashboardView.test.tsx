// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardView } from "./DashboardView";

vi.mock("../context/BotContext", () => ({
  useBot: () => ({
    addSignal: vi.fn(),
    navigateTo: vi.fn(),
    signals: [],
  }),
}));

vi.mock("./Shell", () => ({
  Shell: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

vi.mock("./PairChart", () => ({
  PairChart: () => null,
}));

describe("DashboardView loss-streak warning", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("frk_consecutive_losses", "3");
    localStorage.setItem("frk_signal_cooldown_until", String(Date.now() + 15 * 60 * 1000));
  });

  afterEach(() => {
    cleanup();
  });

  it("lets the user explicitly continue and generate a signal during the pause", () => {
    render(<DashboardView />);

    fireEvent.click(screen.getByRole("button", { name: "CONTINUE ANYWAY" }));
    expect(localStorage.getItem("frk_signal_cooldown_until")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "GENERATE SIGNAL" }));
    expect(screen.getByRole("status")).toHaveTextContent("GENERATING");
  });
});

// NO TRADE: minimal popup, no result card.
vi.mock("../utils/traderTools", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/traderTools")>();
  return {
    ...actual,
    runSignalPipeline: vi.fn(async () => ({
      source: "Twelve Data",
      backtest: { occurrences: 0, wins: 0, losses: 0, winRate: null, verdict: "No similar setups" },
      analysis: {
        direction: "NO_TRADE", setup: "NONE", confidence: 53, rsi: 44, macd: 0,
        stochK: 50, maVote: "3/10", reasons: ["No strong pattern detected"],
        lastClose: 1.05676, candleTime: "2026-12-31 16:11:00", dataAgeSeconds: 78,
      },
    })),
  };
});

describe("DashboardView NO TRADE popup", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("shows minimal popup instead of result card, OK returns to generate", async () => {
    render(<DashboardView />);
    fireEvent.click(screen.getByRole("button", { name: "GENERATE SIGNAL" }));
    const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    expect(dialog).toHaveTextContent("WAIT — NO TRADE");
    expect(dialog).toHaveTextContent("No clear setup. Trade after 15 minutes.");
    expect(screen.queryByText(/LIVE SIGNAL CAUGHT/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "GENERATE SIGNAL" })).toBeTruthy();
  });
});
