const russianPlurals = new Intl.PluralRules('ru');

export function questionCountLabel(count: number): string {
  const category = russianPlurals.select(count);
  const noun = category === 'one' ? 'вопрос' : category === 'few' ? 'вопроса' : 'вопросов';
  return `${count} ${noun}`;
}

export function scoreLabel(score: number): string {
  const category = russianPlurals.select(score);
  const noun = category === 'one' ? 'балл' : category === 'few' ? 'балла' : 'баллов';
  return `${score} ${noun}`;
}
