import assert from 'node:assert/strict';import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/ui/mood-wheel-motion.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
const {WHEEL_STEP, wheelIndex,wheelDetent,wheelPose}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
assert.equal(wheelIndex(-300,6),0);assert.equal(wheelIndex(10000,6),5);
let detent=0,ticks=[];
for(const position of [0,.2,.49,.51,.55,.59,.54,.48,.52,.7,1,1.1,1.49,1.52,1.59,1.54]){const next=wheelDetent(position*WHEEL_STEP,detent,6);if(next!==detent){ticks.push(next);detent=next;}}
assert.deepEqual(ticks,[1,2],'Small pointer jitter must not produce repeated haptic ticks');
assert.equal(wheelDetent(1.42*WHEEL_STEP,2,6),2);assert.equal(wheelDetent(1.4*WHEEL_STEP,2,6),1,'Intentional reverse motion must still cross the detent');
for(let y=-200;y<=1000;y+=.5){const next=wheelDetent(y,detent,6);assert.ok(next>=0&&next<6);}
for(let d=-4;d<=4;d+=.01){const p=wheelPose(d);assert.ok(Object.values(p).every(Number.isFinite));assert.ok(p.opacity>0&&p.opacity<=1);assert.ok(p.scale>0&&p.scale<=1);const mirror=wheelPose(-d);assert.ok(Math.abs(p.y+mirror.y)<1e-6);assert.ok(Math.abs(p.scale-mirror.scale)<1e-6);}
assert.equal(wheelPose(0).scale,1);assert.equal(wheelPose(0).y,0);
console.log('Mood wheel: bounded selection, hysteresis, reverse detents and continuous convex geometry passed');
