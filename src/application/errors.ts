/** Errors the HTTP layer maps to 4xx responses. Anything else is a 500. */
export class NotFoundError extends Error {
  override readonly name = 'NotFoundError';
}

export class InvalidInputError extends Error {
  override readonly name = 'InvalidInputError';
}
