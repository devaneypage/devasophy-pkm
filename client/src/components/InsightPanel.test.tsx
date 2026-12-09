import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import type { InsightExtractionResponse, InsightModule } from "@shared/insights";

const notifications = vi.hoisted(() => ({
  loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: notifications }));

type ExtractInput = { module: InsightModule; recordId: number };
type Callbacks = {
  onSuccess?: (data: InsightExtractionResponse, input: ExtractInput, context: unknown) => void;
  onError?: (error: Error, input: ExtractInput, context: unknown) => void;
};
type DeferredRequest = {
  input: ExtractInput;
  resolve: (data: InsightExtractionResponse) => void;
  reject: (error: Error) => void;
  completion: Promise<void>;
};

const mockExtract = vi.fn();
const requests: DeferredRequest[] = [];
const queryClients: QueryClient[] = [];
let deferred = false;
let actualMutation = false;

const response: InsightExtractionResponse = {
  module: "document",
  recordId: 1,
  sourceTitle: "Essay Draft",
  generatedAt: "2026-08-25T12:00:00.000Z",
  insights: {
    thesis: "Education becomes durable when learners organize evidence into connected knowledge.",
    keyInsights: ["Structure supports recall.", "Connections support synthesis.", "Reflection converts information into knowledge."],
    themes: ["learning", "knowledge architecture"],
    openQuestions: ["Which structures best support transfer?"],
    suggestedConnections: ["Connect this draft to the paideia lexicon entry."],
    dikwAssessment: { tier: "knowledge", rationale: "The record explains relationships rather than merely listing facts." },
    confidenceNote: "High confidence based on the supplied draft.",
  },
};

function deferredResponse(input: ExtractInput): Promise<InsightExtractionResponse> {
  let resolve!: DeferredRequest["resolve"];
  let reject!: DeferredRequest["reject"];
  const promise = new Promise<InsightExtractionResponse>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  requests.push({ input, resolve, reject, completion: promise.then(() => undefined, () => undefined) });
  return promise;
}

vi.mock("@/lib/trpc", () => ({
  trpc: {
    insights: {
      extract: {
        useMutation: (options?: Callbacks) => {
          if (actualMutation) {
            return useMutation({
              mutationFn: (input: ExtractInput) => {
                mockExtract(input);
                return deferredResponse(input);
              },
              onSuccess: (data, input, context) => options?.onSuccess?.(data, input, context),
              onError: (error: Error, input, context) => options?.onError?.(error, input, context),
            });
          }
          return {
            mutate: (input: ExtractInput) => {
              mockExtract(input);
              const success = (data: InsightExtractionResponse) => options?.onSuccess?.(data, input, undefined);
              const failure = (error: Error) => options?.onError?.(error, input, undefined);
              if (!deferred) success({ ...response, ...input });
              else {
                const promise = deferredResponse(input);
                requests[requests.length - 1].completion = promise.then(success, failure);
              }
            },
            isPending: false,
          };
        },
      },
    },
  },
}));

import InsightPanel from "./InsightPanel";

function startAnalysis(title = "Essay Draft") {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^(Extract|Refresh) insights for ${title}$`) }));
}

function actionButton(title = "Essay Draft") {
  return screen.getByRole("button", { name: new RegExp(`^(Extract|Refresh) insights for ${title}$`) }) as HTMLButtonElement;
}

function responseFor(request: DeferredRequest, thesis: string): InsightExtractionResponse {
  return { ...response, ...request.input, insights: { ...response.insights, thesis } };
}

async function complete(index: number, thesis = "STALE insights") {
  await act(async () => {
    requests[index].resolve(responseFor(requests[index], thesis));
    await requests[index].completion;
  });
}

async function fail(index: number, message = "STALE error") {
  await act(async () => {
    requests[index].reject(new Error(message));
    await requests[index].completion;
  });
}

function renderActualPanel() {
  actualMutation = true;
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  queryClients.push(queryClient);
  return render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />, {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  });
}

afterEach(() => {
  cleanup();
  queryClients.splice(0).forEach(client => client.clear());
});
beforeEach(() => {
  mockExtract.mockClear();
  requests.length = 0;
  Object.values(notifications).forEach(mock => mock.mockReset());
  notifications.loading.mockReturnValue("insight-loading");
  deferred = false;
  actualMutation = false;
});

describe("InsightPanel", () => {
  it("announces current loading and success once with reduced-motion feedback", async () => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    startAnalysis();
    expect(notifications.loading).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("insight-panel").getAttribute("aria-busy")).toBe("true");
    expect(actionButton().querySelector("svg")?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(actionButton().querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    await complete(0, "CURRENT insights");
    expect(notifications.dismiss).toHaveBeenCalledWith("insight-loading");
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
    expect(screen.getByTestId("insight-panel").getAttribute("aria-busy")).toBe("false");
  });

  it.each(["record", "module", "ABA", "unmount"])("dismisses loading and suppresses all notifications after %s invalidation", async change => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    if (change === "unmount") view.unmount();
    else {
      view.rerender(<InsightPanel module={change === "module" ? "idea" : "document"} recordId={2} sourceTitle="Other record" />);
      if (change === "ABA") view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    }
    expect(notifications.dismiss).toHaveBeenCalledWith("insight-loading");
    await fail(0);
    expect(notifications.error).not.toHaveBeenCalled();
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it("extracts and displays structured insights for the selected record", async () => {
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);

    expect(screen.getByText(/Results remain in this session/)).toBeTruthy();
    startAnalysis();

    expect(mockExtract).toHaveBeenCalledWith({ module: "document", recordId: 1 });
    expect(await screen.findByText(response.insights.thesis)).toBeTruthy();
    expect(screen.getByText("knowledge architecture")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh insights for Essay Draft" })).toBeTruthy();
  });

  it("clears a stale result when the selected record changes", async () => {
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    expect(await screen.findByText(response.insights.thesis)).toBeTruthy();

    view.rerender(<InsightPanel module="idea" recordId={2} sourceTitle="A new idea" />);

    await waitFor(() => expect(screen.queryByText(response.insights.thesis)).toBeNull());
    expect(actionButton("A new idea")).toBeTruthy();
  });

  it("states the saved-record scope before, during, and after on-demand analysis", async () => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    expect(screen.getByText(/last saved record, not unsaved editor changes/i)).toBeTruthy();
    expect(mockExtract).not.toHaveBeenCalled();
    startAnalysis();
    expect(screen.getByText(/last saved record, not unsaved editor changes/i)).toBeTruthy();
    await complete(0, "CURRENT insights");
    expect(screen.getByText(/last saved record, not unsaved editor changes/i)).toBeTruthy();
  });

  it("renders a deferred current response and only tracks the current request as pending", async () => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    expect(actionButton().disabled).toBe(true);
    expect(screen.getByRole("status")).toBeTruthy();
    await complete(0, "CURRENT insights");
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
    expect(actionButton().disabled).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["record", "module", "ABA"])("ignores deferred success after a %s selection change", async change => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.rerender(<InsightPanel module={change === "module" ? "idea" : "document"} recordId={change === "module" ? 1 : 2} sourceTitle="Changed selection" />);
    if (change === "ABA") view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    expect(mockExtract).toHaveBeenCalledTimes(1);
    await complete(0);
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    expect(actionButton(change === "ABA" ? "Essay Draft" : "Changed selection").disabled).toBe(false);
  });

  it.each(["record", "module", "ABA"])("ignores deferred errors after a %s selection change", async change => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.rerender(<InsightPanel module={change === "module" ? "idea" : "document"} recordId={change === "module" ? 1 : 2} sourceTitle="Changed selection" />);
    if (change === "ABA") view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    await fail(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["success", "error"])("preserves the newer result when an overlapping old request returns %s", async outcome => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.rerender(<InsightPanel module="document" recordId={2} sourceTitle="New draft" />);
    startAnalysis("New draft");
    expect(requests).toHaveLength(2);
    await complete(1, "CURRENT insights");
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(actionButton("New draft").disabled).toBe(false);
  });

  it.each(["success", "error"])("does not end the latest ABA request's pending state on stale %s", async outcome => {
    deferred = true;
    notifications.loading.mockReturnValueOnce("old-loading").mockReturnValueOnce("current-loading");
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.rerender(<InsightPanel module="document" recordId={2} sourceTitle="New draft" />);
    view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(notifications.dismiss).toHaveBeenCalledWith("old-loading");
    expect(notifications.dismiss).not.toHaveBeenCalledWith("current-loading");
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(actionButton().disabled).toBe(true);
    expect(screen.getByRole("status")).toBeTruthy();
    await complete(1, "CURRENT insights");
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
    expect(actionButton().disabled).toBe(false);
  });

  it("renders current errors and permits an on-demand retry", async () => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    await fail(0, "Current model failure");
    expect(screen.getByRole("alert").textContent).toContain("Current model failure");
    expect(notifications.error).toHaveBeenCalledTimes(1);
    expect(notifications.error).toHaveBeenCalledWith("Current model failure");
    expect(notifications.dismiss).toHaveBeenCalledWith("insight-loading");
    expect(actionButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await complete(1, "CURRENT insights");
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
  });

  it.each(["module", "recordId"])("rejects a current response with a mismatched %s", async identity => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    await act(async () => {
      const mismatched = responseFor(requests[0], "WRONG record insights");
      if (identity === "module") mismatched.module = "idea";
      else mismatched.recordId = 2;
      requests[0].resolve(mismatched);
      await requests[0].completion;
    });
    expect(screen.queryByText("WRONG record insights")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("did not match the selected record");
    expect(actionButton().disabled).toBe(false);
    expect(notifications.error).toHaveBeenCalledTimes(1);
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it("does not invalidate saved-record analysis when only the editor's title changes", async () => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Unsaved title" />);
    expect(mockExtract).toHaveBeenCalledTimes(1);
    await complete(0, "SAVED record insights");
    expect(screen.getByText("SAVED record insights")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh insights for Unsaved title" })).toBeTruthy();
  });

  it("prevents duplicate on-demand requests while the current request is pending", () => {
    deferred = true;
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    startAnalysis();
    expect(mockExtract).toHaveBeenCalledTimes(1);
    expect(actionButton().disabled).toBe(true);
  });

  it.each(["success", "error"])("does not leak an unmounted request's %s into a remounted panel", async outcome => {
    deferred = true;
    const view = render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    view.unmount();
    render(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    startAnalysis();
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    expect(actionButton().disabled).toBe(true);
    await complete(1, "CURRENT insights");
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
  });
});

describe("InsightPanel with actual TanStack mutation callbacks", () => {
  it.each(["success", "error"])("permits a changed selection request while the old request is pending and ignores stale %s", async outcome => {
    const view = renderActualPanel();
    startAnalysis();
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(actionButton().disabled).toBe(true);
    view.rerender(<InsightPanel module="idea" recordId={1} sourceTitle="New idea" />);
    expect(actionButton("New idea").disabled).toBe(false);
    expect(mockExtract).toHaveBeenCalledTimes(1);
    startAnalysis("New idea");
    await waitFor(() => expect(requests).toHaveLength(2));
    await complete(1, "CURRENT insights");
    expect(await screen.findByText("CURRENT insights")).toBeTruthy();
    if (outcome === "success") await complete(0);
    else await fail(0);
    await waitFor(() => expect(actionButton("New idea").disabled).toBe(false));
    expect(screen.getByText("CURRENT insights")).toBeTruthy();
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it.each(["success", "error"])("invalidates ABA %s with the actual hook lifecycle", async outcome => {
    const view = renderActualPanel();
    startAnalysis();
    await waitFor(() => expect(requests).toHaveLength(1));
    view.rerender(<InsightPanel module="document" recordId={2} sourceTitle="New draft" />);
    view.rerender(<InsightPanel module="document" recordId={1} sourceTitle="Essay Draft" />);
    if (outcome === "success") await complete(0);
    else await fail(0);
    await waitFor(() => expect(actionButton().disabled).toBe(false));
    expect(screen.queryByText("STALE insights")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });
});
