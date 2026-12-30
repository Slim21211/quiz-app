export function summarizeAnswers(answers, totalCount) {
  const answeredCount = answers.length;
  const pendingCount = answers.filter((answer) => answer.is_correct === null).length;
  const points = answers.some((answer) => 'points_awarded' in answer)
    ? { score: answers.reduce((total, answer) => total + (answer.points_awarded ?? 0), 0) }
    : {};
  return {
    ...points,
    correct_count: answers.filter((answer) => answer.is_correct === true).length,
    answered_count: answeredCount,
    pending_count: pendingCount,
    total_count: totalCount,
    completed: totalCount > 0 && answeredCount >= totalCount,
  };
}

export function groupResults(participants, totalCount) {
  const ranked = [];
  const pending = [];
  const playing = [];
  for (const participant of participants) {
    const identity = { id: participant.id, name: participant.participant_number || 'Участник' };
    const { answered_count, pending_count, correct_count, score } = participant;
    const completed = totalCount > 0 && answered_count >= totalCount;
    if (!completed) {
      playing.push({
        ...identity,
        answered_count,
        total_count: totalCount,
      });
    } else if (pending_count > 0) {
      pending.push({
        ...identity,
        checked_count: answered_count - pending_count,
        total_count: totalCount,
      });
    } else {
      ranked.push({
        ...identity,
        answered_count,
        pending_count,
        correct_count,
        score,
        total_count: totalCount,
      });
    }
  }
  ranked.sort(
    (left, right) => (right.score ?? right.correct_count) - (left.score ?? left.correct_count),
  );
  return { ranked, pending, playing };
}
