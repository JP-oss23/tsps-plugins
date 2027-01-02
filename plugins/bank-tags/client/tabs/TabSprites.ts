import newTab from "../sprites/new-tab.png";
import downArrow from "../sprites/down-arrow.png";
import upArrow from "../sprites/up-arrow.png";
import tagTabActive from "../sprites/tag-tab-active.png";
import tagTab from "../sprites/tag-tab.png";
import { addSpriteOverride, removeSpriteOverride } from "../../../../widgets/gl/spriteOverrides";

/**
 * RuneLite's TabSprites: the tab images, under sprite ids the cache doesn't use. The PNGs are
 * RuneLite's (runelite-client/src/main/resources/.../banktags/tabs, BSD-2-Clause: see
 * ../sprites/LICENSE).
 */
export const TabSprites = {
    TAB_BACKGROUND: -201,
    TAB_BACKGROUND_ACTIVE: -202,
    UP_ARROW: -203,
    DOWN_ARROW: -204,
    NEW_TAB: -205,
} as const;

const FILES: Record<number, string> = {
    [TabSprites.TAB_BACKGROUND]: tagTab,
    [TabSprites.TAB_BACKGROUND_ACTIVE]: tagTabActive,
    [TabSprites.UP_ARROW]: upArrow,
    [TabSprites.DOWN_ARROW]: downArrow,
    [TabSprites.NEW_TAB]: newTab,
};

/** SpriteManager.addSpriteOverrides(TabSprites.values()). */
export function addTabSprites(): void {
    for (const [id, file] of Object.entries(FILES)) addSpriteOverride(Number(id), file);
}

export function removeTabSprites(): void {
    for (const id of Object.keys(FILES)) removeSpriteOverride(Number(id));
}
