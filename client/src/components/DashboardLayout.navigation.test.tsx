import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    loading: false,
    user: { id: 7, name: "Fixture", email: "fixture@example.com" },
    logout: vi.fn(),
  }),
}));
vi.mock("@/hooks/useMobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/featureFlags", () => ({
  useCommonplaceFeatureFlag: () => ({ commonplaceEnabled: true }),
}));
vi.mock("./TaxonomySidebar", () => ({
  default: () => <div>Taxonomy fixture</div>,
}));
import DashboardLayout from "./DashboardLayout";
beforeEach(() => {
  window.history.replaceState({}, "", "/projects/1");
  localStorage.clear();
});
afterEach(() => cleanup());
describe("Operations navigation", () => {
  it("registers accessible Backup, Projects, Tasks and Deduplication controls", () => {
    render(
      <DashboardLayout>
        <div>Saved record</div>
      </DashboardLayout>
    );
    for (const name of [
      "Backup & restore",
      "Projects",
      "Tasks",
      "Deduplication",
    ])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });
  it("keeps the parent workspace highlighted on Project detail routes", () => {
    render(
      <DashboardLayout>
        <div>Saved record</div>
      </DashboardLayout>
    );
    expect(
      screen
        .getByRole("button", { name: "Projects" })
        .getAttribute("data-active")
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Dashboard" })
        .getAttribute("data-active")
    ).toBe("false");
  });
  it("allows the expanded navigation content to scroll instead of clipping bottom entries", () => {
    const { container } = render(
      <DashboardLayout>
        <div>Saved record</div>
      </DashboardLayout>
    );
    const content = container.querySelector('[data-slot="sidebar-content"]');
    expect(content?.className).toContain("overflow-y-auto");
    expect(content?.className).not.toMatch(/(?:^| )overflow-hidden(?: |$)/);
  });
});
