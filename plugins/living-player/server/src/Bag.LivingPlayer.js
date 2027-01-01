"use strict";

// What it carries, with each item's menu options. The client is sent an item's id and amount; its options are the item's own data
// (sdk.data.db.item: `actions`, null for an empty one), as the client's menu shows them.
const known = new WeakMap(); // sdk -> Map(item id -> its options, or null): static, so looked up once an item
function optionsOf(sdk, id) {
    const options = known.get(sdk) ?? known.set(sdk, new Map()).get(sdk);
    if (!options.has(id)) options.set(id, sdk.data.db.item(id)?.actions ?? null);
    return options.get(id);
}

/** The carried items (sdk.client.read.getInventory), each with its `options`. */
const bagItems = (sdk, asked) => sdk.client.read.getInventory(asked).map(i => {
    const own = i.options ? null : optionsOf(sdk, i.id);
    return own ? { ...i, options: own } : i;
});

/** The coins it carries. */
const coinsHeld = sdk => bagItems(sdk).filter(item => /^coins$/i.test(item.name)).reduce((n, item) => n + (item.amount ?? item.count ?? 0), 0);

module.exports = { bagItems, coinsHeld };
