import { readReviewedEpisodes } from '../m3e/corpus';

export function readCorpus() {
  return readReviewedEpisodes(new URL('./v1/', import.meta.url), {
    inputs: 'a1282fd7b50324a95fc337e4c8d74baca3c8d75dc27ade8b2eac72bf72711e8a',
    labels: '2aaa2cbbc324270afb517614cf6eaff89522faca0b805663985ee669b0029e5c',
    'blind-review': 'c1a9fbc8339c53cc9d1307e59482211e0d5a4473136f07b357f0ee413e590282',
  }, 48);
}
