import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSuggestions } from './scoreSuggestions.js';

const scores = [
  { composer: 'Beethoven', collection: 'Piano Sonatas', title: 'Sonata No. 14' },
  { composer: 'Beethoven', collection: 'Piano Sonatas', title: 'Sonata No. 8' },
  { composer: 'Beethoven', collection: 'String Quartets', title: 'Quartet No. 1' },
  { composer: 'Mozart', collection: 'Piano Sonatas', title: 'Sonata No. 16' },
];

test('suggestions are scoped to the exact composer and collection', () => {
  const result = scoreSuggestions(scores, {
    composer: ' beethoven ',
    collection: 'Piano Sonatas',
  });

  assert.deepEqual(result.composers, ['Beethoven', 'Mozart']);
  assert.deepEqual(result.collections, ['Piano Sonatas', 'String Quartets']);
  assert.deepEqual(result.titles, ['Sonata No. 14', 'Sonata No. 8']);
});

test('another composer does not inherit collection or title suggestions', () => {
  const result = scoreSuggestions(scores, {
    composer: 'Mozart',
    collection: 'Piano Sonatas',
  });

  assert.deepEqual(result.collections, ['Piano Sonatas']);
  assert.deepEqual(result.titles, ['Sonata No. 16']);
});

test('an unknown composer has no collection or title suggestions', () => {
  const result = scoreSuggestions(scores, { composer: 'Bach', collection: 'Piano Sonatas' });

  assert.deepEqual(result.collections, []);
  assert.deepEqual(result.titles, []);
});
