export function wrapIndex(value:number,count:number){'worklet';return count>0?((Math.round(value)%count)+count)%count:0;}
export function nearestSlot(index:number,position:number,count:number){'worklet';return count>0?index+Math.round((position-index)/count)*count:0;}
export function visibleSlots(center:number,count:number,expanded:boolean){const n=Math.min(count,expanded?9:5),first=Math.round(center)-Math.floor(n/2);return Array.from({length:n},(_,i)=>first+i);}
export function deckPose(d:number,mode:number,count:number,width:number,size:number){
 'worklet';const a=Math.abs(d),theta=d*2*Math.PI/Math.max(1,Math.min(count,11)),depth=(Math.cos(theta)+1)/2,blend=mode*mode*(3-2*mode);
 const mix=(x:number,y:number)=>x+(y-x)*blend;
 // Make room while two neighbouring covers exchange the foreground. Opaque
 // faces and depth-based drawing keep artwork from bleeding through artwork.
 const turn=Math.sin(Math.PI*Math.min(a,1)),lane=d*size*.74+Math.sign(d)*size*.10*turn;
 if(count<=3)return {x:mix(Math.sin(theta)*size*.68,Math.sin(theta)*Math.min(width*.43,250)),y:mix((1-Math.cos(theta))*size*.08,(1-Math.cos(theta))*size*.22-size*.08),scale:mix(.58+depth*.42,.43+depth*.35),angleY:mix(-Math.sin(theta)*38,-Math.sin(theta)*52),angleZ:mix(Math.sin(theta)*-1.8,Math.sin(theta)*-7),opacity:1,shade:(1-depth)*.30,z:Math.round(30+depth*170)};
 return {x:mix(lane,Math.sin(theta)*Math.min(width*.43,250)),y:mix(size*(Math.min(a,3)*.025-turn*.065),(1-Math.cos(theta))*size*.22-size*.08),scale:mix(Math.max(.52,1-(Math.sqrt(d*d+.04)-.2)*.16),.43+depth*.35),angleY:mix(-Math.atan(d*.7)*180/Math.PI,-Math.sin(theta)*52),angleZ:mix(-Math.tanh(d)*1.8,Math.sin(theta)*-7),opacity:mix(Math.max(0,Math.min(1,3-a)),1),shade:mix(Math.min(.30,a*.11),(1-depth)*.32),z:Math.round(mix(200-a*30,30+depth*170))};
}
