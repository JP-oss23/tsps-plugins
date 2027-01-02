"use strict";

const { trainingGoal } = require("./Progression.LivingPlayer");
const { fishingPreview } = require("./Catalogue.LivingPlayer");

// Intent only. Missing methods remain explicit until proved over the agent MCP.
function propose(snapshot, persona, minutes) {
    if (snapshot.busy) return { intent: "wait", reason: "unsafe to begin" };
    if (!snapshot.skills.length) return { intent: "wait", reason: "skills unavailable" };
    const session = minutes < 20 || persona.patience < 30 ? "short" : "focused";
    if (persona.aspiration === "wealth") {
        return { session, intent: "review supplies", reason: "verify reserves before valuing surplus" };
    }
    const goal = trainingGoal(snapshot.skills, persona.aspiration);
    if (!goal) return { session, intent: "review goals", reason: "no unfinished visible skill" };
    if (goal.skill !== "fishing") return { session, goal, intent: "research method" };
    if (!snapshot.hasNet) return { session, goal, intent: "check bank for small fishing net" };
    return { session, goal, intent: "review net fishing", ...fishingPreview(goal.nextLevel - 1) };
}

module.exports = { propose };
