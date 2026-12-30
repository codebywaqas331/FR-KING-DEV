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
