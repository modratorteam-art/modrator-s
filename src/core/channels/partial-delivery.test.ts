import { expect, it } from 'vitest';
import { protectAcceptedPrefix } from './partial-delivery';

it('does not automatically retry already accepted pictures after the next part fails', () => {
  expect(protectAcceptedPrefix({ kind: 'failed_retryable', error: 'Meta 503', httpStatus: 503 }, 2)).toMatchObject({ kind: 'unknown', error: expect.stringContaining('2') });
});
it('retains retryability when no picture or text has been accepted', () => {
  const failure = { kind: 'failed_retryable' as const, error: 'Meta 503', httpStatus: 503 };
  expect(protectAcceptedPrefix(failure, 0)).toEqual(failure);
});