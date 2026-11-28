import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
/** A soft system detent, respecting the device's own haptic settings. */
export function selectionTick(){
 if(Platform.OS==='android')void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Frequent_Tick).catch(()=>{});
 else if(Platform.OS==='ios')void Haptics.selectionAsync().catch(()=>{});
}
