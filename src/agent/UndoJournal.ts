interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
}

interface RunJournal {
  id: number;
  entries: UndoEntry[];
  closed: boolean;
}

/**
 * Reversible write journal. Write tools register a compensating action before
 * returning success; `undoAgentRun` executes them in reverse order.
 */
export class UndoJournal {
  private readonly runs: RunJournal[] = [];
  private current: RunJournal | undefined;
  private counter = 0;

  public beginRun(): number {
    this.counter += 1;
    this.current = { id: this.counter, entries: [], closed: false };
    this.runs.push(this.current);
    return this.current.id;
  }

  public record(label: string, undo: () => Promise<void>): void {
    if (!this.current || this.current.closed) return;
    this.current.entries.push({ label, undo });
  }

  public closeRun(): number | undefined {
    const run = this.current;
    if (!run) return undefined;
    run.closed = true;
    this.current = undefined;
    return run.id;
  }

  public recoveryState(): {
    status: "not-applied" | "applied";
    targetKeys: string[];
    reasonCode: string;
    runId?: number;
  } {
    const pending = [...this.runs]
      .reverse()
      .find((run) => run.entries.length > 0);
    if (!pending) {
      return {
        status: "not-applied",
        targetKeys: [],
        reasonCode: this.current ? "run-in-progress" : "no-interrupted-write",
        runId: this.current?.id,
      };
    }
    return {
      status: "not-applied",
      targetKeys: pending.entries.map((entry) => entry.label),
      reasonCode: pending.closed ? "undo-available" : "run-in-progress",
      runId: pending.id,
    };
  }

  public async undo(runId?: number): Promise<{
    runId?: number;
    undone: number;
    errors: string[];
  }> {
    const run = runId
      ? this.runs.find((candidate) => candidate.id === runId)
      : [...this.runs].reverse().find((candidate) => candidate.entries.length);
    if (!run) return { undone: 0, errors: ["No undo journal found."] };
    const errors: string[] = [];
    let undone = 0;
    for (const entry of [...run.entries].reverse()) {
      try {
        await entry.undo();
        undone += 1;
      } catch (error) {
        errors.push(
          `${entry.label}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    run.entries = [];
    return { runId: run.id, undone, errors };
  }
}
