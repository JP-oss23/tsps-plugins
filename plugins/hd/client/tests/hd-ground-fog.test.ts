import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveHdEnvironmentForArea } from "../game/plugins/hd/HdEnvironment";
import { resolveHdSkyArea } from "../game/plugins/hd/HdSkyAreas";
import { HD_CLUTTER_WGSL } from "../game/plugins/hd/webgpu/hd-clutter.wgsl";
import { HD_LIGHTING_WGSL } from "../game/plugins/hd/webgpu/hd-lighting.wgsl";

// Runs hdGroundFogAmount from each shader and compares it with 117 HD's height and distance terms (scene_frag.glsl).
// The thinner haze 117 HD's daylight cycle makes of this fog is not ported.
const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../game/plugins/hd", file), "utf8").replace(/\r\n/g, "\n");
type Vec = { x: number; y: number; z: number };
type Amount = (position: Vec, fog: Vec, camera: Vec) => number;

function amountIn(source: string, signature: string): Amount {
    const start = source.indexOf(signature);
    assert.notEqual(start, -1, signature);
    const body = source.slice(source.indexOf("{", start) + 1, source.indexOf("\n}", start))
        .replace(/^\s*(?:float|let) /gm, "const ")
        .replace("vec3<f32>(scene.u_cameraPos.x, light.fog.w, scene.u_cameraPos.y)", "camera")
        .replace(/hd\.u_hdInverseView\[3\]\.xyz|hdCameraPosition\(\)/g, "camera")
        .replace(/(?:hd\.)?u_hdGroundFog|light\.groundFog/g, "fog");
    const run = new Function("position", "fog", "camera", "clamp", "distance", "min", "sceneFogHeight", body);
    return (position, fog, camera) => run(position, fog, camera,
        (value: number, low: number, high: number) => Math.min(high, Math.max(low, value)),
        (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), Math.min, () => 1);
}

const shaders = {
    WebGL: amountIn(read("hd-lighting.glsl"), "float hdGroundFogAmount("),
    WebGPU: amountIn(HD_LIGHTING_WGSL, "fn hdGroundFogAmount("),
    "WebGPU grass": amountIn(HD_CLUTTER_WGSL, "fn hdGroundFogAmount("),
};
const world = { instanceActive: false, instanceRegionX: 0, instanceRegionY: 0, instanceTemplateChunks: null };
const environment = (x: number, z: number, plane: number) => resolveHdEnvironmentForArea(resolveHdSkyArea(world, x, z, plane));
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

for (const [name, amount] of Object.entries(shaders)) {
    for (const [place, x, z, plane] of [["Barrows crypts", 3556, 9716, 3], ["Barrows", 3565, 3290, 0], ["Mort Myre", 3450, 3370, 0]] as const) {
        const { groundFogStart, groundFogEnd, groundFogOpacity } = environment(x, z, plane);
        assert.ok(groundFogOpacity > 0 && groundFogEnd < groundFogStart, `${place} has ground fog`);
        const fog = { x: groundFogStart / 128, y: groundFogEnd / 128, z: groundFogOpacity };
        for (let height = 0; height >= -4000; height -= 125) for (const far of [0, 5, 11, 30]) {
            const expected = (1 - clamp01((height - groundFogStart) / (groundFogEnd - groundFogStart)))
                * groundFogOpacity * clamp01(far * 128 / 1500);
            const actual = amount({ x: 0, y: height / 128, z: far }, fog, { x: 0, y: height / 128, z: 0 });
            assert.ok(Math.abs(actual - expected) < 1e-6, `${name}, ${place}, height ${height}, ${far} tiles: ${actual}, not ${expected}`);
        }
    }
    const crypt = environment(3556, 9716, 3);
    // The crypt floor is 2810 units up, above the top of that area's fog.
    assert.equal(amount({ x: 0, y: -2810 / 128, z: 12 },
        { x: crypt.groundFogStart / 128, y: crypt.groundFogEnd / 128, z: crypt.groundFogOpacity },
        { x: 0, y: -30, z: 0 }), 0, `${name}: the Barrows crypts are not fogged black`);
}
// Everything takes the ground fog in with the distance fog, before the fog takes the sky's colour: floor water and grass too.
const webgl = read("HdShader.ts");
assert.match(webgl, /\n    if \(u_hdEnabled\) \{\n[^}]*hdGroundFogAmount\(v_hdPosition\);[^}]*else fog = 1\.0 - \(1\.0 - fog\) \* \(1\.0 - groundFog\);\n    \}/);
assert.ok(webgl.indexOf("(1.0 - groundFog)") < webgl.indexOf("hdSkyColor(skyDir"));
assert.match(read("webgpu/hdSceneShaders.ts"), /\(1\.0 - hdGroundFogAmount\(input\.v_hdPosition\)\)/);
const grassFog = HD_CLUTTER_WGSL.indexOf("(1.0 - hdGroundFogAmount(world))");
assert.ok(grassFog > 0 && grassFog < HD_CLUTTER_WGSL.indexOf("fogColor = hdSkyColor(light.sky"));
assert.match(read("webgpu/HdWebGPU.ts"),
    /u\.subarray\(OFF_GROUND_FOG, OFF_GROUND_FOG \+ 3\),\n\s*u\.subarray\(OFF_SKY, OFF_SKY \+ HD_SKY_FLOATS\),\n\s*\);\n\s*if \(this\.clutter\.update/);
