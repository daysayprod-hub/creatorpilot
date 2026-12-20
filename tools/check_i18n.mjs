import fs from "node:fs";
import { EN } from "../public/app/js/i18n-en.js";
import { RU } from "../public/app/js/i18n-ru.js";
const files = fs.readdirSync("public/app/js").filter((f) => f.endsWith(".js") && !f.startsWith("i18n"));
const src = files.map((f) => fs.readFileSync("public/app/js/" + f, "utf8")).join("\n");
let bad = 0;
const ek = Object.keys(EN), rk = Object.keys(RU);
for (const k of ek) if (!(k in RU) || !RU[k]) { console.log("missing RU", k); bad++; }
for (const k of rk) if (!(k in EN)) { console.log("extra RU", k); bad++; }
for (const m of src.matchAll(/\bt\("([a-z0-9_]+)"\)/g)) if (!(m[1] in EN)) { console.log("undefined static key", m[1]); bad++; }
for (const m of src.matchAll(/\b(?:tc_[a-z_]+)"/g)) { const k = m[0].slice(0, -1); if (!(k in EN)) { console.log("undefined", k); bad++; } }
// dynamic families: ids in registry
const ids = [...src.matchAll(/\bid: "([a-z0-9]+)"/g)].map((m) => m[1]);
const aiIds = ["assistant","write","ideas","improve","recommend","analyze","study","work","proofread","studyplan","story","greeting","script","videoideas","post","titles","hashtags","contentplan","resume","cover","projectplan","interview"];
for (const id of new Set(ids)) for (const p of ["tool_", "desc_"]) if (!((p + id) in EN)) { console.log("missing", p + id); bad++; }
for (const id of aiIds) if (!("topic_" + id in EN) && id !== "resume") { console.log("missing topic_" + id); bad++; }
for (const id of aiIds) if (!("ph_" + id in EN) && !["resume","ideas"].includes(id) ) { console.log("missing ph_" + id); bad++; }
for (const [k] of [["ai"],["tools"],["fun"],["learn"],["create"],["life"],["work"],["community"]]) for (const p of ["cat_", "catdesc_"]) if (!((p + k) in EN)) { console.log("missing", p + k); bad++; }
for (const tool of ["assistant","write"]) void tool;
for (const k of ["bmi_low","bmi_norm","bmi_over","bmi_obese","tool_resume","u_temp","pw_lower","feat_tools_plus","feat_tools_pro","dt_quiz","dt_riddle","dt_math","lb_math","game_math_intro","o_sci-fi","o_new-year","o_meeting-notes"]) if (!(k in EN)) { console.log("missing", k); bad++; }
// every tool id used by the server must have a name
const cfg = fs.readFileSync("src/ai.js", "utf8"); for (const m of cfg.matchAll(/^  (\w+): T\(/gm)) if (!("tool_" + m[1] in EN)) { console.log("server tool lacks name", m[1]); bad++; }
console.log(bad ? `FAIL (${bad})` : `OK: ${ek.length} keys, EN/RU parity, all static+dynamic families present`);
process.exit(bad ? 1 : 0);
