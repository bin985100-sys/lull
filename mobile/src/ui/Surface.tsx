import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/state';

/** Painted surfaces only: no backdrop capture, filters or perpetual redraw. */
export function SurfaceScene({children,overlay}:{children:ReactNode;overlay:ReactNode}){
 return <View style={{flex:1}}><View style={{flex:1}}>{children}</View>{overlay}</View>;
}
type Props=ViewProps&{children?:ReactNode;radius?:number;variant?:'regular'|'clear';interactive?:boolean;borderless?:boolean;style?:ViewStyle|ViewStyle[]};
const BorderlessContext=createContext(false);
export function BorderlessSurfaces({children}:{children:ReactNode}){return <BorderlessContext.Provider value>{children}</BorderlessContext.Provider>;}
export function Surface({children,radius=24,variant='regular',interactive:_,borderless=false,style,...props}:Props){
 const {colors:C}=useTheme();
 const noLines=useContext(BorderlessContext)||borderless;
 return <View {...props} style={[{zIndex:0,borderRadius:radius,overflow:'hidden',backgroundColor:variant==='clear'?C.s2:C.s1,borderWidth:noLines?0:StyleSheet.hairlineWidth,borderColor:C.line},style]}>{children}</View>;
}
