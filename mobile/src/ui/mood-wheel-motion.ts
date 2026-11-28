export const WHEEL_STEP=56;
export const WHEEL_HEIGHT=WHEEL_STEP*5;
export function wheelIndex(y:number,count:number){'worklet';return Math.max(0,Math.min(count-1,Math.round(y/WHEEL_STEP)));}
/** A small dead band prevents repeated ticks around the same dividing line. */
export function wheelDetent(y:number,previous:number,count:number){'worklet';const position=Math.max(0,Math.min(count-1,y/WHEEL_STEP));return Math.abs(position-previous)>.580001?wheelIndex(y,count):previous;}
export function wheelPose(distance:number){'worklet';const d=Math.max(-2.7,Math.min(2.7,distance)),angle=d*.46,depth=Math.cos(angle);return {y:Math.sin(angle)*(WHEEL_STEP/.46)-d*WHEEL_STEP,angle:d*26,scale:.82+.18*depth,opacity:Math.max(.08,1-Math.pow(Math.abs(d)/2.8,1.35)*.88)};}
