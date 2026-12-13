"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActionError = void 0;
/** A message the assistant can show the owner. Nothing was written when this is thrown inside a transaction. */
class ActionError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ActionError';
    }
}
exports.ActionError = ActionError;
//# sourceMappingURL=errors.js.map