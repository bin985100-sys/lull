export const needsVolumeGraph=false;
export function unlockVolume(){}
export function createVolumeOutput(host:{volume:number}){return {set(value:number){host.volume=value;}};}
