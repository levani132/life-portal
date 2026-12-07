/** A photo check that could not finish: the caller keeps the post hidden and tries again later. */
export class ImageCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageCheckError';
  }
}
