"use client";

// Shared move flow: validates via store.moveLead; when a target stage requires a
// field (reason / datetime / amount) it opens a dialog to collect it, then re-applies.

import { useState, type ReactNode } from "react";
import { bulkMove, laneById, moveLead } from "./store";
import { dateTimeLocal, Field, Modal, toast } from "./ui";

export interface MoveRequest {
  leadIds: string[];
  toLaneId: string;
  beforeLeadId?: string | null;
  afterLeadId?: string | null;
  note?: string;
  silent?: boolean;
}

type Needs = "reason" | "datetime" | "amount";
type Pending = { req: MoveRequest; needs: Needs };

export interface MoveAction {
  move: (req: MoveRequest) => void;
  dialog: ReactNode;
}

function applyMove(req: MoveRequest, extra?: { reason?: string; dueAt?: number; amount?: number }) {
  const errors: string[] = [];
  let needs: Needs | null = null;
  const movedIds: string[] = [];
  for (const leadId of req.leadIds) {
    const res = moveLead({
      leadId,
      toLaneId: req.toLaneId,
      beforeLeadId: req.beforeLeadId,
      afterLeadId: req.afterLeadId,
      note: req.note,
      reason: extra?.reason,
      dueAt: extra?.dueAt,
      amount: extra?.amount,
      movedByType: "user",
    });
    if (res.ok) {
      movedIds.push(leadId);
      continue;
    }
    if ("needs" in res) {
      needs = res.needs;
      break;
    }
    errors.push(res.error);
  }
  return { needs, errors, movedCount: movedIds.length };
}

export function useMoveAction(): MoveAction {
  const [pending, setPending] = useState<Pending | null>(null);
  const [value, setValue] = useState("");
  const [fieldError, setFieldError] = useState("");

  const move = (req: MoveRequest) => {
    if (req.leadIds.length === 0) return;
    const lane = laneById(req.toLaneId);
    const result = applyMove(req);
    if (result.needs) {
      setPending({ req, needs: result.needs });
      setValue("");
      setFieldError("");
      return;
    }
    if (result.movedCount > 0 && !req.silent) {
      toast(`Moved to ${lane?.name ?? "stage"}`, "success");
    }
    if (result.errors.length === 1 && result.errors[0] === "conflict") {
      toast("Sync conflict — this lead was changed elsewhere. Reload and retry.", "error");
    } else {
      result.errors.slice(0, 3).forEach((e) => toast(e, "error"));
    }
  };

  const submit = () => {
    if (!pending) return;
    const { req, needs } = pending;
    let extra: { reason?: string; dueAt?: number; amount?: number } = {};
    if (needs === "reason") {
      const v = value.trim();
      if (v.length < 3) {
        setFieldError("Please give a reason (min 3 characters).");
        return;
      }
      extra = { reason: v };
    } else if (needs === "datetime") {
      const t = value ? new Date(value).getTime() : NaN;
      if (!value || Number.isNaN(t)) {
        setFieldError("Pick a valid date and time.");
        return;
      }
      if (t < Date.now() - 60_000) {
        setFieldError("Scheduled time must be in the future.");
        return;
      }
      extra = { dueAt: t };
    } else {
      const n = Number(String(value).replace(/[^\d.]/g, ""));
      if (!value || Number.isNaN(n) || n < 0) {
        setFieldError("Enter a valid amount.");
        return;
      }
      extra = { amount: n };
    }
    const result = applyMove(req, extra);
    setPending(null);
    if (result.needs) {
      toast("That stage still requires more information.", "warn");
      return;
    }
    if (result.movedCount > 0) {
      const lane = laneById(req.toLaneId);
      toast(`Moved to ${lane?.name ?? "stage"}`, "success");
    }
    result.errors.slice(0, 3).forEach((e) => toast(e, "error"));
  };

  const labels: Record<Needs, { title: string; label: string; hint?: string }> = {
    reason: {
      title: "Why are you moving this lead?",
      label: "Reason",
      hint: "Recorded in the lead timeline (e.g. “budget”, “chose competitor”, “not the right fit”).",
    },
    datetime: {
      title: "When should this happen?",
      label: "Scheduled date & time",
      hint: "The agent stays quiet until this time — handoffs/callbacks respect it.",
    },
    amount: {
      title: "Deal amount",
      label: "Amount (₹)",
      hint: "Needed to mark this lead as Won.",
    },
  };

  const dialog: ReactNode = pending
    ? (() => {
        const lane = laneById(pending.req.toLaneId);
        const meta = labels[pending.needs];
        const count = pending.req.leadIds.length;
        return (
          <Modal
            title={meta.title}
            subtitle={
              count > 1 ? `${count} leads → ${lane?.name}` : `${lane?.name ?? "Stage"} · required field`
            }
            onClose={() => setPending(null)}
            width={440}
            id="move-required-dialog"
            footer={
              <>
                <button type="button" className="btn-secondary" onClick={() => setPending(null)}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" id="move-required-confirm" onClick={submit}>
                  Move lead{count > 1 ? "s" : ""}
                </button>
              </>
            }
          >
            <Field label={meta.label} hint={meta.hint} htmlFor="move-required-input">
              {pending.needs === "datetime" ? (
                <input
                  id="move-required-input"
                  className="input"
                  type="datetime-local"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setFieldError("");
                  }}
                />
              ) : pending.needs === "amount" ? (
                <input
                  id="move-required-input"
                  className="input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="e.g. 25000"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setFieldError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit();
                  }}
                />
              ) : (
                <textarea
                  id="move-required-input"
                  className="input"
                  rows={3}
                  placeholder="Short reason…"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setFieldError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              )}
              {fieldError ? (
                <div style={{ color: "var(--rose-500)", fontSize: "0.72rem", marginTop: "0.3rem" }}>{fieldError}</div>
              ) : null}
            </Field>
            {pending.needs === "datetime" && (
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "-0.4rem" }}>
                {[
                  { label: "In 1 hour", ms: 3_600_000 },
                  { label: "Tomorrow 10:00", ms: 0 },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: "0.72rem", padding: "0.3rem 0.6rem" }}
                    onClick={() => {
                      const d = new Date();
                      if (q.ms) d.setTime(Date.now() + q.ms);
                      else {
                        d.setDate(d.getDate() + 1);
                        d.setHours(10, 0, 0, 0);
                      }
                      setValue(dateTimeLocal(d.getTime()));
                      setFieldError("");
                    }}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
          </Modal>
        );
      })()
    : null;

  return { move, dialog };
}

/** Bulk helper used by the multi-select bar: moves many leads at once (end of column). */
export function bulkMoveLeads(leadIds: string[], toLaneId: string, movedByName: string): void {
  const res = bulkMove({ leadIds, toLaneId, movedByName });
  const needs = res.results.find((r) => !r.ok && r.error?.startsWith("needs:"));
  const failed = res.results.filter((r) => !r.ok && !r.error?.startsWith("needs:"));
  const okCount = res.results.length - failed.length;
  if (okCount > 0) toast(`Moved ${okCount} lead${okCount === 1 ? "" : "s"}`, "success");
  if (needs) toast("The target stage requires extra information — move one lead at a time.", "warn");
  failed.slice(0, 3).forEach((f) => toast(f.error ?? "Move failed", "error"));
}
