import { describe, expect, it } from "vitest";
import type { IssueWorkflowStep } from "../../../types";
import { workflowReviewRoutes } from "./routes";
const manual = (status_key: string): IssueWorkflowStep => ({ status_key, handler: { type: "none" }, instructions: "" });

describe("human workflow review routes", () => {
  const categoryOf = (key: string) => key === "done" ? "done" : key === "cancelled" ? "closed" : key === "todo" ? "unstarted" : "started";
  const agent = (status_key: string): IssueWorkflowStep => ({ status_key, handler: { type: "agent", id: "worker" }, instructions: "" });
  const reviewer: IssueWorkflowStep = { status_key: "human_review", handler: { type: "member", id: "human" }, instructions: "" };
  const flow = { is_default: false, steps: [manual("todo"), agent("drafting"), agent("editing"), reviewer, manual("done"), manual("cancelled")] };
  it("returns to the nearest earlier agent and advances without additional configuration", () => {
    expect(workflowReviewRoutes(flow, "human_review", categoryOf)).toEqual({ approve: "done", revise: "editing" });
  });
  it("respects explicit routes, and does not guess a route for an agent or Default workflow", () => {
    const explicit = { ...flow, steps: flow.steps.map((s) => s.status_key === "human_review" ? { ...s, back_status_key: "drafting" } : s) };
    expect(workflowReviewRoutes(explicit, "human_review", categoryOf)).toEqual({ approve: "done", revise: "drafting" });
    expect(workflowReviewRoutes(flow, "editing", categoryOf)).toBeNull();
    expect(workflowReviewRoutes({ ...flow, is_default: true }, "human_review", categoryOf)).toBeNull();
    expect(workflowReviewRoutes({ ...flow, steps: [manual("todo"), reviewer, manual("done")] }, "human_review", categoryOf)).toEqual({ approve: "done", revise: "" });
  });
});