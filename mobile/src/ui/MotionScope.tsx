import { createContext, type ReactNode, useContext } from 'react';
const Visibility=createContext(true);
const ContentVisibility=createContext(true);
/** Scrolling, covered and offscreen feed cells never run decorative loops. */
export function MotionScope({active,visible=active,children}:{active:boolean;visible?:boolean;children:ReactNode}){return <ContentVisibility.Provider value={visible}><Visibility.Provider value={active}>{children}</Visibility.Provider></ContentVisibility.Provider>;}
export const useMotionVisible=()=>useContext(Visibility);
/** Content stays mounted during a scroll, but releases native animation nodes offscreen. */
export const useContentVisible=()=>useContext(ContentVisibility);
