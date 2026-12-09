import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.stubGlobal("React", React);
vi.mock("@/lib/trpc", () => ({
  trpc: {
    projects: { list: { useQuery: () => ({ data: [
      { id: 1, title: "Slower project", status: "active", updatedAt: new Date() },
      { id: 2, title: "Completed project", status: "active", updatedAt: new Date() },
    ] }) } },
    tasks: { list: { useQuery: () => ({ data: [
      { id: 10, projectId: 1, status: "todo" },
      { id: 11, projectId: 2, status: "completed" },
    ] }) } },
  },
}));

import ProjectTaskDashboard from "./ProjectTaskDashboard";

describe("Project dashboard scaffold", () => {
  it("sorts by computed completion rather than nonexistent API aggregates", () => {
    render(<ProjectTaskDashboard />);
    const projects = screen.getAllByRole("button").filter(button => button.textContent?.includes("project"));
    expect(projects.map(button => button.textContent)).toEqual([
      expect.stringContaining("Completed project"), expect.stringContaining("Slower project"),
    ]);
    expect(projects[0].textContent).toContain("1 tasks • 100% complete");
  });
});
