/** A message the assistant can show the owner. Nothing was written when this is thrown inside a transaction. */
export class ActionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ActionError'
  }
}
