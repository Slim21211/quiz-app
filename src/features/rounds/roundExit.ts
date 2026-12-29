let currentExit: (() => Promise<void>) | null = null;

export function registerRoundExit(exit: () => Promise<void>): () => void {
  currentExit = exit;
  return () => {
    if (currentExit === exit) currentExit = null;
  };
}

// Navigation unmounts the round before its last request has necessarily finished.
const pending = new Set<Promise<void>>();

export async function trackRoundCompletion(request: Promise<void>): Promise<void> {
  pending.add(request);
  try {
    await request;
  } finally {
    pending.delete(request);
  }
}

export async function finishRoundBeforeLogout(): Promise<void> {
  await currentExit?.();
  await Promise.all(pending);
}
