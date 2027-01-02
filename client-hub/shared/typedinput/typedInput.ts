/** A typed character, as the game's key listeners take it. */
export type TypedKey = { keyTyped: number; keyPressed: number; code: string; textOnly?: boolean };

/**
 * The methods of the client's input manager that type characters. Older clients have
 * `enqueueTypedChar(charCode, code?)`; since the phone keyboard rewrite they have
 * `enqueueEdit(edit)` instead. Naming both as optional lets a plugin check against either client.
 */
export interface TypedKeyInput {
    enqueueEdit?(edit: () => Iterable<TypedKey>): void;
    enqueueTypedChar?(charCode: number, code?: string): void;
}

/**
 * Types characters into whatever takes keys (the chat line, a prompt, a search box, a dialogue's
 * number keys), in order, each once, with the client's own typing path. Control codes are ignored,
 * as the client's did. False when the client has neither method.
 *
 * `textOnly` keys reach only what types text, so a digit in a paste does not pick a dialogue option or a
 * build menu entry (the client does the same for an edit on the phone keyboard). It is on by default for
 * more than one character; a single key that is meant to act (a dialogue option) leaves it off. Clients
 * with only `enqueueTypedChar` have no such guard and ignore it.
 */
export function typeChars(
    input: TypedKeyInput,
    charCodes: readonly number[],
    code = "Unidentified",
    textOnly = charCodes.length > 1,
): boolean {
    const keys: TypedKey[] = charCodes.filter((char) => (char | 0) >= 32)
        .map((char) => ({ keyTyped: -1, keyPressed: char | 0, code, ...(textOnly ? { textOnly: true } : {}) }));
    if (input.enqueueEdit) {
        if (keys.length > 0) input.enqueueEdit(() => keys);
        return true;
    }
    if (input.enqueueTypedChar) {
        for (const key of keys) input.enqueueTypedChar(key.keyPressed, code);
        return true;
    }
    return false;
}
