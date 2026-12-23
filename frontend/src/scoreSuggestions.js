const key = (value) => (value || '').trim().toLowerCase();
const sortedUnique = (values) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function scoreSuggestions(scores, values) {
  const composer = key(values.composer);
  const sameComposer = composer
    ? scores.filter((score) => key(score.composer) === composer)
    : [];
  const collection = key(values.collection);
  const sameCollection = collection
    ? sameComposer.filter((score) => key(score.collection) === collection)
    : sameComposer;

  return {
    composers: sortedUnique(scores.map((score) => score.composer)),
    collections: sortedUnique(sameComposer.map((score) => score.collection).filter(Boolean)),
    titles: sortedUnique(sameCollection.map((score) => score.title)),
  };
}
