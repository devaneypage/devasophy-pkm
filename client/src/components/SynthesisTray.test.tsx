import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import type { MultiRecordSynthesisResponse, SynthesisRecordReference } from "@shared/insights";
import { SynthesisProvider } from "@/contexts/SynthesisContext";
import SynthesisAction from "./SynthesisAction";
import SynthesisTray from "./SynthesisTray";

const notifications = vi.hoisted(() => ({
  loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: notifications }));

type AnalyzeInput = { sources: SynthesisRecordReference[] };
type Callbacks = {
  onSuccess?: (data: MultiRecordSynthesisResponse, input: AnalyzeInput, context: unknown) => void;
  onError?: (error: Error, input: AnalyzeInput, context: unknown) => void;
};
type DeferredRequest = {
  input: AnalyzeInput;
  resolve: (data: MultiRecordSynthesisResponse) => void;
  reject: (error: Error) => void;
  completion: Promise<void>;
};

const mockAnalyze = vi.fn();
const requests: DeferredRequest[] = [];
let deferred = false;
let actualMutation = false;

const synthesisResponse: MultiRecordSynthesisResponse = {
  sources: [
    { module: "document", recordId: 1, title: "Learning architecture", marker: "S1" },
    { module: "idea", recordId: 2, title: "Knowledge transfer", marker: "S2" },
  ],
  generatedAt: "2026-08-25T12:00:00.000Z",
  synthesis: {
    thesis: "Knowledge architecture becomes durable when notes and developing ideas inform one another.",
    sharedThemes: [{ text: "Structure supports reuse.", sourceMarkers: ["S1", "S2"] }],
    tensions: [],
    emergentConnections: [{ text: "The draft can seed the idea's next iteration.", sourceMarkers: ["S1", "S2"] }],
    openQuestions: [],
    nextMoves: [{ text: "Draft a linked synthesis note.", sourceMarkers: ["S2"] }],
    confidenceNote: "High confidence within the selected source set.",
  },
};

function deferredResponse(input: AnalyzeInput): Promise<MultiRecordSynthesisResponse> {
  let resolve!: DeferredRequest["resolve"];
  let reject!: DeferredRequest["reject"];
  const promise = new Promise<MultiRecordSynthesisResponse>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  // The completion observer is installed by the mock, or replaced by the actual mutation's state update.
  requests.push({ input, resolve, reject, completion: promise.then(() => undefined, () => undefined) });
  return promise;
}

vi.mock("@/lib/trpc", () => ({
  trpc: {
    synthesis: {
      analyze: {
        useMutation: (options?: Callbacks) => {
          // Exercise the real TanStack callback lifecycle as well as the synchronous legacy mock.
          if (actualMutation) {
            return useMutation({
              mutationFn: (input: AnalyzeInput) => {
                mockAnalyze(input);
                return deferredResponse(input);
              },
              onSuccess: (data, input, context) => options?.onSuccess?.(data, input, context),
              onError: (error: Error, input, context) => options?.onError?.(error, input, context),
            });
          }
          return {
            mutate: (input: AnalyzeInput, callOptions?: Callbacks) => {
              mockAnalyze(input);
              const success = (data: MultiRecordSynthesisResponse) => {
                options?.onSuccess?.(data, input, undefined);
                callOptions?.onSuccess?.(data, input, undefined);
              };
              const failure = (error: Error) => {
                options?.onError?.(error, input, undefined);
                callOptions?.onError?.(error, input, undefined);
              };
              if (!deferred) success(synthesisResponse);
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

function TrayHarness() {
  return (
    <SynthesisProvider>
      <SynthesisAction module="document" recordId={1} sourceTitle="Learning architecture" />
      <SynthesisAction module="idea" recordId={2} sourceTitle="Knowledge transfer" />
      <SynthesisAction module="commonplace" recordId={3} sourceTitle="Attention fragment" />
      <SynthesisTray />
    </SynthesisProvider>
  );
}

function selectPair() {
  fireEvent.click(screen.getByRole("button", { name: "Add Learning architecture to synthesis" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
  fireEvent.click(screen.getByRole("button", { name: /synthesis tray/i }));
}

function startAnalysis() {
  fireEvent.click(screen.getByRole("button", { name: /^(Synthesize selected records|Refresh synthesis)$/ }));
}

function removeKnowledge() {
  fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Knowledge transfer from synthesis" }));
}

function replaceKnowledge() {
  removeKnowledge();
  fireEvent.click(screen.getByRole("button", { name: "Add Attention fragment to synthesis" }));
}

function responseFor(request: DeferredRequest, thesis: string): MultiRecordSynthesisResponse {
  const titles = new Map([[1, "Learning architecture"], [2, "Knowledge transfer"], [3, "Attention fragment"]]);
  return {
    ...synthesisResponse,
    sources: request.input.sources.map((source, index) => ({ ...source, title: titles.get(source.recordId)!, marker: `S${index + 1}` })),
    synthesis: { ...synthesisResponse.synthesis, thesis },
  };
}

async function complete(index: number, thesis = "STALE synthesis") {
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

afterEach(cleanup);
beforeEach(() => {
  mockAnalyze.mockClear();
  requests.length = 0;
  Object.values(notifications).forEach(mock => mock.mockReset());
  notifications.loading.mockReturnValue("synthesis-loading");
  deferred = false;
  actualMutation = false;
});

describe("SynthesisTray", () => {
  it("announces current loading and success once without duplicate submissions", async () => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    startAnalysis();
    expect(notifications.loading).toHaveBeenCalledTimes(1);
    expect(mockAnalyze).toHaveBeenCalledTimes(1);
    const tray = screen.getByLabelText("Multi-record synthesis tray");
    expect(tray.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("Synthesizing selected records");
    expect(tray.querySelector(".motion-safe\\:animate-spin")?.getAttribute("aria-hidden")).toBe("true");
    // Busy feedback must remain accessible when the panel is collapsed.
    fireEvent.click(screen.getByRole("button", { name: /synthesis tray/i }));
    expect(screen.getByRole("status").textContent).toContain("Synthesizing selected records");
    await complete(0, "CURRENT synthesis");
    expect(notifications.dismiss).toHaveBeenCalledWith("synthesis-loading");
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
    expect(tray.getAttribute("aria-busy")).toBe("false");
  });

  it.each(["replace", "ABA", "clear", "unmount"])("dismisses loading and suppresses obsolete errors after %s", async change => {
    deferred = true;
    const view = render(<TrayHarness />);
    selectPair();
    startAnalysis();
    if (change === "replace" || change === "ABA") replaceKnowledge();
    if (change === "ABA") {
      fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Attention fragment from synthesis" }));
      fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    }
    if (change === "clear") fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    if (change === "unmount") view.unmount();
    expect(notifications.dismiss).toHaveBeenCalledWith("synthesis-loading");
    await fail(0);
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it("suppresses success after unmount", async () => {
    deferred = true;
    const view = render(<TrayHarness />);
    selectPair();
    startAnalysis();
    view.unmount();
    await complete(0);
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it("persists selected records in the tray and renders cited synthesis findings", async () => {
    render(<TrayHarness />);
    selectPair();
    startAnalysis();

    expect(mockAnalyze).toHaveBeenCalledWith({ sources: [{ module: "document", recordId: 1 }, { module: "idea", recordId: 2 }] });
    expect(await screen.findByText(synthesisResponse.synthesis.thesis)).toBeTruthy();
    expect(screen.getAllByText("S1 · Learning architecture").length).toBeGreaterThan(0);
    expect(screen.getAllByText("S2 · Knowledge transfer").length).toBeGreaterThan(0);
  });

  it("clears a stale synthesis when the selected source set changes", async () => {
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    expect(await screen.findByText(synthesisResponse.synthesis.thesis)).toBeTruthy();
    removeKnowledge();
    await waitFor(() => expect(screen.queryByText(synthesisResponse.synthesis.thesis)).toBeNull());
    expect(screen.getByText(/Add 1 more record/)).toBeTruthy();
  });

  it.each(["remove", "replace", "ABA", "clear"])("ignores deferred success after %s selection changes", async change => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    if (change === "remove") removeKnowledge();
    if (change === "replace" || change === "ABA") replaceKnowledge();
    if (change === "ABA") {
      fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Attention fragment from synthesis" }));
      fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    }
    if (change === "clear") {
      fireEvent.click(screen.getByRole("button", { name: "Clear" }));
      expect(screen.queryByLabelText("Multi-record synthesis tray")).toBeNull();
    }
    if (change === "clear") {
      fireEvent.click(screen.getByRole("button", { name: "Add Learning architecture to synthesis" }));
      fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    }
    await complete(0);
    expect(screen.queryByText("STALE synthesis")).toBeNull();
    expect(screen.queryByText("S2 · Knowledge transfer")).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it.each(["replace", "ABA", "clear"])("ignores deferred errors after %s selection changes", async change => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    if (change === "replace" || change === "ABA") replaceKnowledge();
    if (change === "ABA") {
      fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Attention fragment from synthesis" }));
      fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    }
    if (change === "clear") fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    if (change === "clear") {
      fireEvent.click(screen.getByRole("button", { name: "Add Learning architecture to synthesis" }));
      fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    }
    await fail(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["success", "error"])("keeps a newer result when an overlapping old request returns %s", async outcome => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    replaceKnowledge();
    startAnalysis();
    expect(requests).toHaveLength(2);
    await complete(1, "CURRENT synthesis");
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(screen.getByText("CURRENT synthesis")).toBeTruthy();
    expect(screen.queryByText("STALE synthesis")).toBeNull();
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByText("S2 · Attention fragment").length).toBeGreaterThan(0);
    expect(screen.queryByText("S2 · Knowledge transfer")).toBeNull();
  });

  it.each(["success", "error"])("ignores an older ABA %s without ending the latest pending state", async outcome => {
    deferred = true;
    notifications.loading.mockReturnValueOnce("old-loading").mockReturnValueOnce("current-loading");
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    replaceKnowledge();
    fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Attention fragment from synthesis" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    startAnalysis();
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(notifications.dismiss).toHaveBeenCalledWith("old-loading");
    expect(notifications.dismiss).not.toHaveBeenCalledWith("current-loading");
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    expect(screen.queryByText("STALE synthesis")).toBeNull();
    expect((screen.getByRole("button", { name: "Synthesize selected records" }) as HTMLButtonElement).disabled).toBe(true);
    await complete(1, "CURRENT synthesis");
    expect(screen.getByText("CURRENT synthesis")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Refresh synthesis" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders current errors and permits an on-demand retry", async () => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    expect(mockAnalyze).not.toHaveBeenCalled();
    startAnalysis();
    await fail(0, "Current model failure");
    expect(screen.getByRole("alert").textContent).toBe("Current model failure");
    expect(notifications.error).toHaveBeenCalledWith("Current model failure");
    expect(notifications.error).toHaveBeenCalledTimes(1);
    expect(notifications.dismiss).toHaveBeenCalledWith("synthesis-loading");
    startAnalysis();
    await complete(1, "CURRENT synthesis");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("CURRENT synthesis")).toBeTruthy();
  });

  it("shows an explicit excerpt limitation without changing source labels", async () => {
    deferred = true;
    render(<TrayHarness />);
    selectPair();
    startAnalysis();
    await act(async () => {
      requests[0].resolve({ ...synthesisResponse, sources: synthesisResponse.sources.map(source => ({ ...source, excerptTruncated: true })) });
      await requests[0].completion;
    });
    expect(screen.getByText(/Some source excerpts were shortened/)).toBeTruthy();
    expect(screen.getAllByText("S2 · Knowledge transfer").length).toBeGreaterThan(0);
  });
});

describe("SynthesisTray with actual TanStack mutation callbacks", () => {
  it.each(["success", "error"])("can request a changed selection while the old request is pending and ignores stale %s", async outcome => {
    actualMutation = true;
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><TrayHarness /></QueryClientProvider>);
    selectPair();
    startAnalysis();
    await waitFor(() => expect(requests).toHaveLength(1));
    replaceKnowledge();
    expect((screen.getByRole("button", { name: "Synthesize selected records" }) as HTMLButtonElement).disabled).toBe(false);
    startAnalysis();
    await waitFor(() => expect(requests).toHaveLength(2));
    await complete(1, "CURRENT synthesis");
    expect(await screen.findByText("CURRENT synthesis")).toBeTruthy();
    if (outcome === "success") await complete(0);
    else await fail(0);
    expect(screen.getByText("CURRENT synthesis")).toBeTruthy();
    expect(screen.queryByText("STALE synthesis")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notifications.success).toHaveBeenCalledTimes(1);
    expect(notifications.error).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it.each(["success", "error"])("ignores %s from invalidated ABA with the actual hook lifecycle", async outcome => {
    actualMutation = true;
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><TrayHarness /></QueryClientProvider>);
    selectPair();
    startAnalysis();
    await waitFor(() => expect(requests).toHaveLength(1));
    replaceKnowledge();
    fireEvent.click(within(screen.getByLabelText("Multi-record synthesis tray")).getByRole("button", { name: "Remove Attention fragment from synthesis" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Knowledge transfer to synthesis" }));
    if (outcome === "success") await complete(0);
    else await fail(0);
    await waitFor(() => expect((screen.getByRole("button", { name: "Synthesize selected records" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText("STALE synthesis")).toBeNull();
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    queryClient.clear();
  });
});
