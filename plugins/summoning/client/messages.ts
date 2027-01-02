// What this plugin and the world's Summoning plugins say to each other, over one channel of plugin messages. The world decides everything that
// happens; this only says what the player asks for, and gets what it has to know to draw it.

export const CHANNEL = "summoning";
/** Changes when a world and a client of different versions would misunderstand each other. */
export const VERSION = 1;

/** A place on a model, in 1/128 tile: ahead of the middle, up from the feet and to the left. */
export type SpotRow = { ahead: number; up?: number; aside?: number };

export type Mount = {
    /** The NPC types of it: as it stands, fights, flies, comes down and falls. */
    stands: number; fights?: number; flies: number; lands: number; falls?: number;
    /** Where its rider sits, when that isn't where their pose has them. */
    saddle?: SpotRow;
    /** Where its shots leave, by head. The world says which head with the height of the shot (Flight.ts). */
    mouths?: Required<SpotRow>[];
    /** The shots of this one that fall straight down from its claws. */
    claws?: number[];
};
/** Creatures that a player flies on. The world moves a deck with this configuration number and puts rider and mount on it. */
export type MountsMessage = {
    type: "mounts";
    config: number;
    mounts: Mount[];
    /** The riding poses, by animation: how far up and ahead they have a rider. */
    poses: Record<string, { up: number; ahead: number }>;
    /** Climbing on or off, by animation: how far to the left the rider is in each frame, in 1/128 tile. */
    climbs: Record<string, number[]>;
    /** The animation of a rider who falls off. */
    tumble: number;
};

/** The interface with the orders of NPCs that take them. */
export type CommandsMessage = {
    type: "commands";
    pouches?: number[][];
    /** The interface: button `buttons` + i gives order i, and the pictures of those that are aimed begin at `icons`: [plain, while it waits for its target]. */
    group: number;
    buttons: number;
    icons: number;
    images: [plain: number, chosen: number][];
    /** The rows of its list: the first component, how many each has, and which of those say what the row is about. */
    list: { first: number; each: number; clicks: number[] };
    /** The item on the picture for the player. */
    item: number;
};

/** One that is out. `at`: only while its owner looks from above. */
export type Summon = { key: string; icon: number; name: string; health: number; at?: { x: number; y: number; level: number }; hears: boolean; about: string[] };
/** Who is out. `selected` and `mine`: the NPC numbers of who gets the next order and of all of them. `page`: the row picked last, with a number that makes it new. */
export type StateMessage = { type: "state"; open: boolean; selected: number[]; mine: number[]; page: string; rows: Summon[] };

export type FromWorld = MountsMessage | CommandsMessage | StateMessage;
export type ToWorld = { type: "ready"; version: number } | { type: "gone" } | { type: "order"; parts: (string | number)[] };
