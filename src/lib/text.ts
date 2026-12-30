const russianPlurals = new Intl.PluralRules('ru');

export function questionCountLabel(count: number): string {
  const category = russianPlurals.select(count);
  const noun = category === 'one' ? 'вопрос' : category === 'few' ? 'вопроса' : 'вопросов';
  return `${count} ${noun}`;
}

export function roundCountLabel(count: number): string {
  const category = russianPlurals.select(count);
  const noun = category === 'one' ? 'раунд' : category === 'few' ? 'раунда' : 'раундов';
  return `${count} ${noun}`;
}

export function durationLabel(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return [minutes && `${minutes} мин`, remainder && `${remainder} сек`].filter(Boolean).join(' ');
}

export function scoreNoun(score: number): string {
  const category = russianPlurals.select(score);
  return category === 'one' ? 'балл' : category === 'few' ? 'балла' : 'баллов';
}

export function scoreLabel(score: number): string {
  return `${score} ${scoreNoun(score)}`;
}
