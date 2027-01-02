"use strict";

/**
 * A server has some 1,600 object numbers to give away and a world has more objects than that. But one object can look
 * different for every way it is placed: a straight wall, a corner, each sort of roof, something on the floor. So objects
 * nobody can use, and that are alike in all but their looks, go on one number as long as no two are placed the same way.
 * What a player can click keeps a number of its own.
 */
const usable = (row) => (row.fields.actions ?? []).some(Boolean);

/** The rows to register, each with the numbers it stands for: `[{ row, ids }]`. */
function share(rows) {
  const out = [];
  const alike = new Map();
  for (const row of rows) {
    const { models, types, desc: _, ...rest } = row.fields;
    if (usable(row) || !Array.isArray(models) || !Array.isArray(types) || models.length !== types.length) {
      out.push({ row, ids: [row.id] });
      continue;
    }
    const key = JSON.stringify([row.baseId, Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1))]);
    if (!alike.has(key)) alike.set(key, []);
    const units = alike.get(key);
    // The same thing twice needs no second look either.
    const room = units.find(({ row: { fields } }) => types.every((type, i) => {
      const at = fields.types.indexOf(type);
      return at < 0 || JSON.stringify(fields.models[at]) === JSON.stringify(models[i]);
    }));
    if (!room) {
      const unit = { row: { ...row, fields: { ...rest, desc: "", models: [...models], types: [...types] } }, ids: [row.id] };
      units.push(unit);
      out.push(unit);
      continue;
    }
    types.forEach((type, i) => {
      if (room.row.fields.types.includes(type)) return;
      room.row.fields.types.push(type);
      room.row.fields.models.push(models[i]);
    });
    room.ids.push(row.id);
  }
  return out;
}

module.exports = { share, usable };
