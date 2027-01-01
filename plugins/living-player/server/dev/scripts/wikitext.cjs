"use strict";

// Minimal wikitext helpers for build-time research: templates with nesting, bullet-list trees,
// skill-requirement templates and link targets. No network, no rendering; unknown shapes are left as text.

// Templates named `name` (case-insensitive), in page order. Nested {{...}} and [[...|...]] stay inside values.
function templates(text, name) {
    const out = [];
    const want = name.toLowerCase();
    for (let i = 0; i < text.length - 1; i++) {
        if (text[i] !== "{" || text[i + 1] !== "{") continue;
        let depth = 0, j = i;
        for (; j < text.length - 1; j++) {
            if (text[j] === "{" && text[j + 1] === "{") { depth++; j++; } else if (text[j] === "}" && text[j + 1] === "}") { depth--; j++; if (!depth) break; }
        }
        if (depth) break; // unclosed
        const body = text.slice(i + 2, j - 1);
        const parts = split(body);
        if (parts[0].trim().toLowerCase() === want) {
            const params = {}, positional = [];
            for (const part of parts.slice(1)) {
                const eq = part.match(/^\s*([A-Za-z0-9_ -]+?)\s*=([\s\S]*)$/);
                if (eq) params[eq[1].trim()] = eq[2].trim(); else positional.push(part.trim());
            }
            out.push({ name: parts[0].trim(), params, positional });
            i = j;
        }
    }
    return out;
}

// Split on top-level pipes only: not inside [[ ]] or {{ }}.
function split(body) {
    const parts = [];
    let depthT = 0, depthL = 0, last = 0;
    for (let i = 0; i < body.length; i++) {
        const two = body.slice(i, i + 2);
        if (two === "{{") { depthT++; i++; } else if (two === "}}") { depthT--; i++; } else if (two === "[[") { depthL++; i++; } else if (two === "]]") { depthL--; i++; } else if (body[i] === "|" && !depthT && !depthL) { parts.push(body.slice(last, i)); last = i + 1; }
    }
    parts.push(body.slice(last));
    return parts;
}

// "*a\n**b" -> [{ text: "a", children: [{ text: "b", children: [] }] }]. Lines that are not bullets continue the previous item.
function bullets(text) {
    const root = { children: [] };
    const stack = [{ depth: 0, node: root }];
    for (const raw of text.split("\n")) {
        const m = raw.match(/^(\*+)\s*(.*)$/);
        if (!m) {
            const last = stack[stack.length - 1].node;
            if (last !== root && raw.trim()) last.text += " " + raw.trim();
            continue;
        }
        const depth = m[1].length;
        while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
        const node = { text: m[2].trim(), children: [] };
        stack[stack.length - 1].node.children.push(node);
        stack.push({ depth, node });
    }
    return root.children;
}

function skillReq(text) {
    const [t] = templates(text, "SCP");
    if (!t || !/^\d+$/.test(t.positional[1] ?? "")) return null;
    const flag = name => templates(text, name)[0]?.positional[0]?.toLowerCase();
    return { skill: t.positional[0].toLowerCase(), level: Number(t.positional[1]), boostable: flag("Boostable") === "yes", atStart: flag("Questreqstart") === "yes" };
}

function links(text) {
    const out = [];
    for (const m of text.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
        const target = m[1].trim();
        if (!/^(file|image|category):/i.test(target) && !out.includes(target)) out.push(target);
    }
    return out;
}

module.exports = { templates, bullets, skillReq, links, split };
