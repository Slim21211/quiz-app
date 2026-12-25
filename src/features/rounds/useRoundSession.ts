import type { RoundCommand, RoundState, AnswerDraft } from './types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoundTurnMutation } from './api';
import { errorMessage } from '@/components/Feedback';
import { registerRoundExit } from './roundExit';

export function useRoundSession(quizId: string) {
  const [visitId] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<RoundState | null>(null);
  const [draft, setDraft] = useState<AnswerDraft>({});
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [turn] = useRoundTurnMutation();
  const snapshot = useRef({ state, draft, revision: 0, locked: false });
  const entered = useRef(false);
  const active = useRef(false);
  const queue = useRef(Promise.resolve());
  const starting = useRef(false);
  const interrupted = useRef(false);
  const requests = useRef({ sent: 0, applied: 0, pending: 0 });
  const command = useCallback(
    async (operation: RoundCommand['operation']): Promise<void> => {
      const current = snapshot.current;
      if (operation === 'save' && (!current.state?.attempt || current.locked)) return;
      if (operation === 'start') {
        starting.current = true;
        interrupted.current = false;
      }
      const requestNumber = ++requests.current.sent;
      requests.current.pending += 1;
      setError('');
      setSaving(true);
      try {
        let next = await turn({
          quiz_id: quizId,
          visit_id: visitId,
          operation,
          round_id: current.state?.round?.id,
          answers: current.draft,
          revision: current.revision,
        }).unwrap();
        if (
          operation === 'start' &&
          next.attempt &&
          (interrupted.current || !active.current || document.visibilityState === 'hidden')
        ) {
          next = await turn({
            quiz_id: quizId,
            visit_id: visitId,
            operation: 'exit',
            round_id: next.round?.id,
            answers: next.attempt.draft,
            revision: next.attempt.revision,
          }).unwrap();
        }
        if (
          requestNumber < requests.current.applied ||
          (operation === 'save' && snapshot.current.locked && next.attempt)
        )
          return;
        requests.current.applied = requestNumber;
        if (
          operation === 'save' &&
          next.attempt &&
          snapshot.current.state?.attempt?.id === next.attempt.id
        )
          next.questions = snapshot.current.state.questions;
        snapshot.current.state = next;
        setState(next);
        if (operation === 'enter' || operation === 'start') {
          snapshot.current.draft = next.attempt?.draft || {};
          snapshot.current.revision = next.attempt?.revision || 0;
          setDraft(snapshot.current.draft);
        }
        if (!next.attempt) {
          snapshot.current.locked = false;
          setLocked(false);
        }
      } catch (requestError) {
        if (requestNumber >= requests.current.applied) setError(errorMessage(requestError));
      } finally {
        if (operation === 'start') starting.current = false;
        requests.current.pending -= 1;
        setSaving(requests.current.pending > 0);
      }
    },
    [quizId, visitId, turn],
  );
  useEffect(() => {
    if (!entered.current) {
      entered.current = true;
      void command('enter');
    }
  }, [command]);
  function updateAnswer(questionId: string, text: string, stake: number): void {
    if (snapshot.current.locked) return;
    snapshot.current.draft = { ...snapshot.current.draft, [questionId]: { text, stake } };
    snapshot.current.revision += 1;
    setDraft(snapshot.current.draft);
  }
  useEffect(() => {
    if (!state?.attempt || snapshot.current.locked) return;
    const timeout = window.setTimeout(() => {
      queue.current = queue.current.then(() => command('save'));
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [draft, state?.attempt?.id, command]);
  useEffect(() => {
    active.current = true;
    const exit = async () => {
      if (starting.current) {
        interrupted.current = true;
        return;
      }
      const current = snapshot.current;
      if (!current.state?.attempt || current.locked) return;
      current.locked = true;
      setLocked(true);
      await command('exit');
    };
    const unregister = registerRoundExit(exit);
    const visibility = () => {
      if (document.visibilityState === 'hidden') void exit();
    };
    document.addEventListener('visibilitychange', visibility);
    const pageHide = () => {
      void exit();
    };
    window.addEventListener('pagehide', pageHide);
    return () => {
      active.current = false;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      unregister();
      queueMicrotask(() => {
        if (!active.current) void exit();
      });
    };
  }, [command]);
  async function finish(): Promise<void> {
    snapshot.current.locked = true;
    setLocked(true);
    await command('submit');
  }
  return { state, draft, error, locked, saving, command, updateAnswer, finish };
}
