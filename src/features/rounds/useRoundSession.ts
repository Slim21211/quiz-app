import type { ClockSample } from '@/hooks/useTimer';
import type { RoundCommand, RoundState, AnswerDraft } from './types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sampleClock } from '@/hooks/useTimer';
import { useRoundTurnMutation } from './api';
import { errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { registerRoundExit, trackRoundCompletion } from './roundExit';

export function useRoundSession(quizId: string) {
  const [visitId] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<RoundState | null>(null);
  const [draft, setDraft] = useState<AnswerDraft>({});
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    'idle' | 'pending' | 'saving' | 'saved' | 'retrying' | 'error'
  >('idle');
  const [saveError, setSaveError] = useState('');
  const clock = useRef<ClockSample | null>(null);
  const [localDeadline, setLocalDeadline] = useState(0);
  const savedRevision = useRef(0);
  const saveInFlight = useRef(false);
  const saveFailures = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const [turn] = useRoundTurnMutation();
  const snapshot = useRef({ state, draft, revision: 0, locked: false });
  const entered = useRef(false);
  const active = useRef(false);
  const queue = useRef(Promise.resolve());
  const starting = useRef(false);
  const interrupted = useRef(false);
  const requests = useRef({ sent: 0, applied: 0, pending: 0 });
  const execute = useCallback(
    async function executeCommand(
      operation: RoundCommand['operation'],
      mediaPrepared = false,
    ): Promise<void> {
      const current = snapshot.current;
      if (
        operation === 'save' &&
        (!active.current ||
          !current.state?.attempt ||
          current.locked ||
          saveInFlight.current ||
          current.revision <= savedRevision.current)
      )
        return;
      if (retryTimer.current !== null) {
        window.clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
      const sentRevision = current.revision;
      const sentAttemptId = current.state?.attempt?.id;
      let saveAgain = false;
      if (operation === 'save') {
        saveInFlight.current = true;
        setSaveStatus('saving');
        setSaveError('');
      }
      if (operation === 'start') {
        starting.current = true;
        interrupted.current = false;
      }
      const requestNumber = ++requests.current.sent;
      requests.current.pending += 1;
      if (operation !== 'save') setError('');
      setSaving(true);
      try {
        const sent = performance.now();
        const submittedDraft = current.draft;
        const result = await turn({
          quiz_id: quizId,
          visit_id: visitId,
          operation,
          media_prepared: mediaPrepared,
          round_id:
            operation === 'acknowledge'
              ? current.state?.review_round?.id
              : current.state?.round?.id,
          ...(['save', 'submit', 'exit'].includes(operation)
            ? { answers: submittedDraft, revision: sentRevision }
            : {}),
        }).unwrap();
        const received = performance.now();
        const sample = sampleClock(clock.current, sent, received, result.server_time);
        let next: RoundState;
        if ('saved' in result) {
          const previous = snapshot.current.state;
          if (
            !previous?.attempt ||
            previous.attempt.id !== result.saved.id ||
            snapshot.current.locked
          )
            return;
          next = {
            ...previous,
            server_time: result.server_time,
            attempt: { ...result.saved, draft: submittedDraft },
          };
        } else next = result;
        if (
          operation === 'start' &&
          next.attempt &&
          (interrupted.current || !active.current || document.visibilityState === 'hidden')
        ) {
          const closed = await turn({
            quiz_id: quizId,
            visit_id: visitId,
            operation: 'exit',
            round_id: next.round?.id,
            answers: next.attempt.draft,
            revision: next.attempt.revision,
          }).unwrap();
          if ('saved' in closed) throw new Error('Invalid exit response');
          next = closed;
        }
        if (
          requestNumber < requests.current.applied ||
          (operation === 'save' && snapshot.current.locked && next.attempt)
        )
          return;
        requests.current.applied = requestNumber;
        clock.current = sample;
        if (next.attempt) {
          const deadline = Date.parse(next.attempt.deadline) - clock.current.offset;
          const sameAttempt = snapshot.current.state?.attempt?.id === next.attempt.id;
          setLocalDeadline((previous) => (sameAttempt ? Math.min(previous, deadline) : deadline));
        }
        if (
          operation === 'save' &&
          next.attempt &&
          snapshot.current.state?.attempt?.id === next.attempt.id
        )
          next = { ...next, questions: snapshot.current.state.questions };
        setError('');
        snapshot.current.state = next;
        setState(next);
        if (operation === 'enter' || operation === 'start') {
          snapshot.current.draft = next.attempt?.draft || {};
          snapshot.current.revision = next.attempt?.revision || 0;
          setDraft(snapshot.current.draft);
          savedRevision.current = next.attempt?.revision || 0;
          setSaveStatus('idle');
          setSaveError('');
          saveFailures.current = 0;
        }
        if (operation === 'save' && next.attempt && next.attempt.id === sentAttemptId) {
          savedRevision.current = Math.max(
            savedRevision.current,
            next.attempt.revision,
            sentRevision,
          );
          saveFailures.current = 0;
          saveAgain = snapshot.current.revision > savedRevision.current;
          setSaveStatus(saveAgain ? 'pending' : 'saved');
          setSaveError('');
        }
        if (!next.attempt) {
          snapshot.current.locked = false;
          setLocked(false);
        }
      } catch (requestError) {
        if (requestNumber >= requests.current.applied) {
          if (
            operation === 'save' &&
            active.current &&
            !snapshot.current.locked &&
            snapshot.current.state?.attempt?.id === sentAttemptId
          ) {
            if (isTemporaryFailure(requestError)) {
              setSaveStatus('retrying');
              saveFailures.current += 1;
              retryTimer.current = window.setTimeout(
                () => {
                  retryTimer.current = null;
                  void executeCommand('save');
                },
                Math.min(8000, 1000 * 2 ** (saveFailures.current - 1)),
              );
            } else {
              setSaveStatus('error');
              setSaveError(errorMessage(requestError));
            }
          } else if (operation !== 'save') setError(errorMessage(requestError));
        }
      } finally {
        if (operation === 'save') {
          saveInFlight.current = false;
          if (saveAgain && active.current && !snapshot.current.locked)
            retryTimer.current = window.setTimeout(() => {
              retryTimer.current = null;
              void executeCommand('save');
            }, 500);
        }
        if (operation === 'start') starting.current = false;
        requests.current.pending -= 1;
        setSaving(requests.current.pending > 0);
      }
    },
    [quizId, visitId, turn],
  );
  const command = useCallback(
    (operation: RoundCommand['operation'], mediaPrepared = false): Promise<void> => {
      if (operation === 'start' && starting.current) return Promise.resolve();
      const request = execute(operation, mediaPrepared);
      return operation === 'start' || operation === 'submit' || operation === 'exit'
        ? trackRoundCompletion(request)
        : request;
    },
    [execute],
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
    setSaveStatus('pending');
  }
  useEffect(() => {
    if (
      !state?.attempt ||
      snapshot.current.locked ||
      snapshot.current.revision <= savedRevision.current
    )
      return;
    const remaining = localDeadline - performance.now();
    const timeout = window.setTimeout(
      () => {
        queue.current = queue.current.then(() => command('save'));
      },
      remaining < 3000 ? 80 : 500,
    );
    return () => window.clearTimeout(timeout);
  }, [draft, state?.attempt?.id, command, localDeadline]);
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
    const online = () => {
      void command('save');
    };
    window.addEventListener('online', online);
    window.addEventListener('pagehide', pageHide);
    return () => {
      active.current = false;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('online', online);
      if (retryTimer.current !== null) {
        window.clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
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
  return {
    visitId,
    localDeadline,
    state,
    draft,
    error,
    locked,
    saving,
    saveStatus,
    saveError,
    command,
    updateAnswer,
    finish,
  };
}
