let currentExit: (() => Promise<void>) | null = null;

export function registerRoundExit(exit: () => Promise<void>): () => void {
  currentExit = exit;
  return () => {
    if (currentExit === exit) currentExit = null;
  };
}

export async function finishRoundBeforeLogout(): Promise<void> {
  await currentExit?.();
}
