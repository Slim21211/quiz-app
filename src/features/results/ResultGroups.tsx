import type { QuizResults } from '@/types';
import { scoreNoun } from '@/lib/text';
import common from '@/App.module.scss';
import styles from './Results.module.scss';

export function ResultGroups({ results }: { results: QuizResults }) {
  const ranks = new Map<number, number>();
  results.ranked.forEach((result, index) => {
    const score = result.score ?? result.correct_count;
    if (!ranks.has(score)) ranks.set(score, index + 1);
  });
  return (
    <div className={styles.resultGroups}>
      <section className={styles.resultSection} aria-labelledby="ranked-title">
        <div className={common.sectionHeader}>
          <h2 id="ranked-title">Итоговые результаты</h2>
          <span className={common.badge}>Участников: {results.ranked.length}</span>
        </div>
        {!results.ranked.length ? (
          <p className={styles.emptyResults}>Проверенные результаты пока не опубликованы.</p>
        ) : (
          <>
            <div className={styles.leaderboardHeader} aria-hidden="true">
              <span>Место</span>
              <span>Участник</span>
              <span>Баллы</span>
            </div>
            <ol className={styles.leaderboard} aria-label="Итоговые результаты">
              {results.ranked.map((result) => {
                const rank = ranks.get(result.score ?? result.correct_count) ?? 0;
                return (
                  <li className={styles.resultRow} key={result.id}>
                    <span
                      className={rank <= 3 ? styles.topRank : styles.rank}
                      aria-label={`Место ${rank}`}
                    >
                      {rank}
                    </span>
                    <h3>{result.name}</h3>
                    <div className={styles.resultScore}>
                      <strong>{result.score ?? result.correct_count}</strong>
                      <small>{scoreNoun(result.score ?? result.correct_count)}</small>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </section>
      {results.pending.length > 0 && (
        <section className={styles.resultSection} aria-labelledby="pending-title">
          <div className={common.sectionHeader}>
            <h2 id="pending-title">На проверке</h2>
            <span className={common.badge}>{results.pending.length}</span>
          </div>
          <ul className={styles.waitingList}>
            {results.pending.map((result) => (
              <li key={result.id}>
                <strong>{result.name}</strong>
                <span>
                  Проверено {result.checked_count} из {result.total_count}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {results.playing.length > 0 && (
        <section className={styles.resultSection} aria-labelledby="playing-title">
          <div className={common.sectionHeader}>
            <h2 id="playing-title">В игре</h2>
            <span className={common.badge}>{results.playing.length}</span>
          </div>
          <ul className={styles.waitingList}>
            {results.playing.map((result) => (
              <li key={result.id}>
                <strong>{result.name}</strong>
                <span>
                  Ответов {result.answered_count} из {result.total_count}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
