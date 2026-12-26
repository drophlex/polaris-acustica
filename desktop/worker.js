importScripts('engine.js?v=41', 'sim.js?v=41');
const plans = {};
onmessage = e => { const d = e.data; try { const key = JSON.stringify([d.sr, d.opt]), plan = plans[key] || (plans[key] = PAE.makePlan(d.sr, d.opt)), rec = d.sim ? PAS.bar(d.sr, plan, d.sim.pos, d.sim.after) : d.rec; postMessage({ id: d.id, take: PAE.analyzeTake(rec, plan, { cal: d.cal, keepIr: true }) }); } catch (x) { postMessage({ id: d.id, err: String(x && x.message || x) }); } };
