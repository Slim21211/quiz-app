export const actorAnswers: string[] = ['Джейсон Мамоа', 'Джэйсон Мамоа', 'Мамоа'].flatMap(
  (firstActor) =>
    ['Дуейн Джонсон', 'Дуэйн Джонсон', 'Джонсон', 'Скала', 'Дуейн Скала', 'Дуэйн Скала'].flatMap(
      (secondActor) => [`${firstActor} и ${secondActor}`, `${secondActor} и ${firstActor}`],
    ),
);
